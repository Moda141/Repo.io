"""Iceberg table maintenance (openspec/changes/table-maintenance): the stream commits every micro-batch in
merge-on-read mode, so its tables collect small data files, delete files and snapshots that every read has to plan
over. The stream is their only writer (ADR-0020) and runs this holding its locks."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone


def tables(name: str) -> list[str]:
    """The tables the stream writes for a domain (namespace.table)."""
    return [f"raw.{name}", f"raw.{name}_absent", f"staged.{name}", f"quarantine.{name}", f"matched.{name}_pairs",
            f"golden.{name}", f"golden.{name}_xref", f"golden.{name}_change_log", f"golden.{name}_summary"]


def retain_until(now: datetime, hours: float) -> str:
    """The expiry limit as a Spark timestamp literal in UTC: snapshots older than this go (the last few stay)."""
    t = (now.astimezone(timezone.utc) - timedelta(hours=hours)).replace(microsecond=0)
    return t.strftime("%Y-%m-%d %H:%M:%S") + "Z"


# How each table is read by the console (openspec/changes/console-read-path): sorted by its lookup column, small files
# and row groups and a bloom filter on it, so Trino finds one record by reading one row group, not a whole file.
LAYOUT_VERSION = "1"
_PROPS = {"write.target-file-size-bytes": "33554432", "write.parquet.row-group-size-bytes": "4194304"}


def layout(table: str) -> tuple[list[str], list[str]] | None:
    """(sort columns, bloom filter columns) of a table the console looks records up in, or None."""
    ns, _, t = table.partition(".")
    if ns == "golden" and t.endswith("_change_log"):
        return ["master_id", "changed_at"], ["master_id"]
    if ns == "golden" and t.endswith("_summary"):
        return None  # a few hundred rows, read whole
    if ns == "golden" and t.endswith("_xref"):
        return ["master_id"], ["master_id", "source_key"]
    if ns == "golden":
        return ["master_id"], ["master_id"]
    if ns == "staged":
        return ["source_key"], ["source_key"]
    # the review lists read the open rows only, newest or most likely first: sorted by status, a list skips the
    # decided rows' row groups; a decision looks one row up by its ID
    if ns == "matched" and t.endswith("_pairs"):
        return ["status", "match_probability"], ["pair_id"]
    if ns == "quarantine":
        return ["status", "received_at"], ["source_key"]
    return None


def layout_calls(table: str, current: str | None, catalog: str = "lake") -> list[str]:
    """The statements that lay a table out for its lookups, once (current: its repoio.layout property)."""
    lay = layout(table)
    if not lay or current == LAYOUT_VERSION:
        return []
    sort, bloom = lay
    props = dict(_PROPS)
    props.update({f"write.parquet.bloom-filter-enabled.column.{c}": "true" for c in bloom})
    t = f"{catalog}.{table}"
    pairs = ", ".join("'%s'='%s'" % kv for kv in props.items())
    return [
        f"ALTER TABLE {t} SET TBLPROPERTIES ({pairs})",
        f"ALTER TABLE {t} WRITE ORDERED BY {', '.join(sort)}",
        # the files written before the layout: rewritten once, sorted, in the new size
        f"CALL {catalog}.system.rewrite_data_files(table => '{table}', strategy => 'sort', "
        "options => map('rewrite-all', 'true'))",
        f"ALTER TABLE {t} SET TBLPROPERTIES ('repoio.layout'='{LAYOUT_VERSION}')",
    ]


def calls(table: str, files: int, min_files: int, until: str, catalog: str = "lake") -> list[str]:
    """The procedure calls for one table: compaction (and its manifests) only past min_files, snapshot expiry always.
    A table laid out for lookups is compacted sorted, so it stays laid out."""
    out = []
    if files > min_files:
        strategy = "strategy => 'sort', " if layout(table) else ""
        out.append(f"CALL {catalog}.system.rewrite_data_files(table => '{table}', {strategy}"
                   "options => map('min-input-files', '2', 'delete-file-threshold', '1'))")
    out.append(f"CALL {catalog}.system.expire_snapshots(table => '{table}', older_than => TIMESTAMP '{until}', "
               "retain_last => 5)")
    if files > min_files:
        out.append(f"CALL {catalog}.system.rewrite_manifests(table => '{table}')")
    return out


def due(last: float | None, now: float, started: float, every_min: float, first_min: float) -> bool:
    """Whether a run is due: the first one first_min after start, then every every_min (monotonic seconds)."""
    if last is None:
        return now - started >= first_min * 60
    return now - last >= every_min * 60
