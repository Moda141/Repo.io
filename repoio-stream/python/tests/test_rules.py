"""openspec/changes/match-rules-in-model: the owner's match roles drive blocking and scoring."""
import pandas as pd
import pytest

from repoio_stream import rules as R
from repoio_stream.match import duckdb_connection

TYPES = {"name": "name", "mobile1": "phone", "whatsapp": "phone", "national_id": "digits", "state": "text",
         "segment": "text", "stage": "text", "promotion": "text"}
MATCH = {
    "roles": {"name": {"role": "similar"}, "mobile1": {"role": "identifier"}, "whatsapp": {"role": "identifier"},
              "national_id": {"role": "identifier"}, "state": {"role": "agree"},
              "stage": {"role": "evidence", "compare": "overlap", "separator": "-"},
              "promotion": {"role": "evidence", "compare": "overlap", "separator": "/"}},
    "stopwords": {"name": ["محمد", "محمود", "احمد"]},
}


def rec(uid, **kw):
    return {"uid": uid, "name": None, "mobile1": None, "whatsapp": None, "national_id": None, "state": None,
            "segment": "teacher", "stage": None, "promotion": None, **kw}


def run(new, golden=(), match=MATCH, **kw):
    p = R.plan(match, TYPES)
    con = duckdb_connection()
    try:
        return R.score(pd.DataFrame(new), pd.DataFrame(list(golden)), p, 0.0001, 0.8, con, segment_col="segment", **kw)
    finally:
        con.close()


def pairs(df):
    return {tuple(sorted((a, b))): round(p, 3) for a, b, p in zip(df["uid_l"], df["uid_r"], df["match_probability"])}


def test_the_plan_follows_the_roles_and_the_phone_set_comes_from_the_type():
    p = R.plan(MATCH, TYPES)
    assert p.phones == ["mobile1", "whatsapp"] and p.identifiers == ["national_id"] and p.similar == ["name"]
    assert p.agree == [("state", "exact")] and ("stage", "overlap") in p.evidence
    with pytest.raises(ValueError):
        R.plan({"roles": {"state": {"role": "agree"}}}, TYPES)  # nothing to block on
    with pytest.raises(ValueError):
        R.plan({"roles": {"name": {"role": "similar", "compare": "soundex"}}}, TYPES)


def test_a_segment_uses_its_own_roles():
    m = {**MATCH, "segments": {"retailer": {"roles": {"name": {"role": "similar"}, "national_id": {"role": "identifier"}}}}}
    assert R.plan(m, TYPES, "retailer").evidence == [] and R.plan(m, TYPES, "teacher").evidence


def test_overlap_splits_on_the_owners_separator():
    assert R._values("مدارس / دروس", "/") == ["دروس", "مدارس"]
    assert R._values("ابتدائي - اعدادي", "-") == ["ابتدايي", "اعدادي"]
    assert R._values("ابتدائي - اعدادي", "/") == ["ابتدايي اعدادي"]  # another separator: one value
    p = R.plan(MATCH, TYPES)
    assert p.separators == {"stage": "-", "promotion": "/"}
    with pytest.raises(ValueError):
        R.plan({"roles": {"name": {"role": "similar"}, "promotion": {"role": "evidence", "compare": "group"}}}, TYPES)


def test_name_keys_leave_stopwords_out_and_all_stopword_names_block_with_must_agree():
    assert R.name_keys("مكتبة الشروق", {"مكتبه"}, ["01"]) == ["الشروق"]
    assert R.name_keys("محمد محمود", {"محمد", "محمود"}, ["القاهرة"]) == ["محمد|القاهرة"]
    assert R.name_keys("محمد محمود محمد", {"محمد", "محمود"}, ["القاهرة"]) == ["محمد|القاهرة"]
    assert R.name_keys("محمد محمود", {"محمد", "محمود"}, []) == ["محمد"]


def test_the_worked_example_is_a_review_pair():
    """The review's example: common names, same state, stages overlap (on "-"), promotion types overlap (on "/"), no
    phone."""
    a = rec("n:1", name="محمد محمود", state="القاهرة", stage="ابتدائي", promotion="مدارس")
    b = rec("g:GR-1", name="محمد محمود محمد", state="القاهرة", stage="ابتدائي - اعدادي", promotion="مدارس / دروس")
    got = pairs(run([a], [b]))
    assert ("g:GR-1", "n:1") in got and 0.8 <= got[("g:GR-1", "n:1")] < 0.95  # review, not auto-merge


