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
    weights, notes = train(df.drop(columns="uid"), MATCH, TYPES, 0.0005, con, max_pairs=2e5)
    cmp = weights["comparisons"]
    assert set(cmp) == {"blk_phones", "nm_name", "state", "ov_stage"}, (cmp.keys(), notes)
    assert all(lv["m"] is not None and lv["u"] is not None for c in cmp.values() for lv in c)
    assert cmp["blk_phones"][0]["weight"] > 5  # a shared mobile is strong evidence
    assert cmp["nm_name"][0]["weight"] > cmp["nm_name"][-1]["weight"]
    assert 0 < weights["prior"] < 1
    rnd = random.Random(1)
    rows = df.drop(columns="uid").to_dict("records")
    labelled = [(a, b, True) for a, b in truth[:40]] + [(rnd.choice(rows), rnd.choice(rows), False) for _ in range(40)]
    q = evaluate(labelled, MATCH, TYPES, weights, 0.0005, con, 0.95, 0.8)
    assert q["pairs"] == 80 and q["confirmed"] == 40
    assert q["review"]["recall"] >= 0.6 and q["review"]["precision"] >= 0.8, q
