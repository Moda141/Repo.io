"""The user's model and source mappings applied to a domain (openspec/changes/model-driven-mastering).

The domain definition (config/<domain>.yaml) is the catalogue: every attribute the contract has, how it is
standardised, the DQ checks and the match comparisons available. A published model picks attributes from it and
sets required attributes, the comparisons switched on, the thresholds and the source priority. A deployed flow maps
a source system's own field names to the model's attributes. Raw records keep the source's names; this module turns
one into the record the pipeline standardises.
"""
from __future__ import annotations

import copy

from .domain import Domain

DERIVED_NAME = {"name_norm", "name_block"}


def attribute_path(f: dict) -> str:
    return f"{f['parent']}.{f['json']}" if f.get("parent") else f["json"]


def catalogue(d: Domain) -> list[dict]:
    """Attributes a model can pick: path (as in the contract), column, kind. Struct lists are not mappable yet."""
    return [{"path": attribute_path(f), "column": f["column"], "kind": f.get("kind", "text"),
             "classification": f.get("classification")} for f in d.scalars + d.lists]


def columns_of(d: Domain, attributes: list[str]) -> set[str]:
    by_path = {a["path"]: a["column"] for a in catalogue(d)}
    return {by_path[a] for a in attributes if a in by_path}


def _available(d: Domain, column: str, cols: set[str]) -> bool:
    """Is a comparison, blocking key or DQ column computable from the model's columns?"""
    name_col = d.cfg["name_field"]
    if column in DERIVED_NAME:
        return name_col in cols
    if column == "phone_key":
        return bool(set(d.phone_cols) & cols)
    if column == "has_contact":
        return bool((set(d.phone_cols) | {"email"}) & cols)
    if column.endswith("_count"):
        return column[:-6] in cols
    return column in cols


def effective(d: Domain, model: dict) -> dict:
    """The domain configuration as the model sets it."""
    cfg = copy.deepcopy(d.cfg)
    cols = columns_of(d, model["attributes"])
    cfg["model_columns"] = sorted(cols)
    required = columns_of(d, model.get("required") or [])
    exps = [e for e in cfg["dq"]["expectations"] if _available(d, e["column"], cols)]
    for e in exps:  # the model decides what is held: its required attributes (and the name, always)
        if e["kind"] == "not_null" and e["severity"] == "hold" and e["column"] not in required | {cfg["name_field"]}:
            e["severity"] = "flag"
    have = {e["column"] for e in exps if e["kind"] == "not_null"}
    exps += [{"id": f"{c}_required", "column": c, "kind": "not_null", "severity": "hold"}
             for c in sorted(required | {cfg["name_field"]}) if c not in have]
    for e in exps:
        if e["column"] in required and e["kind"] == "not_null":
            e["severity"] = "hold"
    cfg["dq"]["expectations"] = exps
    on = set(model.get("comparisons") or [c["column"] for c in cfg["match"]["comparisons"]])
    cfg["match"]["comparisons"] = [c for c in cfg["match"]["comparisons"] if c["column"] in on and _available(d, c["column"], cols)]
    cfg["match"]["blocking"] = [b for b in cfg["match"]["blocking"] if _available(d, b, cols)]
    cfg["match"]["auto_merge_threshold"] = float(model.get("autoMerge", cfg["match"]["auto_merge_threshold"]))
    cfg["match"]["review_threshold"] = float(model.get("review", cfg["match"]["review_threshold"]))
    cfg["match"]["model_version"] = f"{model['name']}-v{model['version']}"
    cfg["version"] = f"{model['name']}-v{model['version']}"
    prio = {"steward": 0}
    for i, s in enumerate(model.get("sourcePriority") or [], start=1):
        prio.setdefault(s, i)
    cfg["survivorship"]["source_priority"] = prio
    return cfg


def to_record(d: Domain, raw: dict, mapping: dict, attributes: list[str]) -> dict:
    """A raw source record (its own field names) → the contract-shaped record of the model's attributes."""
    out: dict = {}
    for path in attributes:
        field = mapping.get(path)
        if not field or field not in raw:
            continue
        v = raw[field]
        if v is None or (isinstance(v, str) and not v.strip()):
            continue
        if "." in path:
            parent, key = path.split(".", 1)
            out.setdefault(parent, {})[key] = v
        else:
            out[path] = v
    return out


def validate(d: Domain, model: dict) -> list[str]:
    """Problems that stop a model from being published."""
    known = {a["path"] for a in catalogue(d)}
    name_path = next(a["path"] for a in catalogue(d) if a["column"] == d.cfg["name_field"])
    problems = [f"Unknown attribute: {a}" for a in model["attributes"] if a not in known]
    if name_path not in model["attributes"]:
        problems.append(f"The model needs the name attribute ({name_path}).")
    problems += [f"Required attribute not in the model: {a}" for a in model.get("required") or [] if a not in model["attributes"]]
    if not float(model.get("review", 0.8)) < float(model.get("autoMerge", 0.95)) <= 1:
        problems.append("The review threshold must be below the auto-merge threshold.")
    if not effective(d, model)["match"]["comparisons"]:
        problems.append("Switch on at least one comparison the model's attributes allow.")
    return problems
