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
