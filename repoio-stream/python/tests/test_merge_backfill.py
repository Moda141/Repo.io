"""Merge marks for golden records merged before the mark existed (openspec/changes/merged-golden-records, backfill)."""
from datetime import datetime

import pytest

from repoio_stream.merge_backfill import found_sql


@pytest.fixture(scope="module")
def spark(tmp_path_factory):
    pyspark = pytest.importorskip("pyspark.sql")
    s = (pyspark.SparkSession.builder.master("local[1]").appName("merge-backfill-test")
         .config("spark.sql.warehouse.dir", str(tmp_path_factory.mktemp("wh"))).getOrCreate())
    yield s


def test_a_retired_record_whose_keys_all_went_to_one_is_merged_into_it_and_a_split_is_not(spark):
    s, t = spark, datetime(2026, 12, 10, 9)
    s.sql("CREATE DATABASE IF NOT EXISTS golden")
    s.createDataFrame([
        ("C1", "Active", t, ["c4c:1", "c4c:2", "c4c:3"], None),
        ("C2", "Deactivated", t, ["c4c:2", "c4c:3"], None),       # both keys now on C1: merged into C1
        ("C3", "Deactivated", t, ["c4c:4", "c4c:5"], None),       # keys on C1 and C4: a split, no mark
        ("C4", "Active", t, ["c4c:5"], None),
        ("C5", "Deactivated", t, ["c4c:6"], "C1"),                # already marked: left alone
        ("C6", "Deactivated", t, [], None),                       # no keys: nothing to go on
    ], "master_id string, status string, changed_at timestamp, source_keys array<string>, merged_into string") \
        .write.mode("overwrite").saveAsTable("golden.customer")
    s.createDataFrame([("c4c:1", "C1"), ("c4c:2", "C1"), ("c4c:3", "C1"), ("c4c:4", "C1"), ("c4c:5", "C4"), ("c4c:6", "C1")],
                      "source_key string, master_id string").write.mode("overwrite").saveAsTable("golden.customer_xref")
    found = {r.master_id: r.merged_into for r in s.sql(found_sql("customer", "spark_catalog")).collect()}
    assert found == {"C2": "C1"}
