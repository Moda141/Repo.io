"""The stewards' data quality tests (openspec/changes/data-quality-tests-m3): the gate, the preview and the measure agree."""
from datetime import datetime, timedelta, timezone
import os
import sys

import pandas as pd
import pytest

from repoio_stream import dq_run, dq_tests
from repoio_stream.dq import Gate
from repoio_stream.dq_preview import answer, evaluate


def test_(check, column="c", severity="flag", tid=1, source=None, **params):
    return {"id": tid, "level": "source" if source else "repository", "source": source, "column": column, "check": check, "version": 1,
            "params": params, "severity": severity, "threshold": 99.0}


test_.__test__ = False
TOMORROW = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%d")
CASES = [  # test, values, what is checked, which fail
    (test_("notNull"), ["a", "", None, "  "], 4, [1, 2, 3]),
    (test_("pattern", regex="01[0-9]{9}"), ["01001234567", "x01001234567", "010012345678", None, "٠١٠٠١٢٣٤٥٦٧"], 4, [1, 2, 4]),
    (test_("pattern", regex=r"\d{3}"), ["123", "١٢٣"], 2, [1]),
    (test_("length", min=2, max=3), ["ab", "abc", "a", "abcd", None], 4, [2, 3]),
    (test_("range", min=0, max=10), ["5", "10", "-1", "11", "many", None], 5, [2, 3, 4]),
    (test_("range", min=1), ["5", "0"], 2, [1]),
    (test_("notFuture"), ["2020-01-01", TOMORROW, "/Date(1577836800000)/", "31/12/2019", "soon", None], 5, [1, 4]),
    (dict(test_("inList", list="GOV"), values=["01", "02"]), ["01", "03", None], 2, [1]),
    (test_("unique"), ["a", "b", "a", None, None], 3, [0, 2]),
]


@pytest.mark.parametrize("test,values,checked,failed", CASES, ids=[c[0]["check"] + str(i) for i, c in enumerate(CASES)])
def test_a_check_on_a_sample(test, values, checked, failed):
    assert evaluate(test, [{"c": v} for v in values]) == {"checked": checked, "failed": failed}


def test_required_when_reads_only_the_records_it_names():
    t = test_("requiredWhen", whenCol="kind", whenVal="02")
    rows = [{"c": None, "kind": "02"}, {"c": "x", "kind": "02"}, {"c": None, "kind": "01"}, {"c": None, "kind": None}]
    assert evaluate(t, rows) == {"checked": 2, "failed": [0]}


def test_the_gate_holds_flags_and_only_records():
    tests = [test_("pattern", "c", "quarantine", 1, regex="[0-9]+"), test_("length", "c", "flag", 2, max=3), test_("notNull", "c", "warn", 3),
             test_("notNull", "c", "quarantine", 4, source="c4c"), test_("unique", "c", "flag", 5), test_("notNull", "gone", "quarantine", 6),
             test_("inList", "c", "quarantine", 7, list="EMPTY"), test_("pattern", "c", "quarantine", 8, regex="[")]
    on = dq_tests.gate_tests(tests, ["c", "name"])
    assert [(t["id"], t["gate"]) for t in on] == [(1, "hold"), (2, "flag")]
    cfg = {"dq": {"expectations": [{"id": "name_present", "column": "name", "kind": "not_null", "severity": "hold"}]}}
    out = Gate(cfg, on).run(pd.DataFrame({"name": ["a", "b", "c", None], "c": ["12", "x", "12345", None]}))
    assert list(out["dq_failures"]) == [[], ["test_1"], ["test_2"], ["name_present"]]
    assert list(out["dq_hold"]) == [False, True, False, True]
    assert list(out.columns) == ["name", "c", "dq_failures", "dq_hold", "quality_score"]
    assert [t["gate"] for t in dq_tests.gate_tests(tests, ["c"], hold_findings=True)] == ["hold", "hold"]


def test_the_preview_refuses_what_a_sample_cannot_say():
    assert answer({"test": test_("rowCount", "", min=1), "rows": []})[0] == 400
    assert answer({"test": test_("pattern", regex="("), "rows": []})[0] == 400


@pytest.fixture(scope="module")
def spark():
    from pyspark.sql import SparkSession
    os.environ.setdefault("PYSPARK_PYTHON", sys.executable)
    s = SparkSession.builder.master("local[2]").config("spark.ui.enabled", "false").config("spark.sql.shuffle.partitions", "2").getOrCreate()
    s.sparkContext.setLogLevel("ERROR")
    return s


def test_the_measure_of_a_whole_table_agrees_with_the_sample(spark):
    import json
    for from_json in (False, True):
        for test, values, checked, failed in CASES:
            at = datetime(2026, 1, 1)
            rows = [(f"k{i}", at, json.dumps({"c": v}) if from_json else v) for i, v in enumerate(values)]
            df = spark.createDataFrame(rows, "source_key string, received_at timestamp, " + ("record string" if from_json else "c string"))
            [(_, r)] = dq_run.validate(df, [test], None if from_json else set(df.columns), from_json)
            assert (r["error"], r["checked"], r["failed"]) == (None, checked, len(failed)), test
            assert sorted(r["keys"]) == [f"k{i}" for i in failed], test


def test_checks_on_the_table(spark):
    now = datetime.now()
    df = spark.createDataFrame([("a", now - timedelta(hours=30), "x"), ("b", now - timedelta(hours=5), None)], "source_key string, received_at timestamp, c string")
    tests = [test_("rowCount", "", "warn", 1, min=1, max=2), test_("rowCount", "", "warn", 2, min=3), test_("fresh", "", "warn", 3, hours=6),
             test_("fresh", "", "warn", 4, hours=1), test_("notNull", "gone", "warn", 5), test_("notNull", "c", "warn", 6)]
    got = {t["id"]: r for t, r in dq_run.validate(df, tests, set(df.columns), False)}
    assert {k: r["pass"] for k, r in got.items()} == {1: 100.0, 2: 0.0, 3: 100.0, 4: 0.0, 5: None, 6: 50.0}
    assert "gone" in got[5]["error"]
