"""What a reprocess stages again (openspec/changes/stream-restart): a stamp for what decides a staged row, and the
flow filters as a Spark pre-filter on the raw JSON that never drops a record `model.passes` takes."""
from __future__ import annotations

import hashlib
import json
import re

_PLAIN = re.compile(r"^[A-Za-z0-9_]+$")


def stage_stamp(cfg: dict, mapping: dict | None) -> str:
    """The model configuration and the source's mapping: the same raw record with the same stamp stages the same row.
    The flow filters are left out: they decide whether a record is taken, not what its row holds."""
    body = json.dumps({"cfg": cfg, "mapping": mapping or {}}, sort_keys=True, default=str)
    return hashlib.sha256(body.encode()).hexdigest()[:32]


def _lit(v: str) -> str:
    return "'" + v.replace("\\", "\\\\").replace("'", "\\'") + "'"


def filter_sql(filters: list | None, column: str = "record") -> str:
    """A Spark SQL condition on the raw JSON for a flow's filters, or "true". Only eq and in on plain field names are
    pushed down; the other conditions, and any value Spark and Python may print differently (true/false, numbers,
    objects and arrays), are left for `passes` in Python. So the condition keeps at least every record passes() takes."""
    parts = []
    for f in filters or []:
        col, op = str(f.get("col") or ""), f.get("op")
        if op not in ("eq", "in") or not _PLAIN.match(col):
            continue
        val = str(f.get("val") or "").strip()
        opts = [val] if op == "eq" else sorted({x.strip() for x in val.split(",") if x.strip()})
        if not opts and op == "in":
            continue  # passes() keeps nothing for an empty list; Python says so
        j = f"get_json_object({column}, '$.{col}')"
        text = f"trim(coalesce({j}, ''))"
        parts.append(f"({text} IN ({', '.join(_lit(o) for o in opts)}) "
                     f"OR lower(trim({j})) IN ('true', 'false') "
                     f"OR trim({j}) RLIKE '^-?[0-9]' "
                     f"OR trim({j}) RLIKE '^[\\\\[{{]')")
    return " AND ".join(parts) or "true"
