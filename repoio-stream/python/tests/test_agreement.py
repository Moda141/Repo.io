"""How far a golden record's source systems agree (openspec/changes/record-rating)."""
import os
import sys
from datetime import datetime
from types import SimpleNamespace

import pytest

from repoio_stream.agreement import backfill, source_agreement
from repoio_stream.survivorship import remeasured

COLS = ["name", "phone", "city", "tax_id", "email"]


def _s(system, **values):
    return {"source_system": system, "source_key": f"{system}:1", **values}


def test_one_system_has_nothing_to_agree_with():
    assert source_agreement([_s("sap", name="a"), _s("sap", name="a"), _s("steward", name="a")], COLS) is None


def test_only_what_two_systems_fill_is_compared_without_case_and_spaces():
    sap = _s("sap", name="Dar  Al Shorouk", phone="+2010", city="Giza", tax_id="1", email=float("nan"))
    c4c = _s("c4c", name="dar al shorouk", phone="+2010", city="Cairo", tax_id=None, email="a@b.eg")
    assert source_agreement([sap, c4c], COLS) == 0.667  # name and phone of name, phone, city


def test_a_system_with_two_records_agrees_when_they_share_a_value_and_three_must_all_agree():
    a, b, c = _s("sap", phone="1"), _s("sap", phone="2"), _s("c4c", phone="2")
    assert source_agreement([a, b, c], COLS) == 1.0
    assert source_agreement([a, b, c, _s("excel", phone="3")], COLS) == 0.0
    assert source_agreement([_s("sap", name="x"), _s("c4c", phone="1")], COLS) == 0.0  # nothing in common to compare


def test_new_measures_alone_keep_the_version_and_the_date():
    prev = {"master_id": "C1", "version": 4, "changed_at": "2026-12-01", "quality_score": 80.0, "source_agreement": float("nan")}
    assert remeasured(prev, {**prev, "version": 5, "source_agreement": None}) is None
    assert remeasured(prev, {**prev, "version": 5, "changed_at": "now", "source_agreement": 0.5}) == {**prev, "source_agreement": 0.5}


@pytest.fixture
def spark(tmp_path_factory):
    sql = pytest.importorskip("pyspark.sql")
    os.environ.setdefault("PYSPARK_PYTHON", sys.executable)  # the files after this one share the session
    return (sql.SparkSession.builder.master("local[2]").config("spark.sql.shuffle.partitions", "2")
            .config("spark.sql.warehouse.dir", str(tmp_path_factory.mktemp("wh"))).getOrCreate())


def test_records_from_before_the_measure_get_it_once(spark):
    s, asked, t = spark, [], datetime(2026, 12, 10)
    tables = {
        "golden_t": s.createDataFrame([("C1", "Active", ["sap:1", "c4c:1"], None), ("C2", "Active", ["sap:2", "steward:CR-1"], None),
                                       ("C3", "Deactivated", ["sap:3", "c4c:3"], None), ("C4", "Active", ["sap:4", "c4c:4"], 1.0)],
                                      "master_id string, status string, source_keys array<string>, source_agreement double"),
        "xref_t": s.createDataFrame([("sap:1", "C1", t), ("c4c:1", "C1", t)], "source_key string, master_id string, linked_at timestamp"),
        "staged_t": s.createDataFrame([("sap:1", "sap", "x", "1"), ("c4c:1", "c4c", "x", "2")],
                                      "source_key string, source_system string, name string, phone string")}
    for name, df in tables.items():
        df.createOrReplaceTempView(name)

    class Lake:  # the MERGE needs Iceberg: what it would write is read instead
        createDataFrame = staticmethod(s.createDataFrame)

        def sql(self, q):
            for full, view in (("lake.golden.customer_xref", "xref_t"), ("lake.golden.customer", "golden_t"), ("lake.staged.customer", "staged_t")):
                q = q.replace(full, view)
            if q.startswith("MERGE"):
                asked.append([tuple(r) for r in s.table("agreement_in_customer").collect()])
                return None
            return s.sql(q)
    assert backfill(Lake(), SimpleNamespace(name="customer", scalar_cols=["name", "phone"])) == 1
    assert asked == [[("C1", 0.5)]]
