"""Survivorship: one golden value per field from the contributing source records, by the model version's rules (the
general order of sources, an attribute's own rule, a group that survives as one block; then the newest non-empty value;
steward values win). Every changed field is reported for the change log
(openspec/changes/survivorship-per-attribute)."""
from __future__ import annotations

from .agreement import source_agreement
from .domain import Domain

# Measures of a golden record, not attributes: a change of them alone is no new version and no history line
MEASURES = ("quality_score", "source_agreement")


def _seq(v) -> list:
    """Lists from Spark/pandas come as numpy arrays, Rows or lists; None and NaN are empty."""
    if v is None:
        return []
    if isinstance(v, float) and v != v:
        return []
    return [x.asDict() if hasattr(x, "asDict") else x for x in list(v)]


def _blank(v) -> bool:
    return v is None or v == "" or (isinstance(v, float) and v != v)


def _ranking(prio: dict[str, int], rule: dict):
    """The sort key of a rule: a steward's value first, then the rule's own sources, then the general order, then the
    newest; the rule "recent" skips the sources. A source nobody placed comes last."""
    own = {src: i for i, src in enumerate(rule.get("sources") or [])}

    def key(s: dict) -> tuple:
        src = s["source_system"]
        steward = 0 if src == "steward" else 1
        if rule.get("rule") == "recent":
            return steward, 0, 0, _neg_time(str(s["received_at"]))
        return steward, own.get(src, len(own)), prio.get(src, len(prio) + 1), _neg_time(str(s["received_at"]))
    return key


def survive(sources: list[dict], cfg: dict, domain: Domain) -> tuple[dict, dict]:
    """sources: dicts with source_system, source_key, received_at (ISO) and the standardised columns.
    Returns (golden values, provenance field → source_key)."""
    rules = cfg["survivorship"]
    prio, own = rules["source_priority"], rules.get("attributes") or {}
    ordered = sorted(sources, key=_ranking(prio, {}))
    cols, golden, prov = set(domain.scalar_cols), {}, {}
    grouped: set[str] = set()
    for g in rules.get("groups") or []:  # one block from one source: what it leaves empty stays empty
        block = [c for c in g["attributes"] if c in cols and c not in grouped]
        grouped |= set(block)
        by = sorted(sources, key=_ranking(prio, g))
        # a steward changes one value, not the block
        stewards = [s for s in by if s["source_system"] == "steward"]
        win = next((s for s in by if s not in stewards and any(not _blank(s.get(c)) for c in block)), None)
        for c in block:
            s = next((x for x in stewards if not _blank(x.get(c))), win)
            golden[c] = None if s is None or _blank(s.get(c)) else s.get(c)
            if golden[c] is not None:
                prov[c] = s["source_key"]
    for c in domain.scalar_cols:
        if c in grouped:
            continue
        for s in sorted(sources, key=_ranking(prio, own[c])) if c in own else ordered:
            if not _blank(s.get(c)):
                golden[c], prov[c] = s.get(c), s["source_key"]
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
    golden["source_agreement"] = source_agreement(sources, domain.scalar_cols)
    return golden, prov


def remeasured(prev: dict, new: dict) -> dict | None:
    """The golden record as it was with its new measures, or None when they did not change."""
    if all(_norm(prev.get(c)) == _norm(new.get(c)) for c in MEASURES):
        return None
    return {**prev, **{c: new.get(c) for c in MEASURES}}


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
    # a source record that joins or leaves is a change of its own, also when every value stays as it was
    if old is not None and "source_keys" in new:
        was, now = sorted(_seq(old.get("source_keys"))), sorted(_seq(new["source_keys"]))
        if was != now:
            out.append(("source_keys", ", ".join(was) or None, ", ".join(now) or None))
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
