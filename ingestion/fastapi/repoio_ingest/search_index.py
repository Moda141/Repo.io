"""The golden records' search projection (ADR-0014, openspec/changes/global-search): which attributes of a model go in, what a
document looks like, and how text is analysed. Used only to find a master ID; nothing is served or decided from it."""
from __future__ import annotations

from datetime import datetime
import re

ID = re.compile(r"[a-z][a-z0-9_]{0,62}")
PLACES = ("city", "governorate", "state", "state_id", "state_territory", "territory", "region")
_FOLD = [f"{a}=>{b}" for a, b in zip("أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "اااايهوي01234567890123456789")]
_DROP = [f"\\u{c:04X}=>" for c in [*range(0x064B, 0x0660), 0x0670, 0x0640]]

SETTINGS = {
    "number_of_shards": 1, "number_of_replicas": 0, "refresh_interval": "1s", "max_ngram_diff": 20,
    "analysis": {
        # the same folding as repoio_search_text in Postgres: hamza forms, taa marbuta, alef maqsura, diacritics, tatweel, digits
        "char_filter": {"fold": {"type": "mapping", "mappings": _FOLD + _DROP}},
        "tokenizer": {"words": {"type": "pattern", "pattern": "[^0-9A-Za-z\\u0620-\\u064A]+"}},
        "filter": {"starts": {"type": "edge_ngram", "min_gram": 1, "max_gram": 20}},
        "analyzer": {
            "words": {"type": "custom", "char_filter": ["fold"], "tokenizer": "words", "filter": ["lowercase"]},
            "starts": {"type": "custom", "char_filter": ["fold"], "tokenizer": "words", "filter": ["lowercase", "starts"]}},
        "normalizer": {"code": {"type": "custom", "filter": ["lowercase"]}}}}
MAPPING = {"dynamic": "strict", "properties": {
    "name": {"type": "text", "analyzer": "starts", "search_analyzer": "words", "fields": {"words": {"type": "text", "analyzer": "words"}}},
    "masterId": {"type": "keyword", "normalizer": "code"},
    "sourceKeys": {"type": "keyword", "normalizer": "code"},
    "phones": {"type": "keyword"},
    "phonesEnd": {"type": "keyword"},  # reversed: a phone is found by its last digits too
    "place": {"type": "keyword", "index": False},
    "status": {"type": "keyword"},
    "quality": {"type": "float", "index": False},
    "changedAt": {"type": "date", "index": False}}}


def phone_digits(v) -> str | None:
    """A phone as its owner dials it in Egypt: 01…, 02…; another country's keeps its own digits."""
    d = re.sub(r"\D", "", str(v or "").translate(str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")))
    d = re.sub(r"^0020", "20", d)
    return ("0" + d[2:] if re.match(r"^20[1-9]\d{8,9}$", d) else d) or None


def fields(attributes: list[dict]) -> dict:
    """The columns a published model gives the projection: never a restricted one. No name to search by: name None."""
    open_ = [a for a in attributes if (a.get("sensitivity") or "none") != "restricted" and ID.fullmatch(a.get("name") or "")]
    return {"name": next((a["name"] for a in open_ if a.get("type") == "name"), None),
            "phones": [a["name"] for a in open_ if a.get("type") == "phone"],
            "place": next((a["name"] for p in PLACES for a in open_ if a["name"] == p and (a.get("sensitivity") or "none") == "none"), None)}


def select(domain: str, f: dict, where: str = "") -> str:
    """Reads what a document needs, merged records left out (they are found as the record they joined)."""
    cols = [f["name"], *f["phones"], *([f["place"]] if f["place"] else [])]
    return (f"SELECT master_id, version, status, quality_score, to_iso8601(changed_at), array_join(source_keys, chr(31)), merged_into, "
            f"{', '.join(cols)} FROM golden.{domain}{' WHERE ' + where if where else ''}")


def document(row: list, f: dict) -> tuple[str, int, dict | None]:
    """(master ID, version, document), document None for a record merged into another."""
    mid, version, status, quality, changed, keys, merged = row[:7]
    if merged:
        return mid, int(version or 0), None
    vals = list(row[7:])
    name, phones = vals[0], [p for p in (phone_digits(v) for v in vals[1:1 + len(f["phones"])]) if p and len(p) >= 6]
    phones = list(dict.fromkeys(phones))
    return mid, int(version or 0), {
        "name": name, "masterId": mid, "sourceKeys": (keys or "").split("\x1f") if keys else [], "phones": phones, "phonesEnd": [p[::-1] for p in phones],
        "place": vals[-1] if f["place"] else None, "status": status, "quality": quality,
        "changedAt": datetime.fromisoformat(changed.replace("Z", "+00:00")).isoformat() if changed else None}
