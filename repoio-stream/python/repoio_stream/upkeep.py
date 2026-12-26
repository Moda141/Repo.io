"""Table maintenance (compaction, snapshot expiry, lookup layout) and the domain summary the console reads."""
from __future__ import annotations

from contextlib import nullcontext
import time

from pyspark.sql import DataFrame
from pyspark.sql import SparkSession
from pyspark.sql import functions as F

from .maintenance import calls as maintenance_calls
from .maintenance import layout_calls
from .maintenance import retain_until
from .maintenance import tables as maintained_tables
from .settings import ENV, now
from .state import D, GOLDEN_LOCK, RAW_LOCK, SUMMARY_LOCK
from .summary import counted as summary_counted
from .summary import map_columns, summary_sql

def _count(s: SparkSession, table: str, meta: str) -> int:
    return s.sql(f"SELECT count(*) AS n FROM lake.{table}.{meta}").collect()[0].n


def _prop(s: SparkSession, table: str, key: str) -> str | None:
    rows = [r for r in s.sql(f"SHOW TBLPROPERTIES lake.{table}").collect() if r[0] == key]
    return rows[0][1] if rows else None


def _maintain_table(s: SparkSession, t: str, min_files: int, until: str) -> None:
    try:
        f0, s0 = _count(s, t, "files"), _count(s, t, "snapshots")
        laid = layout_calls(t, _prop(s, t, "repoio.layout"))
        if laid:  # once per table: sorted for its lookups, small files, bloom filters (console-read-path)
            t1 = time.monotonic()
            for sql in laid:
                s.sql(sql).collect()
            print(f"repoio: maintenance {t} laid out for lookups in {time.monotonic() - t1:.0f}s", flush=True)
            f0 = _count(s, t, "files")
        for sql in maintenance_calls(t, f0, min_files, until):
            s.sql(sql).collect()
        f1, s1 = _count(s, t, "files"), _count(s, t, "snapshots")
        print(f"repoio: maintenance {t} files {f0}->{f1} snapshots {s0}->{s1}", flush=True)
    except Exception as e:  # noqa: BLE001 - a table that fails is skipped; the next run tries again
        lines = [x.strip() for x in str(e).splitlines() if x.strip()]
        why = next((x for x in lines if "Exception" in x), lines[0] if lines else type(e).__name__)
        print(f"repoio: maintenance {t} skipped: {why[:300]}", flush=True)


def maintain(s: SparkSession, name: str) -> None:
    """Compacts the domain's tables and expires old snapshots (openspec/changes/table-maintenance), holding both locks
    so no micro-batch commits meanwhile (the same order as a reprocess: raw, then golden)."""
    min_files = int(ENV("REPOIO_MAINTENANCE_MIN_FILES", "20"))
    until = retain_until(now(), float(ENV("REPOIO_SNAPSHOT_RETAIN_HOURS", "24")))
    with RAW_LOCK, GOLDEN_LOCK:
        for t in maintained_tables(name):
            with SUMMARY_LOCK if t.endswith("_summary") else nullcontext():
                _maintain_table(s, t, min_files, until)


SUMMARY_SEEN: dict[str, tuple] = {}


def _last_snapshot(s: SparkSession, table: str):
    rows = s.sql(f"SELECT snapshot_id FROM lake.{table}.snapshots ORDER BY committed_at DESC LIMIT 1").collect()
    return rows[0].snapshot_id if rows else None


def summarize(s: SparkSession, name: str) -> bool:
    """Rebuilds golden.<name>_summary when a table it counts has a new snapshot (openspec/changes/console-read-path §3).
    Returns whether it rebuilt."""
    seen = tuple(_last_snapshot(s, t) for t in summary_counted(name))
    if SUMMARY_SEEN.get(name) == seen:
        return False
    t0 = time.monotonic()
    table = s.table(f"lake.golden.{name}")
    mc = map_columns(table.columns)  # the helicopter view's place and mobile columns, when the table has them
    golden = table.select("master_id", "status", "quality_score", "changed_at", "source_keys",
                          *sorted({c for c in mc.values() if c})).cache()
    try:
        golden.createOrReplaceTempView(f"summary_golden_{name}")
        rows = s.sql(summary_sql(name, f"summary_golden_{name}", **mc)).withColumn("built_at", F.current_timestamp())
        with SUMMARY_LOCK:
            rows.writeTo(f"lake.golden.{name}_summary").overwritePartitions()
    finally:
        golden.unpersist()
    SUMMARY_SEEN[name] = seen
    print(f"repoio: {name} summary rebuilt in {time.monotonic() - t0:.1f}s", flush=True)
    return True


def summary_tick(batch: DataFrame, _batch_id: int) -> None:
    """Keeps every started domain's summary current; its own query, so a long re-match never holds it up."""
    s = batch.sparkSession
    for name in list(D):
        try:
            summarize(s, name)
        except Exception as e:  # noqa: BLE001 - the service falls back to reading the tables; the next tick tries again
            print(f"repoio: {name} summary not rebuilt: {str(e).splitlines()[0][:300] if str(e) else type(e).__name__}", flush=True)
