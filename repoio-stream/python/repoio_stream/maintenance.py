"""Iceberg table maintenance (openspec/changes/table-maintenance): the stream commits every micro-batch in
merge-on-read mode, so its tables collect small data files, delete files and snapshots that every read has to plan
over. The stream is their only writer (ADR-0020) and runs this holding its locks."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone


def tables(name: str) -> list[str]:
    """The tables the stream writes for a domain (namespace.table)."""
    return [f"raw.{name}", f"raw.{name}_absent", f"staged.{name}", f"quarantine.{name}", f"matched.{name}_pairs",
            f"golden.{name}", f"golden.{name}_xref", f"golden.{name}_change_log"]


def retain_until(now: datetime, hours: float) -> str:
    """The expiry limit as a Spark timestamp literal in UTC: snapshots older than this go (the last few stay)."""
    t = (now.astimezone(timezone.utc) - timedelta(hours=hours)).replace(microsecond=0)
    return t.strftime("%Y-%m-%d %H:%M:%S") + "Z"


def calls(table: str, files: int, min_files: int, until: str, catalog: str = "lake") -> list[str]:
    """The procedure calls for one table: compaction (and its manifests) only past min_files, snapshot expiry always."""
    out = []
    if files > min_files:
        out.append(f"CALL {catalog}.system.rewrite_data_files(table => '{table}', "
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