def test_a_different_first_word_gets_no_name_similarity():
    """2026-12-17: "حسن" was merged into "مها حسن" (one contains the other). As the C4C script, the first name must
    match exactly before the rest of the name counts; the same first word still finds the longer name."""
    same = dict(state="القاهرة", stage="ابتدائي", promotion="مدارس")
    a = rec("n:1", name="حسن", **same)
    b = rec("g:GR-1", name="مها حسن", **same)
    c = rec("g:GR-2", name="حسن علي", **same)
    got = pairs(run([a], [b, c]))
    assert ("g:GR-1", "n:1") not in got, got  # different first words: not even for review
    assert ("g:GR-2", "n:1") in got, got  # same first word: the longer name still pairs


def test_a_shared_phone_across_attributes_pairs_and_scores_high():
    a = rec("n:1", name="محمد محمود", state="القاهرة", mobile1="+201001234567")
    b = rec("g:GR-1", name="محمد محمود علي", state="القاهرة", whatsapp="+201001234567")
    assert pairs(run([a], [b]))[("g:GR-1", "n:1")] >= 0.95


def test_must_agree_keeps_different_states_apart_and_empty_agrees():
    a = rec("n:1", name="مكتبة الشروق", state="القاهرة", mobile1="+201001234567")
    b = rec("g:GR-1", name="مكتبة الشروق", state="الجيزة", mobile1="+201001234567")
    c = rec("g:GR-2", name="مكتبة الشروق", state=None, mobile1="+201001234567")
    got = pairs(run([a], [b, c]))
    assert ("g:GR-1", "n:1") not in got and ("g:GR-2", "n:1") in got


def run_domain(new, golden=(), match=MATCH):
    con = duckdb_connection()
    try:
        return R.score_domain(pd.DataFrame(new), pd.DataFrame(list(golden)), match, TYPES, 0.0001, 0.8, con, segment_col="segment")
    finally:
        con.close()


def test_names_stay_in_their_segment_but_a_shared_mobile_is_found_across_segments():
    """A teacher's mobile is checked against every customer (it may belong to a retailer); a name never pairs two
    records of different segments."""
    a = rec("n:1", name="مكتبة الشروق", state="القاهرة", mobile1="+201001234567")
    b = rec("g:GR-1", name="مكتبة الشروق", state="القاهرة", whatsapp="+201001234567", segment="retailer")
    c = rec("g:GR-2", name="مكتبة الشروق", state="القاهرة", segment="retailer")
    assert not pairs(run([a], [b]))  # one segment's pass alone never crosses segments
    got = pairs(run_domain([a], [b, c]))
    assert ("g:GR-1", "n:1") in got and ("g:GR-2", "n:1") not in got


def test_a_segment_scores_with_its_own_roles_in_the_domain_pass():
    m = {**MATCH, "segments": {"retailer": {"roles": {"name": {"role": "similar"}, "national_id": {"role": "identifier"}}}}}
    a = rec("n:1", name="مكتبة النور", national_id="29001010101010", segment="retailer")
    b = rec("g:GR-1", name="مكتبة النور", national_id="29001010101010", segment="retailer")
    assert ("g:GR-1", "n:1") in pairs(run_domain([a], [b], m))


def test_shared_values_left_out_do_not_block_but_others_still_do():
    a = rec("n:1", name="مكتبة الشروق", state="القاهرة", national_id="29001010101010")
    b = rec("g:GR-1", name="مكتبة الشروق", state="القاهرة", national_id="29001010101010")
    got = pairs(run([a], [b], stops={R.WORDS: {"الشروق", "مكتبه"}}))
    assert ("g:GR-1", "n:1") in got  # the national ID still pairs them
    got = pairs(run([a], [b], stops={R.WORDS: {"الشروق", "مكتبه"}, "national_id": {"29001010101010"}}))
    assert not got  # nothing left to block on


