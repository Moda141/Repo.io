"""Maps a source export (C4C) to Customer records, grouping rows of the same account (one sales area per row).

Raw ingestion keeps what the source has: it checks that each row has a source ID and a name, and reports anything
it cannot read. Completeness and formats are checked later by the DQ gate (M3), which quarantines instead of
dropping (openspec/changes/mdm-processing-m3).
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from importlib import resources

import yaml


@dataclass
class RowError:
    line: int
    source_id: str | None
    field: str | None
    message: str
    message_ar: str


@dataclass
class Mapped:
    records: dict[str, dict] = field(default_factory=dict)
    lines: dict[str, list[int]] = field(default_factory=dict)
    errors: list[RowError] = field(default_factory=list)
    total_rows: int = 0


def load_mapping(name: str = "c4c_customer") -> dict:
    text = resources.files("repoio_ingest").joinpath(f"mappings/{name}.yaml").read_text(encoding="utf-8")
    return yaml.safe_load(text)


def _index(header: list[str], aliases: list[str], field_name: str) -> int | None:
    norm = [h.strip().lower() for h in header]
    for a in [field_name, *aliases]:
        a = a.strip().lower()
        if a in norm:
            return norm.index(a)
    return None


class MissingColumns(ValueError):
    pass


def map_rows(rows: list[list[str]], mapping: dict) -> Mapped:
    if not rows:
        raise MissingColumns("The file has no rows.")
    header, body = rows[0], rows[1:]
    name_field = mapping.get("name_field", "name")
    src_idx = _index(header, mapping["source_id"], "sourceId")
    name_idx = _index(header, mapping["fields"][name_field], name_field)
    missing = [n for n, i in (("source ID (e.g. Account ID or sourceId)", src_idx), (name_field, name_idx)) if i is None]
    if missing:
        raise MissingColumns("The file is missing these columns: " + ", ".join(missing) + ".")
    cols = {f: _index(header, a, f) for f, a in mapping["fields"].items()}
    struct = mapping.get("struct") or {}
    area_cols = {f: _index(header, a, f) for f, a in (struct.get("fields") or {}).items()}
    out = Mapped()
    for n, row in enumerate(body, start=2):
        if not any(c for c in row):
            continue
        out.total_rows += 1
        get = lambda i: row[i].strip() if i is not None and i < len(row) and row[i] is not None else ""  # noqa: E731
        sid = get(src_idx)
        if not sid:
            out.errors.append(RowError(n, None, "sourceId", "The row has no source ID.",
                                       "الصف بدون رقم حساب المصدر."))
            continue
        rec = out.records.setdefault(sid, {})
        out.lines.setdefault(sid, []).append(n)
        for f, i in cols.items():
            v = get(i)
            if not v:
                continue
            if f in mapping.get("list_fields", ["finalStages", "authorIds"]):
                v = [x.strip() for x in v.replace(";", ",").split(",") if x.strip()]
            if "." in f:
                parent, child = f.split(".", 1)
                rec.setdefault(parent, {}).setdefault(child, v)
            else:
                rec.setdefault(f, v)
        area = {f: get(i) for f, i in area_cols.items() if get(i)}
        if area:
            areas = rec.setdefault(struct["json"], [])
            if area not in areas:
                areas.append(area)
    for sid in list(out.records):
        if not out.records[sid].get(name_field):
            out.errors.append(RowError(out.lines[sid][0], sid, name_field, "The record has no name.", "السجل بدون اسم."))
            del out.records[sid]
    return out


def envelope(source_system: str, source_id: str, record: dict, batch_id: str, channel: str, received_at: str,
             entity: str = "customer") -> dict:
    """The raw.<entity> message: provenance plus an idempotency key (the same record twice gives the same key)."""
    canonical = json.dumps(record, sort_keys=True, ensure_ascii=False)
    return {
        "entity": entity,
        "sourceSystem": source_system,
        "sourceId": source_id,
        "sourceKey": f"{source_system}:{source_id}",
        "idempotencyKey": hashlib.sha256(f"{source_system}:{source_id}:{canonical}".encode()).hexdigest(),
        "batchId": batch_id,
        "channel": channel,
        "receivedAt": received_at,
        "record": record,
    }
