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


def test_the_summary_counts_places_and_shared_mobiles_for_the_helicopter_view(spark):
    """openspec/changes/ontology-helicopter-view: counts per governorate and city, and golden records sharing a mobile."""
    from repoio_stream.summary import map_columns
    s = spark
    assert map_columns(["master_id", "state_id", "city", "mobile_1"]) == {"place1": "state_id", "place2": "city", "phone": "mobile_1"}
    assert map_columns(["master_id", "name"]) == {"place1": None, "place2": None, "phone": None}
    t = datetime(2026, 12, 20, 9)
    s.createDataFrame([
        ("G1", "Active", 95.0, t, ["c4c:1"], "CAI", "Nasr City", "01001112223"),
        ("G2", "Active", 70.0, t, ["c4c:2"], "CAI", "Nasr City", "01001112223 "),   # the same mobile, spaced
        ("G3", "Active", 85.0, t, ["c4c:3"], "CAI", "Maadi", "01009998887"),
        ("G4", "Active", 60.0, t, ["c4c:4"], "GIZ", None, ""),
        ("G5", "Deactivated", 50.0, t, ["c4c:5"], "GIZ", "Dokki", "01009998887"),   # retired: not counted, shares nothing
    ], "master_id string, status string, quality_score double, changed_at timestamp, source_keys array<string>, "
       "state_id string, city string, mobile_1 string").createOrReplaceTempView("gm")
    for db in ("raw", "quarantine", "matched"):
        s.sql(f"CREATE DATABASE IF NOT EXISTS {db}")
    rows = s.sql(summary_sql("customer", "gm", catalog="spark_catalog", **map_columns(["state_id", "city", "mobile_1"]))).collect()
    by = {}
    for r in rows:
        by.setdefault(r.kind, {})[r.k] = r
    assert {k: (r.n, r.v) for k, r in by["place1"].items()} == {"CAI": (3, pytest.approx(250 / 3)), "GIZ": (1, 60.0)}
    assert {k: r.n for k, r in by["place2"].items()} == {"CAI\u001fNasr City": 2, "CAI\u001fMaadi": 1, "GIZ\u001f": 1}
    assert {k: r.n for k, r in by["placeLow1"].items()} == {"CAI": 1, "GIZ": 1}
    assert {k: r.n for k, r in by["placeHigh1"].items()} == {"CAI": 1, "GIZ": 0}
    assert {k: r.n for k, r in by["placeNone1"].items()} == {"CAI": 0, "GIZ": 0}
    assert {k: r.n for k, r in by["placeShared1"].items()} == {"CAI": 2}
    assert {k: (r.n, r.v) for k, r in by["place0"].items()} == {"": (4, pytest.approx(310 / 4))}
    assert by["placeShared0"][""].n == 2 and by["placeLow0"][""].n == 2
    shared = {k: (r.n, r.v) for k, r in by["shared"].items()}
    assert {k: r.n for k, r in by["sharedAt"].items()} == {"G1\u001fCAI\u001fNasr City": shared["G1"][0], "G2\u001fCAI\u001fNasr City": shared["G2"][0]}
    assert set(shared) == {"G1", "G2"} and shared["G1"] == shared["G2"] and shared["G1"][1] == 2.0
