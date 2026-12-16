"""The domain summary (openspec/changes/console-read-path §3): the counts the console reads instead of every record."""
from datetime import datetime

import pytest

from repoio_stream.maintenance import layout, tables
from repoio_stream.summary import counted, summary_sql


def test_the_summary_is_maintained_but_not_laid_out_for_lookups():
    assert "golden.customer_summary" in tables("customer")
    assert layout("golden.customer_summary") is None
    assert counted("customer") == ["golden.customer", "raw.customer", "quarantine.customer", "matched.customer_pairs"]


@pytest.fixture(scope="module")
def spark(tmp_path_factory):
    pyspark = pytest.importorskip("pyspark.sql")
    s = (pyspark.SparkSession.builder.master("local[1]").appName("summary-test")
         .config("spark.sql.warehouse.dir", str(tmp_path_factory.mktemp("wh"))).getOrCreate())
    yield s


def test_the_summary_counts_what_the_list_and_the_statistics_show(spark):
    s = spark
    t = lambda h: datetime(2026, 12, 15, h)  # noqa: E731
    for db in ("raw", "quarantine", "matched"):
        s.sql(f"CREATE DATABASE IF NOT EXISTS {db}")
    s.createDataFrame([("c4c", "a", t(8)), ("c4c", "a", t(9)), ("c4c", "b", t(7)), ("erp", "c", t(6)), ("erp", "d", t(5))],
                      "source_system string, source_key string, received_at timestamp") \
        .write.mode("overwrite").saveAsTable("raw.customer")
    s.createDataFrame([("open",), ("released",)], "status string").write.mode("overwrite").saveAsTable("quarantine.customer")
    s.createDataFrame([("open",), ("open",), ("confirmed",)], "status string").write.mode("overwrite") \
        .saveAsTable("matched.customer_pairs")
    s.createDataFrame([
        ("C1", "Active", 95.0, t(9), ["c4c:1", "c4c:2"]),
        ("C2", "Active", 85.0, t(11), ["c4c:3", "erp:9"]),
        ("C3", "Deactivated", 50.0, t(10), ["erp:4"]),
        ("C4", "Active", None, t(11), ["c4c:5"]),
    ], "master_id string, status string, quality_score double, changed_at timestamp, source_keys array<string>") \
        .createOrReplaceTempView("g")
    rows = s.sql(summary_sql("customer", "g", catalog="spark_catalog", newest=3)).collect()
    by = {}
    for r in rows:
        by.setdefault(r.kind, {})[r.k] = r
    assert by["total"][""].n == 4
    assert {k: r.n for k, r in by["status"].items()} == {"Active": 3, "Deactivated": 1}
    assert {k: r.n for k, r in by["quality"].items()} == {"high": 1, "mid": 1, "low": 1}  # unscored C4 in no band
    assert by["stats"][""].v == pytest.approx(230 / 3) and by["stats"][""].at == t(11)
    assert {k: r.n for k, r in by["source"].items()} == {"c4c": 3, "erp": 2}  # golden records, not source keys
    # per source system: records (keys), rows (versions) and the last received, for the source tables
    assert {k: (r.n, r.v, r.at) for k, r in by["rawSource"].items()} == {"c4c": (2, 3.0, t(9)), "erp": (2, 2.0, t(6))}
    assert (by["raw"][""].n, by["quarantined"][""].n, by["pairs"][""].n, by["openPairs"][""].n) == (5, 1, 3, 2)
    # the newest, most recent change first, master ID breaking a tie; only as many as asked
    assert sorted((r.n, k) for k, r in by["newest"].items()) == [(1, "C2"), (2, "C4"), (3, "C3")]
