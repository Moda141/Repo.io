"""Chains of possible duplicates (openspec/changes/match-chains)."""
import json
import random

import duckdb
import pandas as pd
import pytest

from repoio_stream import chains
from repoio_stream import rematch as rm
from repoio_stream.chains import NEVER, split, to_decide, untangle
from repoio_stream.match import cluster
from repoio_stream.rules import score_domain

MATCH = {"roles": {"name": {"role": "similar", "compare": "similar"}, "mobile": {"role": "identifier"}, "mobile2": {"role": "identifier"},
                   "state": {"role": "agree"}}}
TYPES = {"name": "name", "mobile": "phone", "mobile2": "phone", "state": "text"}
CFG = {"match": {"auto_merge_threshold": 0.65, "review_threshold": 0.6}}
PRIOR = 0.001
A, B, C = "n:a", "n:b", "n:c"


@pytest.fixture(scope="module")
def con():
    c = duckdb.connect()
    yield c
    c.close()


def _rec(uid, name=None, mobile=None, mobile2=None, state=None):
    return {"uid": uid, "name": name, "mobile": mobile, "mobile2": mobile2, "state": state}


def _match(con, records, golden=(), rejected=lambda a, b: False):
    new, gold = pd.DataFrame(records), pd.DataFrame(list(golden), columns=list(records[0]))
    pairs = score_domain(new, gold, MATCH, TYPES, PRIOR, CFG["match"]["review_threshold"], con)
    assignment, decisions = cluster(list(new["uid"]), pairs, {}, CFG)
    return assignment, untangle(assignment, decisions, pd.concat([new, gold], ignore_index=True), MATCH, TYPES, PRIOR, con, rejected)


def test_two_people_joined_through_a_shared_phone_go_to_the_stewards(con):
    # two teachers and a record with no name that holds both their phones
    before, (after, decisions, found) = _match(con, [
        _rec(A, "سعاد كامل", "+201000000001"), _rec(B, None, "+201000000001", "+201000000002"),
        _rec(C, "محمد علي سالم", "+201000000002"), _rec("n:z", "هدى كامل", "+201099999999")])
    assert len({before[u] for u in (A, B, C)}) == 1, before  # simple joining makes them one
    assert len({after[u] for u in (A, B, C)}) == 3 and after["n:z"] == before["n:z"]
    d = json.loads(found[0].detail())
    assert d["nodes"] == [A, B, C] and len(set(d["labels"])) == 2 and d["exact"]
    assert {(a, b) for a, b, _p, _w, dec in decisions if dec == "review"} == set(found[0].pairs)


def test_a_group_with_nothing_against_is_joined_and_an_empty_value_is_not_against(con):
    before, (after, _d, found) = _match(con, [
        _rec(A, None, "+201000000001"), _rec(B, "محمد علي حسن", "+201000000001"), _rec(C, "محمد علي حسن")])
    assert found == [] and after == before and len(set(after.values())) == 1


def test_a_must_agree_difference_and_a_rejection_always_split(con):
    same = dict(name="محمد علي حسن", mobile="+201000000001")
    _b, (after, _d, found) = _match(con, [_rec(A, **same, state="Cairo"), _rec(B, **same), _rec(C, **same, state="Giza")])
    assert len(found) == 1 and len(set(after.values())) == 3
    assert [e["w"] for e in json.loads(found[0].detail())["edges"] if (e["a"], e["b"]) == (0, 2)] == [None]
    recs = [_rec(A, **same), _rec(B, **same), _rec(C, **same)]
    assert _match(con, recs)[1][2] == []
    assert len(_match(con, recs, rejected=lambda a, b: {a, b} == {A, C})[1][2]) == 1


def test_a_golden_record_counts_as_one_of_the_group_and_nothing_joins_it_alone(con):
    same = dict(name="محمد علي حسن", mobile="+201000000001")
    before, (after, _d, found) = _match(con, [_rec(A, **same, state="Cairo"), _rec(C, **same, state="Giza")], [_rec("g:GR-C-000001", **same)])
    assert set(before.values()) == {"g:GR-C-000001"}
    assert len(found) == 1 and not any(t.startswith("g:") for t in after.values()) and len(set(after.values())) == 2


def test_the_split_keeps_the_most_evidence_and_is_the_same_every_time():
    w = {(0, 1): 9.0, (1, 2): 5.0, (0, 2): -8.0}
    assert split(3, w) == ([0, 0, 1], True)
    assert split(3, {**w, (0, 2): -3.0}) == ([0, 0, 0], True)  # still best together
    assert split(3, {**w, (0, 2): NEVER, (1, 2): 50.0}) == ([0, 1, 1], True)
    assert split(3, {(0, 1): 4.0}) == ([0, 0, 1], True)  # nothing holds the third
    rnd = random.Random(4)
    score = lambda lab, w: sum(v for (i, j), v in w.items() if lab[i] == lab[j])  # noqa: E731
    for n in (4, 6, 9):
        w = {(i, j): round(rnd.uniform(-6, 6), 2) for i in range(n) for j in range(i + 1, n)}
        best, exact = split(n, w)
        assert exact and split(n, w) == (best, True)
        assert score(chains._heuristic(n, w), w) <= score(best, w) + 1e-6


def test_forty_records_are_solved_and_more_are_split_without_proof():
    def people(n):
        return {(i, j): (6.0 if i % 4 == j % 4 else -4.0) for i in range(n) for j in range(i + 1, n)}
    assert split(40, people(40)) == ([i % 4 for i in range(40)], True)
    assert split(120, people(120)) == ([i % 4 for i in range(120)], False)


def test_stewards_get_a_tree_per_record_and_the_strongest_pair_between_two():
    linked = {(0, 1): 9.0, (0, 2): 8.0, (1, 2): 7.0, (2, 3): 5.0, (1, 3): 6.0}
    assert to_decide([0, 0, 0, 1], linked, 4) == {(0, 1), (0, 2), (1, 3)}
    assert to_decide(None, linked, 4) == {(0, 1), (0, 2), (1, 3)}


def test_a_preview_keeps_rejections_between_clusters():
    seen = pd.DataFrame({"uid": ["n:a", "g:b", "g:c"], "node": ["n:a", "g:r1", "g:r1"]})
    apart = rm.kept_apart(rm.rejected_set([("n:a", "g:GR-C-000007")]), {"c": "GR-C-000007"}, seen)
    assert apart("n:a", "g:r1") and not rm.kept_apart(set(), {}, seen)("n:a", "g:r1")
