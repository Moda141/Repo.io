"""Maintenance and the rebuild of a summary never work on its table at once (openspec/changes/table-maintenance)."""
from repoio_stream import upkeep
from repoio_stream.state import GOLDEN_LOCK, SUMMARY_LOCK


def test_maintenance_holds_the_summary_lock_for_the_summary_only(monkeypatch):
    held = {}
    monkeypatch.setattr(upkeep, "_maintain_table", lambda s, t, *a: held.update({t: (SUMMARY_LOCK.locked(), GOLDEN_LOCK.locked())}))
    upkeep.maintain(None, "customer")
    assert held.pop("golden.customer_summary") == (True, True)
    assert set(held.values()) == {(False, True)}
    assert not SUMMARY_LOCK.locked()


def test_a_rebuild_writes_under_the_lock(monkeypatch):
    seen = []

    class Any:  # stands for the Spark objects: only the moment of the write matters here
        columns = ["master_id"]

        def __getattr__(self, name):
            return lambda *a, **k: self

        def overwritePartitions(self):
            seen.append(SUMMARY_LOCK.locked())

    monkeypatch.setattr(upkeep, "_last_snapshot", lambda s, t: 1)
    monkeypatch.setattr(upkeep, "map_columns", lambda c: {})
    monkeypatch.setattr(upkeep, "summary_sql", lambda *a, **k: "")
    monkeypatch.setattr(upkeep.F, "current_timestamp", lambda: None)
    monkeypatch.setattr(upkeep, "SUMMARY_SEEN", {})
    assert upkeep.summarize(Any(), "customer")
    assert seen == [True] and not SUMMARY_LOCK.locked()