def test_problems_match_the_services_checks():
    assert R.problems(None, TYPES) == [] and R.problems({}, TYPES) == []
    got = " ".join(R.problems({"segmentBy": "region", "roles": {
        "state": {"role": "agree", "compare": "overlap"}, "mobile1": {"role": "similar"}, "ghost": {"role": "identifier"}},
        "segments": {"retailer": {"roles": {"stage": {"role": "evidence"}}}}}, TYPES))
    assert "region, which is not an attribute" in got and "ghost is not an attribute" in got
    assert "needs the separator" in got or "needs a name or text attribute" in got
    assert "Segment retailer: a model or segment matches on at least one identifier or similar-text attribute" in got
    assert R.problems(MATCH, TYPES) == []


GATED = {**MATCH, "roles": {**MATCH["roles"], "name": {"role": "similar", "minSimilarity": 96},
                            "stage": {"role": "agree", "compare": "exact"}}}


def test_names_less_alike_than_the_minimum_are_never_compared_even_on_a_shared_phone():
    # §5, from the trial: two teachers, one mobile, different names; and one name inside the other (about 94 %)
    a = rec("n:1", name="سناء احمد محمد دويدار", state="الاسكندرية", mobile1="+201001234504")
    b = rec("g:GR-1", name="سناء محمود مهدي", state="الاسكندرية", mobile1="+201001234504")
    c = rec("g:GR-2", name="محمد محمود", state="الاسكندرية", mobile1="+201009999999")
    d = rec("n:2", name="محمد محمود محمد", state="الاسكندرية", mobile1="+201009999999")
    assert ("g:GR-1", "n:1") in pairs(run([a], [b])) and ("g:GR-1", "n:1") not in pairs(run([a], [b], match=GATED))
    assert ("g:GR-2", "n:2") not in pairs(run([d], [c], match=GATED))


def test_the_gate_reads_a_name_word_by_word():
    # over 96 % as a whole, but one word is another name (97.8 % and 97.0 % whole)
    phone = {"state": "الاسكندرية", "mobile1": "+201001234504", "stage": "إعدادى"}
    for x, y in (("منه محمود", "منه محمد"), ("غاده ممدوح", "غاده محمود")):
        a, b = rec("n:1", name=x, **phone), rec("g:GR-1", name=y, **phone)
        assert ("g:GR-1", "n:1") in pairs(run([a], [b])) and ("g:GR-1", "n:1") not in pairs(run([a], [b], match=GATED))
    # the same name written with and without a space is still compared, and so is one letter in a long word
    for x, y in (("مها عبد الرحمن", "مها عبدالرحمن"), ("مها عبدالرحيم", "مها عبدالرحيمم")):
        a, b = rec("n:1", name=x, **phone), rec("g:GR-1", name=y, **phone)
        assert ("g:GR-1", "n:1") in pairs(run([a], [b], match=GATED))


def test_the_gate_keeps_equal_names_and_an_exact_stage_must_agree():
    a = rec("n:1", name="عزيزه محمد", state="الاسكندرية", stage="إعدادى", mobile1="+201001234567")
    b = rec("g:GR-1", name="عزيزه محمد", state="الاسكندرية", stage="إعدادى", mobile1="+201001234567")
    c = rec("g:GR-2", name="عزيزه محمد", state="الاسكندرية", stage="ابتدائي", mobile1="+201001234567")
    got = pairs(run([a], [b, c], match=GATED))
    assert ("g:GR-1", "n:1") in got and ("g:GR-2", "n:1") not in got


def test_the_gate_holds_across_segments_too():
    a = rec("n:1", name="مكتبة الشروق", segment="retailer", mobile1="+201001234567")
    b = rec("g:GR-1", name="سناء محمود مهدي", segment="teacher", mobile1="+201001234567")
    assert ("g:GR-1", "n:1") not in pairs(run_domain([a], [b], match=GATED))


def test_a_minimum_similarity_is_for_similar_text_and_a_percentage():
    bad = {"roles": {"name": {"role": "similar", "minSimilarity": 120}, "mobile1": {"role": "identifier", "minSimilarity": 90}}}
    got = " ".join(R.problems(bad, TYPES))
    assert "percentage from 50 to 100" in got or "similar-text attributes only" in got
    assert R.problems(GATED, TYPES) == []
