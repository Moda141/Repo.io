"""Survivorship: one golden value per field from the contributing source records, by versioned rules (source
priority, then most recent non-empty; steward values win). Every changed field is reported for the change log."""
from __future__ import annotations

from .domain import Domain


def _seq(v) -> list:
    """Lists from Spark/pandas come as numpy arrays, Rows or lists; None and NaN are empty."""
    if v is None:
        return []
    if isinstance(v, float) and v != v:
        return []
    return [x.asDict() if hasattr(x, "asDict") else x for x in list(v)]


def _blank(v) -> bool:
    return v is None or v == "" or (isinstance(v, float) and v != v)


def survive(sources: list[dict], cfg: dict, domain: Domain) -> tuple[dict, dict]:
    """sources: dicts with source_system, source_key, received_at (ISO) and the standardised columns.
    Returns (golden values, provenance field → source_key)."""
    prio = cfg["survivorship"]["source_priority"]
    ordered = sorted(sources, key=lambda s: (prio.get(s["source_system"], 9), _neg_time(str(s["received_at"]))))
    golden, prov = {}, {}
    for c in domain.scalar_cols:
        for s in ordered:
            v = s.get(c)
            if not _blank(v):
                golden[c], prov[c] = v, s["source_key"]
                break
        else:
            golden[c] = None
    for f in domain.structs:
        rows, seen = [], set()
        for s in ordered:
            for a in _seq(s.get(f["column"])):
                k = tuple(a.get(x) for x in domain.struct_unique(f["column"]))
                if k not in seen:
                    seen.add(k)
                    rows.append(a)
        golden[f["column"]] = rows
    for f in domain.lists:
        golden[f["column"]] = sorted({x for s in ordered for x in _seq(s.get(f["column"]))})
    golden["source_keys"] = sorted({s["source_key"] for s in sources})
    scores = [float(s["quality_score"]) for s in sources if not _blank(s.get("quality_score"))]
    golden["quality_score"] = round(sum(scores) / len(scores), 1) if scores else None
    return golden, prov


def _neg_time(t: str) -> str:
    # Sort descending by time with an ascending sort key.
    return "".join(chr(0x10FFFF - ord(ch)) for ch in (t or ""))


def changes(old: dict | None, new: dict, domain: Domain) -> list[tuple[str, str | None, str | None]]:
    out = []
    for c in [*domain.scalar_cols, *domain.union_cols]:
        a = None if old is None else old.get(c)
        b = new.get(c)
        if _norm(a) != _norm(b):
            out.append((c, _text(a), _text(b)))
    return out


def _norm(v):
    if not isinstance(v, (str, int, float, type(None))):
        v = _seq(v)
        return repr(v) if v else None
    return None if _blank(v) else repr(v)


def _text(v):
    if not isinstance(v, (str, int, float, type(None))):
        v = _seq(v)
        if not v:
            return None
    elif _blank(v):
        return None
    if isinstance(v, (list, dict)):
        import json
        return json.dumps(v, ensure_ascii=False, sort_keys=True)
    return str(v)
