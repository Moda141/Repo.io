"""Which source records still exist (openspec/changes/upload-replace). Pure functions, tested without Spark."""
from __future__ import annotations


def golden_status(deactivated: bool, previous: str | None, has_sources: bool) -> str:
    """Deactivated by a steward or a merge stays so; a record left with no source is Absent (upload-replace) until a
    source comes back; otherwise Active."""
    if deactivated or previous == "Deactivated":
        return "Deactivated"
    return "Active" if has_sources else "Absent"


def absent_keys(seen: set[str], source_system: str, present_ids: list[str]) -> list[str]:
    """The source's keys seen before and not in the replace file (openspec/changes/upload-replace)."""
    present = {f"{source_system}:{i}" for i in present_ids}
    return sorted(k for k in seen if k.startswith(source_system + ":") and k not in present)


def merge_marks(master: str, was, status: str, merged: dict[str, str], joined: dict[str, list[str]]):
    """A golden record's merge mark and history lines (openspec/changes/merged-golden-records): merged into another one
    now, it keeps that one; a Deactivated record keeps the mark it had; any other has none. The one it joined records
    each record merged from. Returns (merged_into, [(field, old, new)])."""
    was = was if isinstance(was, str) and was else None
    into = merged.get(master) or (was if status == "Deactivated" else None)
    lines = [("merged_into", was, merged[master])] if master in merged and merged[master] != was else []
    lines += [("merged_from", None, a) for a in sorted(joined.get(master, []))]
    return into, lines
