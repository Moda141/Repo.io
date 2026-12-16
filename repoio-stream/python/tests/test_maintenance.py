"""openspec/changes/table-maintenance: which tables, which calls, when."""
from datetime import datetime, timezone

from repoio_stream.maintenance import calls, due, retain_until, tables


def test_every_table_the_stream_writes():
    assert tables("customer") == ["raw.customer", "raw.customer_absent", "staged.customer", "quarantine.customer",
                                  "matched.customer_pairs", "golden.customer", "golden.customer_xref",
                                  "golden.customer_change_log", "golden.customer_summary"]


def test_small_tables_only_expire_snapshots():
    c = calls("golden.customer", 16, 20, "2026-12-07 09:00:00Z")
    assert len(c) == 1 and "expire_snapshots" in c[0] and "retain_last => 5" in c[0]


def test_many_files_compact_expire_and_rewrite_manifests():
    c = calls("quarantine.customer", 10420, 20, "2026-12-07 09:00:00Z")
    assert [x.split("(")[0] for x in c] == ["CALL lake.system.rewrite_data_files", "CALL lake.system.expire_snapshots",
                                            "CALL lake.system.rewrite_manifests"]
    assert "'delete-file-threshold', '1'" in c[0] and "TIMESTAMP '2026-12-07 09:00:00Z'" in c[1]


def test_retention_is_utc():
    now = datetime(2026, 12, 8, 11, 30, 15, 999, tzinfo=timezone.utc)
    assert retain_until(now, 24) == "2026-12-07 11:30:15Z"


def test_first_run_after_the_delay_then_every_interval():
    assert not due(None, 100 + 299, 100, 60, 5)
    assert due(None, 100 + 300, 100, 60, 5)
    assert not due(1000, 1000 + 3599, 0, 60, 5)
    assert due(1000, 1000 + 3600, 0, 60, 5)


def test_lookup_tables_are_laid_out_once_and_compacted_sorted():
    """openspec/changes/console-read-path: golden by master ID, staged by source key; small files, bloom filters."""
    from repoio_stream.maintenance import LAYOUT_VERSION, calls, layout, layout_calls
    assert layout("golden.customer") == (["master_id"], ["master_id"])
    assert layout("golden.customer_xref")[0] == ["master_id"]
    assert layout("golden.customer_change_log")[0] == ["master_id", "changed_at"]
    assert layout("staged.customer") == (["source_key"], ["source_key"])
    assert layout("raw.customer") is None and layout("rematch.customer_pairs") is None
    # the review lists read the open rows: sorted by status first, so the decided rows' row groups are skipped
    assert layout("matched.customer_pairs") == (["status", "match_probability"], ["pair_id"])
    assert layout("quarantine.customer") == (["status", "received_at"], ["source_key"])
    sql = layout_calls("golden.customer", None)
    assert "WRITE ORDERED BY master_id" in sql[1]
    assert "bloom-filter-enabled.column.master_id'='true'" in sql[0] and "'write.target-file-size-bytes'='33554432'" in sql[0]
    assert "strategy => 'sort'" in sql[2] and "rewrite-all" in sql[2]
    assert f"'repoio.layout'='{LAYOUT_VERSION}'" in sql[3]
    assert layout_calls("golden.customer", LAYOUT_VERSION) == []
    assert layout_calls("raw.customer", None) == []
    assert "strategy => 'sort'" in calls("golden.customer", 30, 20, "2026-01-01 00:00:00Z")[0]
    assert "strategy" not in calls("raw.customer", 30, 20, "2026-01-01 00:00:00Z")[0]
