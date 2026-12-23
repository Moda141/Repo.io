"""A steward's corrections of held records (openspec/changes/held-record-correction): each stands in for the source's value
until the source sends another one. They live in the control plane; raw is never changed."""
from __future__ import annotations

from .model import mapping_of
from .settings import DB_DSN


def _text(v) -> str:
    return "" if v is None else str(v).strip()


def of(domain: str, keys: list[str]) -> dict[str, dict[str, dict]]:
    """The corrections of these source records: key → attribute → {value, was, applied}."""
    if not DB_DSN or not keys:
        return {}
    import psycopg
    out: dict[str, dict[str, dict]] = {}
    with psycopg.connect(DB_DSN) as conn:
        for key, attr, value, was, applied in conn.execute(
                "SELECT source_key, attribute, value, source_value, applied FROM held_correction "
                "WHERE domain = %s AND source_key = ANY(%s)", (domain, keys)).fetchall():
            out.setdefault(key, {})[attr] = {"value": value, "was": was, "applied": applied}
    return out


def corrected(record: dict, mapping: dict, fixes: dict[str, dict] | None) -> tuple[dict, dict]:
    """The record and its mapping with the corrections that still hold: the source sends what it sent when it was corrected."""
    if not fixes:
        return record, mapping
    record, mapping = dict(record), mapping_of(mapping)
    for attr, fix in fixes.items():
        if not fix["applied"] or _text(record.get(mapping.get(attr))) == _text(fix["was"]):
            field = f"__corrected_{attr}"
            record[field], mapping[attr] = fix["value"], field
    return record, mapping


def settle(conn, domain: str, key: str, record: dict, mapping: dict) -> None:
    """The first run of new corrections: what the source has now is kept with them."""
    mapping = mapping_of(mapping)
    for (attr,) in conn.execute("SELECT attribute FROM held_correction WHERE domain = %s AND source_key = %s AND NOT applied",
                                (domain, key)).fetchall():
        conn.execute("UPDATE held_correction SET applied = true, source_value = %s WHERE domain = %s AND source_key = %s AND attribute = %s",
                     (_text(record.get(mapping.get(attr))), domain, key, attr))
