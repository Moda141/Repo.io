"""The user's model and source mappings applied to a domain (openspec/changes/model-driven-mastering and
openspec/changes/repository-attributes, ADR-0028).

A repository's attributes are the user's: each has a technical name (the column in the lake tables), labels, a type
and a sensitivity. The domain definition (config/<domain>.yaml) gives the standardisation per type, the DQ checks
and match comparisons the contract fields come with, and the attributes offered as suggestions. A published model
also sets required attributes, the comparisons switched on, the thresholds and the source priority. A deployed flow
maps a source system's own field names to the model's attributes; raw records keep the source's names and this
module turns one into the record the pipeline standardises.

Models saved before ADR-0028 list attribute paths ("name", "address.stateId"): they read as the suggestion of the
same column, so a published model keeps working.

repoio-service mirrors these rules (modeling/Catalogue.java): a model the service accepts is one this job can master.
"""
from __future__ import annotations

import copy
import re

from .domain import Domain

TYPES = ("name", "text", "code", "digits", "phone", "email", "number", "date", "boolean")
LEVELS = ("none", "confidential", "restricted")
MASKS = ("full", "phone", "email", "last4")
NAME = re.compile(r"^[a-z][a-z0-9_]{0,39}$")
# Columns of the lake tables that are not attributes
RESERVED = {"master_id", "source_key", "source_system", "source_id", "idempotency_key", "batch_id", "received_at",
            "staged_at", "quality_score", "status", "rule_version", "model_version", "version", "created_at",
            "changed_at", "dq_failures", "dq_hold", "name_norm", "phone_key", "has_contact", "name_block", "resolved_at",
            "resolved_by", "source_keys", "source_agreement", "uid", "masked"}
DERIVED_NAME = {"name_norm", "name_block"}
LEVEL_OF = {"personal": "confidential", "confidential": "confidential", "restricted": "restricted"}
EXACT = {"email": ([0.9, 0.1], [0.0001, 0.9999]), "digits": ([0.9, 0.1], [0.0001, 0.9999]),
         "code": ([0.9, 0.1], [0.05, 0.95]), "number": ([0.9, 0.1], [0.05, 0.95]), "date": ([0.9, 0.1], [0.05, 0.95])}
EMAIL_RE = r"^[^\s@]+@[^\s@]+\.[^\s@]+$"


def snake(s: str) -> str:
    return re.sub(r"(?<=[a-z0-9])([A-Z])", r"_\1", s.split(".")[-1]).lower()


def default_mask(type_: str) -> str:
    return {"phone": "phone", "email": "email", "digits": "last4"}.get(type_, "full")


def suggestions(d: Domain) -> list[dict]:
    """The domain's contract fields, offered when the user adds an attribute (nothing is added for him)."""
    out = []
    for f in d.scalars:
        t = f.get("kind", "text")
        t = "name" if f["column"] == d.cfg["name_field"] else t if t in TYPES else "text"
        level = LEVEL_OF.get(f.get("classification") or "", "none")
        out.append({"name": f["column"], "path": f"{f['parent']}.{f['json']}" if f.get("parent") else f["json"],
                    "type": t, "sensitivity": level, "mask": default_mask(t)})
    return out


def attributes(d: Domain, model: dict) -> list[dict]:
    """The model's attributes as definitions. An entry missing a type or sensitivity (a model saved before ADR-0028)
    takes the suggestion of the same name."""
    sug = {s["name"]: s for s in suggestions(d)}
    out = []
    for a in model.get("attributes") or []:
        a = {"name": snake(a)} if isinstance(a, str) else dict(a)
        s = sug.get(a.get("name"), {})
        a.setdefault("type", s.get("type", "text"))
        a.setdefault("sensitivity", s.get("sensitivity", "none"))
        a.setdefault("mask", default_mask(a["type"]))
        out.append(a)
    return out


def names(defs: list[dict]) -> list[str]:
    return [a["name"] for a in defs]


def name_attribute(defs: list[dict]) -> str | None:
    return next((a["name"] for a in defs if a.get("type") == "name"), None)


def required_of(model: dict) -> list[str]:
    return [snake(r) for r in model.get("required") or []]


def mapping_of(mapping: dict) -> dict:
    """attribute → source field; flows saved before ADR-0028 are keyed by attribute path."""
    return {snake(k): v for k, v in (mapping or {}).items()}


