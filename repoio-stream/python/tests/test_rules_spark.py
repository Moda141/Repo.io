"""openspec/changes/match-rules-in-model: the golden side's block keys, computed in Spark, are the batch side's keys
(rules.keys) — otherwise a golden record that shares a key with the batch is never read and the pair is never scored."""
import pandas as pd
import pytest

from repoio_stream import rules as R
from repoio_stream.standardise import normalise_name

TYPES = {"name": "name", "mobile1": "phone", "whatsapp": "phone", "national_id": "digits", "state": "text",
         "segment": "text", "stage": "text"}
MATCH = {
    "segmentBy": "segment",
    "roles": {"name": {"role": "similar"}, "mobile1": {"role": "identifier"}, "whatsapp": {"role": "identifier"},
              "national_id": {"role": "identifier"}, "state": {"role": "agree"},
              "stage": {"role": "evidence", "compare": "overlap", "separator": "-"}},
    "segments": {"retailer": {"roles": {"name": {"role": "similar"}, "national_id": {"role": "identifier"}}}},
    "stopwords": {"name": ["محمد", "محمود", "مكتبة"]},
}
GOLDEN = [
    {"master_id": "G1", "name": "محمد محمود", "mobile1": "+201001112222", "whatsapp": None, "national_id": None,
     "state": "01", "segment": "teacher", "stage": "ابتدائي - اعدادي"},
    {"master_id": "G2", "name": "أحمد  علي محمد", "mobile1": None, "whatsapp": "+201003334444", "national_id": "2900",
     "state": " ", "segment": "teacher", "stage": None},
    {"master_id": "G3", "name": "مكتبة الشروق", "mobile1": "+201005556666", "whatsapp": None, "national_id": "1234",
     "state": "02", "segment": "retailer", "stage": None},
    {"master_id": "G4", "name": "محمد", "mobile1": None, "whatsapp": None, "national_id": None,
     "state": None, "segment": None, "stage": None},
    {"master_id": "G5", "name": None, "mobile1": " ", "whatsapp": None, "national_id": "77",
     "state": "03", "segment": "", "stage": None},
]


@pytest.fixture(scope="module")
def spark():
    pyspark = pytest.importorskip("pyspark.sql")
    s = pyspark.SparkSession.builder.master("local[1]").appName("rules-spark-test").getOrCreate()
    yield s
    s.stop()


def python_keys(rows, plans):
    """What rules.keys gives each golden record, by the plan of its segment (and the pass across segments)."""
    df = pd.DataFrame(rows)
    segs = R.segment_of(df, "segment")
    out = set()
    for value, p in plans.items():
        part = df if value is None else df[segs == value]
        if part.empty:
            continue
        k = R.keys(part, p, "segment")
        for r in k.to_dict("records"):
            for a in p.identifiers:
                if r[a] is not None:
                    out.add((r["master_id"], a, r[a]))
            for col in (R.PHONES, R.WORDS):
                if col in R.block_columns(p):
                    out |= {(r["master_id"], col, v) for v in (r[col] or [])}
    return out


def test_golden_keys_in_spark_are_the_batch_keys(spark):
    from repoio_stream.rules_spark import golden_keys
    rows = [dict(r, name_norm=normalise_name(r["name"])) for r in GOLDEN]
    schema = ", ".join(f"{c} STRING" for c in rows[0])
    df = spark.createDataFrame([tuple(r.values()) for r in rows], schema)
    plans = R.plans(MATCH, TYPES, R.segment_of(pd.DataFrame(GOLDEN), "segment"))
    got = {(r.master_id, r.col, r.value) for r in golden_keys(df, plans, "segment", "name").collect()}
    assert got == python_keys(GOLDEN, plans)
    # an all-common name blocks on its first word with the must-agree values, and a blank one on the first word
    assert ("G1", R.WORDS, "محمد|01") in got and ("G4", R.WORDS, "محمد") in got
    assert ("G2", R.WORDS, "احمد") in got and ("G2", R.WORDS, "علي") in got
    # identifiers are read across segments; the retailer segment's own roles have no phone set
    assert ("G3", "national_id", "1234") in got and ("G3", R.PHONES, "+201005556666") in got
    assert not any(m == "G5" and c == R.PHONES for m, c, _ in got)


def test_batch_keys_count_each_record_once_per_key():
    new = pd.DataFrame([
        {"name": "علي حسن", "mobile1": "+201001112222", "national_id": None, "state": "01", "segment": "teacher"},
        {"name": "علي محمد", "mobile1": "+201001112222", "national_id": None, "state": "01", "segment": "teacher"},
        {"name": "مكتبة النور", "mobile1": None, "national_id": "1234", "state": None, "segment": "retailer"},
    ])
    k = R.batch_keys(new, MATCH, TYPES)
    assert k[(R.WORDS, "علي")] == 2 and k[(R.WORDS, "النور")] == 1
    assert k[(R.PHONES, "+201001112222")] == 2  # per segment and across: the larger count, not the sum
    assert k[("national_id", "1234")] == 1


def test_rule_columns_cover_every_segment_and_the_segment_attribute():
    cols = R.rule_columns(MATCH, TYPES)
    assert {"name", "mobile1", "whatsapp", "national_id", "state", "stage", "segment"} <= set(cols)


def test_record_keys_are_the_keys_batch_keys_counts():
    new = pd.DataFrame([
        {"source_key": "a", "name": "علي حسن", "mobile1": "+201001112222", "national_id": None, "state": "01", "segment": "teacher"},
        {"source_key": "b", "name": "علي محمد", "mobile1": "+201001112222", "national_id": None, "state": "01", "segment": "teacher"},
        {"source_key": "c", "name": "مكتبة النور", "mobile1": None, "national_id": "1234", "state": None, "segment": "retailer"},
    ])
    per = R.record_keys(new, MATCH, TYPES)
    counted = R.batch_keys(new, MATCH, TYPES)
    holders = {}
    for sk, ks in per.items():
        for k in ks:
            holders.setdefault(k, set()).add(sk)
    assert {k: len(v) for k, v in holders.items()} == counted
    assert (R.WORDS, "علي") in per["a"] and ("national_id", "1234") in per["c"]
