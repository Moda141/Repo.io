"""openspec/changes/match-training: weights learned from the data replace the starting ones, and are measured on the
stewards' decisions."""
import random

import pandas as pd
import pytest

from repoio_stream import rules as R

TYPES = {"name": "name", "mobile1": "phone", "state": "code", "stage": "text"}
MATCH = {"roles": {"name": {"role": "similar"}, "mobile1": {"role": "identifier"}, "state": {"role": "agree"},
                   "stage": {"role": "evidence", "compare": "overlap", "separator": "-"}}}
FIRST = ["محمد", "احمد", "محمود", "علي", "حسن", "ابراهيم", "مصطفى", "خالد", "عمر", "يوسف", "طارق", "هاني"]
LAST = ["السيد", "عبدالله", "حسين", "سالم", "فتحي", "شوقي", "رمضان", "عثمان", "النجار", "الشافعي", "منصور", "عادل"]


def people(n=2500, dup=0.3, seed=7):
    rnd = random.Random(seed)
    rows, truth = [], []
    for i in range(n):
        name = f"{rnd.choice(FIRST)} {rnd.choice(FIRST)} {rnd.choice(LAST)}"
        r = {"uid": f"n:{i}", "name": name, "mobile1": f"+2010{rnd.randrange(10**8):08d}", "state": f"{rnd.randrange(27):02d}",
             "stage": rnd.choice(["ابتدائي", "اعدادي", "ثانوي", "ابتدائي - اعدادي"])}
        rows.append(r)
        if rnd.random() < dup:  # the same person again: a word of the name dropped or the phone kept
            d = dict(r, uid=f"n:{i}d", name=" ".join(name.split()[:2]) if rnd.random() < 0.5 else name)
            if rnd.random() < 0.3:
                d["mobile1"] = None
            rows.append(d)
            truth.append((r, d))
    return pd.DataFrame(rows), truth


@pytest.fixture()
def con():
    import duckdb
    c = duckdb.connect()
    yield c
    c.close()


def test_learned_weights_replace_the_starting_ones():
    w = {"comparisons": {"mobile1": [{"m": 0.97, "u": 0.0001}, {"m": 0.03, "u": 0.9999}]}}
    assert R.learned("mobile1", R.W_ID, w) == ([0.97, 0.03], [0.0001, 0.9999])
    assert R.learned("mobile1", R.W_ID, {"comparisons": {"mobile1": [{"m": 0.9, "u": 0.1}]}}) == R.W_ID  # other levels
    assert R.learned("state", R.W_AGREE, w) == R.W_AGREE


def test_training_learns_every_comparison_and_measures_on_decisions(con):
    from repoio_stream.training import evaluate, train
    df, truth = people()
    clusters = df["uid"].str.rstrip("d")  # a duplicate belongs to the golden record of the person it repeats
    weights, notes = train(df.drop(columns="uid"), MATCH, TYPES, 0.0005, con, max_pairs=2e5, clusters=clusters)
    cmp = weights["comparisons"]
    assert set(cmp) == {"blk_phones", "nm_name", "state", "ov_stage"}, (cmp.keys(), notes)
    assert all(lv["m"] is not None and lv["u"] is not None for c in cmp.values() for lv in c)
    # every comparison's m add up to 1: a level never learned does not keep its starting m beside learned ones
    for col, lvs in cmp.items():
        assert abs(sum(lv["m"] for lv in lvs) - 1) < 1e-6, (col, [lv["m"] for lv in lvs], notes)
        assert min(lv["weight"] for lv in lvs) > -15, (col, lvs)  # no level vetoes a match on its own
    assert cmp["blk_phones"][0]["weight"] > 5  # a shared mobile is strong evidence
    assert cmp["nm_name"][0]["weight"] > cmp["nm_name"][-1]["weight"]
    assert 0 < weights["prior"] < 1
    rnd = random.Random(1)
    rows = df.drop(columns="uid").to_dict("records")
    labelled = [(a, b, True) for a, b in truth[:40]] + [(rnd.choice(rows), rnd.choice(rows), False) for _ in range(40)]
    q = evaluate(labelled, MATCH, TYPES, weights, 0.0005, con, 0.95, 0.8)
    assert q["pairs"] == 80 and q["confirmed"] == 40
    assert q["review"]["recall"] >= 0.6 and q["review"]["precision"] >= 0.8, q
    assert [sum(x[i] for x in q["scored"]) for i in (1, 2)] == [40, 40], q["scored"]


def test_decided_pairs_are_counted_per_likelihood():
    from repoio_stream.training import evaluate, scored
    assert evaluate([], MATCH, TYPES, {}, 0.0005, None, 0.95, 0.8)["scored"] == []  # none decided is said, not "not trained"
    assert scored([(0.955, True), (0.9599, False), (0.96, True), (1.0, True), (0.0, False)]) == \
        [[0, 0, 1], [95, 1, 1], [96, 1, 0], [100, 1, 0]]


def test_prior_comes_from_the_current_golden_records():
    from repoio_stream.training import MIN_PRIOR_PAIRS, cluster_prior
    # 100 records, 30 golden records of two: 30 pairs inside out of 4950
    clusters = [f"g{i // 2}" if i < 60 else f"s{i}" for i in range(100)]
    prior, within = cluster_prior(clusters)
    assert within == 30 and abs(prior - 30 / 4950) < 1e-12
    assert cluster_prior(clusters, scale=0.5)[0] == prior * 0.5  # a 50% sample: the domain has half the chance
    few = [f"g{i // 2}" if i < 2 * (MIN_PRIOR_PAIRS - 1) else f"s{i}" for i in range(100)]
    assert cluster_prior(few)[0] is None  # too few merges to learn from: the configured prior stays


def test_trained_weights_merge_the_obvious_duplicate_and_a_tiny_prior_does_not(con):
    from repoio_stream.training import train, typical_match
    df, _ = people()
    weights, notes = train(df.drop(columns="uid"), MATCH, TYPES, 0.0005, con, max_pairs=2e5, clusters=df["uid"].str.rstrip("d"))
    assert typical_match(weights, MATCH, TYPES) > 0.95, notes
    # the trial VM's first training: a prior of 1e-10 from a deterministic rule that found almost no pairs
    tiny = dict(weights, prior=1.05e-10)
    tiny["comparisons"] = {k: v for k, v in weights["comparisons"].items() if k in ("nm_name", "blk_phones")}
    assert typical_match(tiny, {"roles": {"name": {"role": "similar"}, "mobile1": {"role": "identifier"}}}, TYPES) < 0.95


def test_without_golden_records_the_configured_prior_stays(con):
    from repoio_stream.training import train
    df, _ = people(n=600)
    weights, notes = train(df.drop(columns="uid"), MATCH, TYPES, 0.0005, con, max_pairs=5e4)
    assert weights["prior"] == 0.0005 and any("prior kept" in n for n in notes)