def extend(d: Domain, defs: list[dict]) -> list[str]:
    """Adds the model's new attributes to the domain's columns (in place: the running queries hold this object).
    Returns the columns added."""
    have, added = set(d.scalar_cols) | set(d.union_cols), []
    for a in defs:
        if a["name"] not in have:
            d.scalars.append({"column": a["name"], "json": a["name"], "kind": a["type"]})
            added.append(a["name"])
    return added


def model_domain(d: Domain, cfg: dict, defs: list[dict]) -> Domain:
    """The domain as the model types it: an attribute's type decides how its value is standardised."""
    kinds = {a["name"]: a["type"] for a in defs}
    scalars = [dict(f, kind=kinds[f["column"]]) if f["column"] in kinds else dict(f) for f in d.scalars]
    return Domain(name=d.name, cfg=cfg, prefix=d.prefix, scalars=scalars, lists=d.lists, structs=d.structs)


def _available(column: str, cols: set[str], types: dict[str, str]) -> bool:
    """Is a comparison, blocking key or DQ column computable from the model's attributes?"""
    if column in DERIVED_NAME:
        return "name" in types.values()
    if column == "phone_key":
        return "phone" in types.values()
    if column == "has_contact":
        return bool({"phone", "email"} & set(types.values()))
    if column.endswith("_count"):
        return False  # repeating groups are not attributes yet
    return column in cols


def comparisons_for(d: Domain, defs: list[dict]) -> list[dict]:
    """The comparisons the model's attributes allow: the contract's, then an exact comparison for every other
    attribute whose type compares exactly."""
    types = {a["name"]: a["type"] for a in defs}
    cols = set(types)
    out = [copy.deepcopy(c) for c in d.cfg["match"]["comparisons"] if _available(c["column"], cols, types)]
    have = {c["column"] for c in out}
    for a in defs:
        if a["type"] in EXACT and a["name"] not in have:
            m, u = EXACT[a["type"]]
            out.append({"column": a["name"], "m": list(m), "u": list(u)})
    return out


def blocking_for(d: Domain, defs: list[dict]) -> list[str]:
    types = {a["name"]: a["type"] for a in defs}
    out = [b for b in d.cfg["match"]["blocking"] if _available(b, set(types), types)]
    out += [a["name"] for a in defs if a["type"] in ("email", "digits") and a["name"] not in out]
    return out


def effective(d: Domain, model: dict) -> dict:
    """The domain configuration as the model sets it."""
    defs = attributes(d, model)
    types = {a["name"]: a["type"] for a in defs}
    cols = set(types)
    cfg = copy.deepcopy(d.cfg)
    cfg["name_field"] = name_attribute(defs) or cfg["name_field"]
    if cfg.get("block_field") not in cols:
        cfg["block_field"] = None
    cfg["model_columns"] = sorted(cols)
    cfg["attributes"] = defs
    required = set(required_of(model))
    exps = [e for e in cfg["dq"]["expectations"] if _available(e["column"], cols, types)]
    for e in exps:  # the model decides what is held: its required attributes (and the name, always)
        if e["kind"] == "not_null" and e["severity"] == "hold" and e["column"] not in required | {cfg["name_field"]}:
            e["severity"] = "flag"
    exps += [{"id": f"{a['name']}_format", "column": a["name"], "kind": "regex", "value": EMAIL_RE, "severity": "flag"}
             for a in defs if a["type"] == "email" and not any(e["column"] == a["name"] and e["kind"] == "regex" for e in exps)]
    have = {e["column"] for e in exps if e["kind"] == "not_null"}
    exps += [{"id": f"{c}_required", "column": c, "kind": "not_null", "severity": "hold"}
             for c in sorted(required | {cfg["name_field"]}) if c not in have]
    for e in exps:
        if e["column"] in required and e["kind"] == "not_null":
            e["severity"] = "hold"
    # the owner's match rules can hold every record with a finding: not compared, not mastered until fixed (§5)
    if (model.get("match") or {}).get("holdFindings"):
        for e in exps:
            e["severity"] = "hold"
    cfg["dq"]["expectations"] = exps
    allowed = comparisons_for(d, defs)
    on = set(model.get("comparisons") or [c["column"] for c in allowed])
    cfg["match"]["comparisons"] = [c for c in allowed if c["column"] in on]
    cfg["match"]["blocking"] = blocking_for(d, defs)
    cfg["match"]["auto_merge_threshold"] = float(model.get("autoMerge", cfg["match"]["auto_merge_threshold"]))
    cfg["match"]["review_threshold"] = float(model.get("review", cfg["match"]["review_threshold"]))
    cfg["match"]["model_version"] = f"{model['name']}-v{model['version']}"
    # the owner's match rules, when the model has them (openspec/changes/match-rules-in-model); none = this configuration
    # the owner's roles and the weights training learned for them (openspec/changes/match-training)
    cfg["match"]["rules"] = dict(model["match"], weights=model.get("weights") or {}) if (model.get("match") or {}).get("roles") else None
    cfg["version"] = f"{model['name']}-v{model['version']}"
    prio = {"steward": 0}
    for i, s in enumerate(model.get("sourcePriority") or [], start=1):
        prio.setdefault(s, i)
    # a source with a flow the owner has not placed yet comes last (openspec/changes/survivorship-per-attribute)
    for s in model.get("sources") or []:
        prio.setdefault(s, len(prio))
    own = model.get("survivorship") or {}
    cfg["survivorship"] = {"source_priority": prio, "attributes": own.get("attributes") or {}, "groups": own.get("groups") or []}
    return cfg


