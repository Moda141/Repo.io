"""The heavy runs worker (openspec/changes/solid-refactor, phase 1) never writes a golden table (ADR-0020)."""
import ast
from pathlib import Path

PKG = Path(__file__).resolve().parents[1] / "repoio_stream"
WORKER = ("runs", "preview", "train_job")


def _imported(module: str) -> set[str]:
    tree = ast.parse((PKG / f"{module}.py").read_text(encoding="utf-8"))
    out = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom) and n.level:
            out.add(n.module or "")
            out.update(f"{n.module}.{a.name}" for a in n.names)
    return out


def _closure(start: tuple[str, ...]) -> set[str]:
    seen, todo = set(), list(start)
    while todo:
        m = todo.pop()
        if m in seen or not (PKG / f"{m}.py").exists():
            continue
        seen.add(m)
        todo += [x for x in _imported(m) if "." not in x]
    return seen


def test_the_worker_does_not_load_the_stages_that_write_golden_tables():
    loaded = _closure(WORKER)
    for writer in ("master_stage", "requests_stage", "apply_rematch", "ingest_stage", "job"):
        assert writer not in loaded, f"{writer} is reachable from the runs worker"


def test_the_worker_takes_no_golden_lock():
    for m in _closure(WORKER):
        assert "state.GOLDEN_LOCK" not in _imported(m), m


def test_the_preview_writes_only_its_shadow_tables():
    text = (PKG / "preview.py").read_text(encoding="utf-8")
    writes = [line for line in text.splitlines() if ".writeTo(" in line or "MERGE INTO" in line or "UPDATE lake." in line]
    assert writes and all("lake.rematch." in w for w in writes), writes
