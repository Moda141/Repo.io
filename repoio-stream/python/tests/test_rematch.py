"""openspec/changes/rematch-with-model: what a re-match keeps, moves and retires, and steward decisions as constraints."""
import pandas as pd

from repoio_stream import rematch as R


def test_each_cluster_keeps_its_majority_master_and_a_split_gets_a_new_one():
    live = {"a": "M1", "b": "M1", "c": "M1", "d": "M2", "e": "M3"}
    # the rules split M1 (a, b | c), join M2 into the larger part and leave M3 alone
    shadow = {"a": "k1", "b": "k1", "d": "k1", "c": "k2", "e": "k3"}
    target, s = R.plan(shadow, live)
    assert target == {"a": "M1", "b": "M1", "d": "M1", "c": "new:k2", "e": "M3"}
    t = s["total"]
    assert (t["before"], t["after"], t["move"], t["join"], t["leave"], t["retire"], t["new"]) == (3, 3, 2, 1, 1, 1, 1)
    assert s["samples"]["retire"] == ["M2"]
    assert {"sourceKey": "c", "from": "M1", "to": None} in s["samples"]["move"]


def test_a_tie_keeps_the_oldest_master_and_one_master_is_kept_once():
    live = {"a": "M9", "b": "M2", "c": "M2", "d": "M2"}
    shadow = {"a": "k1", "b": "k1", "c": "k2", "d": "k2"}
    target, _ = R.plan(shadow, live, order={"M9": "2020", "M2": "2024"})
    # k2 (two M2 records) and k1 (one M9, one M2) are the same size: k1 is claimed first by id, its tie goes to the
    # older M9; k2 then keeps M2
    assert target == {"a": "M9", "b": "M9", "c": "M2", "d": "M2"}


def test_records_not_linked_yet_join_or_start_a_cluster():
    target, s = R.plan({"x": "k1", "y": "k1", "z": "k2"}, {"y": "M1"})
    assert target == {"x": "M1", "y": "M1", "z": "new:k2"}
    assert s["total"]["move"] == 2 and s["total"]["retire"] == 0


def test_segments_are_counted_apart():
    _, s = R.plan({"a": "k1", "b": "k2"}, {"a": "M1", "b": "M1"}, segment={"a": "02", "b": "05"})
    assert [x["segment"] for x in s["segments"]] == ["02", "05"]
    _, s = R.plan({"a": "k1"}, {"a": "M1"})
    assert s["segments"] == []


def test_a_steward_rejected_pair_is_never_scored_again():
    live = {"a": "M1", "b": "M2", "c": "M3"}
    rejected = R.rejected_set([("n:a", "g:M2")])
    pairs = pd.DataFrame([{"uid_l": "n:a", "uid_r": "g:b", "match_probability": 0.99, "match_weight": 9.0},
                          {"uid_l": "n:a", "uid_r": "g:c", "match_probability": 0.97, "match_weight": 8.0}])
    kept = R.drop_rejected(pairs, rejected, live)
    assert list(kept["uid_r"]) == ["g:c"]


def test_candidates_become_their_clusters_once():
    pairs = pd.DataFrame([{"uid_l": "n:x", "uid_r": "g:a", "match_probability": 0.90, "match_weight": 5.0},
                          {"uid_l": "g:b", "uid_r": "n:x", "match_probability": 0.97, "match_weight": 7.0},
                          {"uid_l": "g:a", "uid_r": "g:b", "match_probability": 0.99, "match_weight": 9.0}])
    p = R.to_clusters(pairs, {"a": "k1", "b": "k1"})
    assert len(p) == 1 and float(p.iloc[0]["match_probability"]) == 0.97
