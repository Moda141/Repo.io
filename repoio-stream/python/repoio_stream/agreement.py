"""How far the source systems of a golden record agree (openspec/changes/record-rating): of the attributes two or more
systems fill, the share they hold the same value of. Written with survivorship; records from before the column get it
once."""
from __future__ import annotations

import time

from .domain import Domain

CHUNK = 5000  # golden records computed at a time, so a backfill stays bounded in memory
STEWARD = "steward"  # a correction, not a source system


def _text(v) -> str:
    return "" if v is None or v != v else " ".join(str(v).split()).casefold()


def source_agreement(sources: list[dict], columns: list[str]) -> float | None:
    """0 to 1, or None when fewer than two source systems hold the record."""
    systems: dict[str, list[dict]] = {}
    for s in sources:
        if s["source_system"] != STEWARD:
            systems.setdefault(s["source_system"], []).append(s)
    if len(systems) < 2:
        return None
    same = compared = 0
    for c in columns:
        held = [vals for rows in systems.values() if (vals := {_text(r.get(c)) for r in rows} - {""})]
        if len(held) < 2:
            continue
        compared += 1
        same += bool(set.intersection(*held))
    return round(same / compared, 3) if compared else 0.0


def missing_sql(name: str, catalog: str = "lake") -> str:
    """The active golden records of two or more source systems without the measure."""
    return (f"SELECT master_id FROM {catalog}.golden.{name} WHERE status = 'Active' AND source_agreement IS NULL AND "
            f"size(array_distinct(filter(transform(source_keys, k -> substring_index(k, ':', 1)), k -> k <> '{STEWARD}'))) > 1")


def backfill(s, d: Domain, catalog: str = "lake") -> int:
    """Writes the measure on the records that miss it; returns how many. Finds nothing once they have it."""
    t0, n, cols = time.monotonic(), d.name, list(d.scalar_cols)
    ids = sorted(r.master_id for r in s.sql(missing_sql(n, catalog)).collect())
    for i in range(0, len(ids), CHUNK):
        s.createDataFrame([(m,) for m in ids[i:i + CHUNK]], "master_id STRING").createOrReplaceTempView(f"agreement_ids_{n}")
        rows = s.sql(f"SELECT x.master_id AS m, t.source_system, {', '.join('t.' + c for c in cols)} "
                     f"FROM {catalog}.golden.{n}_xref x LEFT SEMI JOIN agreement_ids_{n} i ON i.master_id = x.master_id "
                     f"JOIN {catalog}.staged.{n} t ON t.source_key = x.source_key").collect()
        by: dict[str, list[dict]] = {}
        for r in rows:
            by.setdefault(r.m, []).append(r.asDict())
        found = [(m, a) for m, src in by.items() if (a := source_agreement(src, cols)) is not None]
        if not found:
            continue
        s.createDataFrame(found, "master_id STRING, source_agreement DOUBLE").createOrReplaceTempView(f"agreement_in_{n}")
        s.sql(f"MERGE INTO {catalog}.golden.{n} t USING agreement_in_{n} f ON t.master_id = f.master_id "
              "WHEN MATCHED THEN UPDATE SET source_agreement = f.source_agreement")
    if ids:
        print(f"repoio: {n} source agreement written on {len(ids)} golden records in {time.monotonic() - t0:.1f}s", flush=True)
    return len(ids)
