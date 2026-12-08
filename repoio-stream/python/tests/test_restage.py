"""openspec/changes/stream-restart: the Spark pre-filter keeps every record passes() takes, and the stage stamp
changes with the model or the mapping but not with the filters."""
import json

import pytest

from repoio_stream.model import passes
from repoio_stream.restage import filter_sql, stage_stamp

RECORDS = [
    {"CustomerType_KUTText": "Teacher", "Region": "CAI"},
    {"CustomerType_KUTText": " Teacher ", "Region": "ALX"},
    {"CustomerType_KUTText": "Educational Guidance"},
    {"CustomerType_KUTText": "Retailer", "Region": "CAI"},
    {"CustomerType_KUTText": None},
    {},
    {"CustomerType_KUTText": "مدرس", "Region": "الجيزة"},
    {"Flag": True}, {"Flag": False}, {"Flag": "True"},
    {"Code": 10}, {"Code": "10"}, {"Code": 10.0}, {"Code": 1e21},
    {"Nested": {"a": 1}}, {"Nested": [1, 2]},
    {"Quote": "O'Neil"}, {"Quote": "back\\slash"},
]

FILTERS = [
    [],
    [{"col": "CustomerType_KUTText", "op": "eq", "val": "Teacher"}],
    [{"col": "CustomerType_KUTText", "op": "in", "val": "Educational Guidance,Teacher"}],
    [{"col": "CustomerType_KUTText", "op": "eq", "val": "Educational Guidance"},
     {"col": "CustomerType_KUTText", "op": "eq", "val": "Teacher"}],
    [{"col": "CustomerType_KUTText", "op": "eq", "val": ""}],
    [{"col": "CustomerType_KUTText", "op": "in", "val": ""}],
    [{"col": "CustomerType_KUTText", "op": "eq", "val": "مدرس"}, {"col": "Region", "op": "ne", "val": "CAI"}],
    [{"col": "Flag", "op": "eq", "val": "True"}],
    [{"col": "Code", "op": "in", "val": "10, 11"}],
    [{"col": "Code", "op": "eq", "val": "10.0"}],
    [{"col": "Nested", "op": "eq", "val": "{'a': 1}"}],
    [{"col": "Quote", "op": "eq", "val": "O'Neil"}],
    [{"col": "Quote", "op": "eq", "val": "back\\slash"}],
    [{"col": "Region", "op": "between", "val": "A", "val2": "D"}],
    [{"col": "odd name", "op": "eq", "val": "x"}],
]


@pytest.fixture(scope="module")
def spark():
    pyspark = pytest.importorskip("pyspark.sql")
    s = pyspark.SparkSession.builder.master("local[1]").appName("restage-test").getOrCreate()
    yield s
    s.stop()


def test_spark_filter_never_drops_what_passes_takes(spark):
    rows = [(i, json.dumps(r, ensure_ascii=False)) for i, r in enumerate(RECORDS)]
    df = spark.createDataFrame(rows, "i INT, record STRING")
    df.createOrReplaceTempView("raw_t")
    for filters in FILTERS:
        kept = {r.i for r in spark.sql(f"SELECT i FROM raw_t WHERE {filter_sql(filters)}").collect()}
        taken = {i for i, r in enumerate(RECORDS) if passes(r, filters)}
        assert taken <= kept, (filters, taken - kept)


def test_spark_filter_leaves_out_records_it_can_decide(spark):
    rows = [(i, json.dumps(r, ensure_ascii=False)) for i, r in enumerate(RECORDS)]
    spark.createDataFrame(rows, "i INT, record STRING").createOrReplaceTempView("raw_t")
    f = [{"col": "CustomerType_KUTText", "op": "in", "val": "Educational Guidance,Teacher"}]
    kept = {r.i for r in spark.sql(f"SELECT i FROM raw_t WHERE {filter_sql(f)}").collect()}
    assert kept == {0, 1, 2}  # retailers, missing and other fields are left in Spark


def test_unpushable_filters_keep_everything():
    assert filter_sql([]) == "true"
    assert filter_sql([{"col": "Region", "op": "ne", "val": "CAI"}]) == "true"
    assert filter_sql([{"col": "odd name", "op": "eq", "val": "x"}]) == "true"


def test_stamp_follows_model_and_mapping_not_filters():
    cfg = {"attributes": [{"name": "name"}], "dq": {"expectations": []}}
    a = stage_stamp(cfg, {"name": "CustomerName"})
    assert a == stage_stamp(json.loads(json.dumps(cfg)), {"name": "CustomerName"})
    assert a != stage_stamp(dict(cfg, attributes=[{"name": "name"}, {"name": "mobile"}]), {"name": "CustomerName"})
    assert a != stage_stamp(cfg, {"name": "AccountName"})
