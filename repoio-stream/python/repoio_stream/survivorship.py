"""Survivorship: one golden value per field from the contributing source records, by versioned rules (source
priority, then most recent non-empty; steward values win). Every changed field is reported for the change log."""
from __future__ import annotations

from .standardise import SCALAR_COLS

GOLDEN_SCALARS = SCALAR_COLS


def survive(sources: list[dict], cfg: dict) -> tuple[dict, dict]:
    """sources: dicts with source_system, source_key, received_at (ISO), the standardised columns.
    Returns (golden values, provenance field → source_key)."""
    prio = cfg["survivorship"]["source_priority"]
    ordered = sorted(sources, key=lambda s: (prio.get(s["source_system"], 9), _neg_time(s["received_at"])))
    golden, prov = {}, {}
    for c in GOLDEN_SCALARS:
        for s in ordered:
            v = s.get(c)
            if v not in (None, ""):
                golden[c], prov[c] = v, s["source_key"]
                break
        else:
            golden[c] = None
    areas, seen = [], set()
    for s in ordered:
        for a in s.get("sales_areas") or []:
            k = (a.get("salesOrg"), a.get("distChannel"), a.get("division"))
            if k not in seen:
                seen.add(k)
                areas.append(a)
    golden["sales_areas"] = areas
    golden["final_stages"] = sorted({x for s in ordered for x in (s.get("final_stages") or [])})
    golden["source_keys"] = sorted({s["source_key"] for s in sources})
    scores = [s.get("quality_score") for s in sources if s.get("quality_score") is not None]
    golden["quality_score"] = round(sum(scores) / len(scores), 1) if scores else None
    return golden, prov


def _neg_time(t: str) -> str:
    # Sort descending by time with an ascending sort key.
    return "".join(chr(0x10FFFF - ord(ch)) for ch in (t or ""))


def changes(old: dict | None, new: dict) -> list[tuple[str, str | None, str | None]]:
    out = []
    for c in [*GOLDEN_SCALARS, "sales_areas", "final_stages"]:
        a = None if old is None else old.get(c)
        b = new.get(c)
        if _norm(a) != _norm(b):
            out.append((c, _text(a), _text(b)))
    return out


def _norm(v):
    if v is None or v == "" or v == []:
        return None
    return repr(v)


def _text(v):
    if v in (None, "", []):
        return None
    if isinstance(v, (list, dict)):
        import json
        return json.dumps(v, ensure_ascii=False, sort_keys=True)
    return str(v)
