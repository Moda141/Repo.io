"""Keeps only the configuration parts of the prototype's models for the production console (CLAUDE.md rule 2): the
check catalog, widget map, request types, quality dimensions, API catalog, permission list and the like. Records,
counts, people, runs and every other sample value stay in repoio-ui/design-reference and are never shipped.
Usage: python3 tools/split_config.py   (writes webapp/model/config/<model>.json)"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT.parent / "design-reference/openui5-prototype/webapp/model"
OUT = ROOT / "webapp/model/config"
KEEP = {
    "golden": ["editingStatus", "variants"],
    "dq": ["dims", "checks", "presets", "pythonTemplate", "allowedPackages"],
    "rules": ["methods", "checkCatalog"],
    "templates": ["systemNames", "systems", "scope", "scopeSystems", "identifiers", "schema", "widgets", "types", "starters"],
    "refdata": ["systemNames"],
    "users": ["permissions"],
    "api": ["apis"],
    "home": ["links", "actions", "steps"],
}
OUT.mkdir(parents=True, exist_ok=True)
for name, keys in KEEP.items():
    src = json.loads((SRC / f"{name}.json").read_text(encoding="utf-8"))
    out = {"_comment": f"Configuration kept from the prototype's {name}.json by tools/split_config.py; no sample records."}
    out.update({k: src[k] for k in keys if k in src})
    (OUT / f"{name}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(OUT / f"{name}.json")
