"""The merge mark for golden records merged before the mark existed (openspec/changes/merged-golden-records, backfill).

A merge since 2026-12-17 writes merged_into on the retired golden record and a merged_into / merged_from line in both
histories. One merged earlier is Deactivated with no mark. Its golden row still lists the source keys it had (a
Deactivated record keeps its last values), and the xref says where each of them is now: when all of them now belong to
one other golden record, that is the one it merged into. The mark and the two history lines are written once, dated
when the record was retired; a record whose keys went to several golden records keeps no mark (a split). Idempotent:
a marked record is never looked at again."""
from __future__ import annotations

import time


def found_sql(name: str, catalog: str = "lake") -> str:
    """(master_id, merged_into, at): each unmarked Deactivated golden record whose source keys all belong to one other
    golden record now, with the time it was retired."""
    g, x = f"{catalog}.golden.{name}", f"{catalog}.golden.{name}_xref"
    return (f"SELECT d.master_id, min(x.master_id) AS merged_into, max(d.changed_at) AS at "
            f"FROM (SELECT master_id, changed_at, sk FROM {g} LATERAL VIEW explode(source_keys) e AS sk "
            f"WHERE status = 'Deactivated' AND merged_into IS NULL) d "
            f"JOIN {x} x ON x.source_key = d.sk AND x.master_id <> d.master_id "
            f"GROUP BY d.master_id HAVING count(DISTINCT x.master_id) = 1")


def backfill(s, name: str, catalog: str = "lake") -> int:
    """Marks the merges found by found_sql and writes their history lines; returns how many it marked."""
    t0 = time.monotonic()
    found = s.sql(found_sql(name, catalog)).cache()
    try:
        n = found.count()
        if not n:
            return 0
        found.createOrReplaceTempView(f"merge_backfill_{name}")
        s.sql(f"MERGE INTO {catalog}.golden.{name} t USING merge_backfill_{name} f ON t.master_id = f.master_id "
              "WHEN MATCHED AND t.merged_into IS NULL THEN UPDATE SET merged_into = f.merged_into")
        s.sql(f"INSERT INTO {catalog}.golden.{name}_change_log "
              f"SELECT uuid(), master_id, 'merged_into', NULL, merged_into, NULL, 'backfill', at FROM merge_backfill_{name} "
              f"UNION ALL SELECT uuid(), merged_into, 'merged_from', NULL, master_id, NULL, 'backfill', at FROM merge_backfill_{name}")
        print(f"repoio: {name} merge marks backfilled on {n} golden records in {time.monotonic() - t0:.1f}s", flush=True)
        return n
    finally:
        found.unpersist()