def to_record(d: Domain, raw: dict, mapping: dict, attrs: list[str]) -> dict:
    """A raw source record (its own field names) → the record of the model's attributes, shaped the way the domain
    standardises it (contract fields under their JSON names, new attributes under their own)."""
    mapping, by_col, out = mapping_of(mapping), {f["column"]: f for f in d.scalars}, {}
    for name in attrs:
        field = mapping.get(name)
        if not field or field not in raw:
            continue
        v = raw[field]
        if v is None or (isinstance(v, str) and not v.strip()):
            continue
        f = by_col.get(name, {"json": name})
        if f.get("parent"):
            out.setdefault(f["parent"], {})[f["json"]] = v
        else:
            out[f["json"]] = v
    return out


def problems_of_attributes(defs: list[dict]) -> list[str]:
    problems, seen = [], set()
    for a in defs:
        n = a.get("name") or ""
        if not NAME.match(n):
            problems.append(f"Technical name {n!r}: lower-case letters, digits and _ (starting with a letter, up to 40).")
        elif n in RESERVED or n.endswith("_count"):
            problems.append(f"Technical name {n!r} is used by the platform.")
        elif n in seen:
            problems.append(f"Two attributes are named {n}.")
        seen.add(n)
        if a.get("type") not in TYPES:
            problems.append(f"{n}: unknown type {a.get('type')!r}.")
        if a.get("sensitivity") not in LEVELS:
            problems.append(f"{n}: unknown sensitivity {a.get('sensitivity')!r}.")
        if a.get("mask") not in MASKS:
            problems.append(f"{n}: unknown masking rule {a.get('mask')!r}.")
    if sum(1 for a in defs if a.get("type") == "name") > 1:
        problems.append("Only one attribute can be the name.")
    return problems


def validate(d: Domain, model: dict) -> list[str]:
    """Problems that stop a model from being published."""
    defs = attributes(d, model)
    problems = problems_of_attributes(defs)
    if not name_attribute(defs):
        problems.append("The model needs a name attribute (an attribute of type name).")
    problems += [f"Required attribute not in the model: {a}" for a in required_of(model) if a not in names(defs)]
    if not float(model.get("review", 0.8)) < float(model.get("autoMerge", 0.95)) <= 1:
        problems.append("The review threshold must be below the auto-merge threshold.")
    from .rules import problems as rule_problems
    problems += rule_problems(model.get("match"), {a["name"]: a["type"] for a in defs})
    if not problems and not effective(d, model)["match"]["comparisons"]:
        problems.append("Switch on at least one comparison the model's attributes allow.")
    return problems


def _num(v):
    try:
        return float(str(v).strip())
    except (TypeError, ValueError):
        return None


def passes(raw: dict, filters: list | None) -> bool:
    """A Data sync flow's filters (openspec/changes/p1-trial): the record is taken when every condition holds.
    Values compare as text, trimmed; between compares numbers when both bounds and the value are numbers."""
    for f in filters or []:
        v = raw.get(f.get("col"))
        v = "" if v is None else str(v).strip()
        op, val = f.get("op"), str(f.get("val") or "").strip()
        if op == "eq" and v != val:
            return False
        if op == "ne" and v == val:
            return False
        if op in ("in", "notIn"):
            opts = {x.strip() for x in val.split(",") if x.strip()}
            if (v in opts) != (op == "in"):
                return False
        if op == "between":
            lo, hi = val, str(f.get("val2") or "").strip()
            n, a, b = _num(v), _num(lo), _num(hi)
            if None not in (n, a, b):
                if not a <= n <= b:
                    return False
            elif not (v and lo <= v <= hi):
                return False
    return True

