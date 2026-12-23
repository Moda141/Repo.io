from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from repoio_stream.domain import DOMAINS, Domain
from repoio_stream.standardise import normalise_name, phone_e164
from repoio_stream.survivorship import changes, survive

CONFIG = Path(__file__).parents[2] / "config"
C = Domain.load("customer", CONFIG)


def row(d, uid, **kw):
    s = d.standardise(kw)
    s["uid"] = uid
    return s


def test_every_domain_config_loads_and_names_its_columns():
    for name in DOMAINS:
        d = Domain.load(name, CONFIG)
        assert d.prefix.startswith("GR-") and d.cfg["name_field"] in d.scalar_cols
        cols = set(d.scalar_cols) | set(d.union_cols) | set(d.derived_cols)
        for e in d.cfg["dq"]["expectations"]:
            assert e["column"] in cols, (name, e)
        for c in d.cfg["match"]["comparisons"]:
            assert c["column"] in cols, (name, c)
        assert "status" not in d.scalar_cols  # reserved for the golden record status


def test_standardise_arabic_and_phones():
    assert normalise_name("مَكْتَبَةُ  الشُّرُوق") == normalise_name("مكتبه الشروق")
    assert phone_e164("0100 123 4567") == "+201001234567"
    assert phone_e164("٠١٠٠١٢٣٤٥٦٧") == "+201001234567"
    assert phone_e164("0223334444") == "+20223334444"
    s = C.standardise({"name": "مكتبة الشروق", "mobile1": "01001234567", "address": {"stateId": "01"},
                       "salesAreas": [{"salesOrg": "1000", "distChannel": "10", "division": "01"}] * 2})
    assert s["phone_key"] == "+201001234567" and s["sales_areas_count"] == 1 and s["has_contact"]
    assert s["name_block"].endswith("|01") and s["state_id"] == "01"


def test_gate_holds_and_flags():
    from repoio_stream.dq import Gate
    rows = [C.standardise({"name": "مكتبة", "accountType": "02", "mobile1": "01001234567",
                           "salesAreas": [{"salesOrg": "1", "distChannel": "1", "division": "1"}]}),
            C.standardise({"name": "", "mobile1": "12"}),
            C.standardise({"name": "بدون نوع", "email": "a@b.co"})]
    df = Gate(C.cfg).run(pd.DataFrame(rows))
    assert df.loc[0, "dq_failures"] == [] and df.loc[0, "quality_score"] == 100.0
    assert df.loc[1, "dq_hold"] and "name_present" in df.loc[1, "dq_failures"]
    assert not df.loc[2, "dq_hold"] and "account_type_present" in df.loc[2, "dq_failures"]


def test_match_merges_a_known_duplicate_and_keeps_distinct_apart():
    from repoio_stream.match import cluster, score
    golden = pd.DataFrame([row(C, "g:GR-C-000001", name="مكتبة الشروق", mobile1="01001234567", address={"stateId": "01"})])
    new = pd.DataFrame([row(C, "n:c4c:1", name="مكتبه الشروق", mobile1="0100 123 4567", address={"stateId": "01"}),
                        row(C, "n:c4c:2", name="مكتبة النور", mobile1="01111111111", address={"stateId": "02"})])
    assignment, _ = cluster(list(new["uid"]), score(new, golden, C.cfg), {}, C.cfg)
    assert assignment["n:c4c:1"] == "g:GR-C-000001" and assignment["n:c4c:2"].startswith("c:")


def test_first_batch_without_golden_records_dedupes_itself():
    from repoio_stream.match import cluster, score
    new = pd.DataFrame([row(C, "n:c4c:1", name="مكتبة الشروق", mobile1="01001234567", address={"stateId": "01"}),
                        row(C, "n:c4c:2", name="مكتبه الشروق", mobile1="0100 123 4567", address={"stateId": "01"}),
                        row(C, "n:c4c:3", name="مكتبة النور", mobile1="01111111111", address={"stateId": "02"})])
    assignment, _ = cluster(list(new["uid"]), score(new, pd.DataFrame(), C.cfg), {}, C.cfg)
    assert assignment["n:c4c:1"] == assignment["n:c4c:2"] != assignment["n:c4c:3"]


@pytest.mark.parametrize("name,a,b,c", [
    ("vendor", {"name": "دار الطباعة الحديثة", "taxNumber": "123456789"}, {"name": "دار الطباعه الحديثه", "taxNumber": "123 456 789"},
     {"name": "مطبعة النصر", "taxNumber": "987654321"}),
    ("product", {"title": "الرياضيات للصف الأول", "isbn": "9789771234567"}, {"title": "الرياضيات للصف الاول", "isbn": "978-977-123-456-7"},
     {"title": "العلوم للصف الأول", "isbn": "9789779999999"}),
    ("employee", {"employeeId": "E-1001", "name": "سارة عادل", "email": "sara@nahdetmisr.com"},
     {"employeeId": "E-1001", "name": "ساره عادل", "email": "SARA@nahdetmisr.com"}, {"employeeId": "E-2002", "name": "كريم حسن"}),
])
def test_every_domain_matches_its_duplicates(name, a, b, c):
    from repoio_stream.match import cluster, score
    d = Domain.load(name, CONFIG)
    new = pd.DataFrame([row(d, "n:excel:a", **a), row(d, "n:excel:b", **b), row(d, "n:excel:c", **c)])
    assignment, _ = cluster(list(new["uid"]), score(new, pd.DataFrame(), d.cfg), {}, d.cfg)
    assert assignment["n:excel:a"] == assignment["n:excel:b"] != assignment["n:excel:c"]


def test_survivorship_priority_change_log_and_spark_shapes():
    a = {"source_system": "upload", "source_key": "upload:1", "received_at": "2026-11-29T10:00:00",
         **C.standardise({"name": "اسم قديم", "email": "old@x.co"}), "quality_score": 80.0}
    b = {"source_system": "c4c", "source_key": "c4c:1", "received_at": "2026-11-28T10:00:00",
         **C.standardise({"name": "اسم سي فور سي", "salesAreas": [{"salesOrg": "1", "distChannel": "1", "division": "1"}]}),
         "quality_score": float("nan")}
    b["final_stages"] = np.array(["P1"])
    g, prov = survive([a, b], C.cfg, C)
    assert g["name"] == "اسم سي فور سي" and prov["name"] == "c4c:1" and g["email"] == "old@x.co"
    assert g["sales_areas"] and g["final_stages"] == ["P1"] and g["quality_score"] == 80.0
    assert ("name", None, "اسم سي فور سي") in changes(None, g, C)
    assert not [x for x in changes(dict(g, final_stages=np.array(["P1"])), g, C) if x[0] == "final_stages"]


def _src(system, key, at, **values):
    return {"source_system": system, "source_key": key, "received_at": at, "quality_score": 90.0, **C.standardise(values)}


def _survive(sources, attributes=None, groups=None, order=("sap", "c4c")):
    cfg = effective(C, dict(MODEL, sourcePriority=list(order), survivorship={"attributes": attributes or {}, "groups": groups or []}))
    return survive(sources, cfg, C)


def test_an_attribute_follows_its_own_order_and_the_others_the_general_one():
    sap = _src("sap", "sap:1", "2026-12-20T10:00:00", name="مكتبة الشروق", mobile1="01000000001", email="old@x.co")
    c4c = _src("c4c", "c4c:1", "2026-12-21T10:00:00", name="الشروق", mobile1="01000000002", email="new@x.co")
    g, prov = _survive([sap, c4c], {"mobile1": {"rule": "priority", "sources": ["c4c"]}, "email": {"rule": "recent"}})
    assert (g["name"], prov["name"]) == ("مكتبة الشروق", "sap:1")
    assert prov["mobile1"] == "c4c:1" and g["email"] == "new@x.co"
    # an empty value gives way to the next source, and a steward's value wins in every rule
    c4c["mobile1"] = None
    steward = _src("steward", "steward:1", "2026-12-01T10:00:00", email="steward@x.co")
    g, prov = _survive([sap, c4c, steward], {"mobile1": {"rule": "priority", "sources": ["c4c"]}, "email": {"rule": "recent"}})
    assert prov["mobile1"] == "sap:1" and g["email"] == "steward@x.co"


def test_a_source_that_changes_no_value_is_still_a_change_of_the_golden_record():
    excel = _src("excel", "excel:1", "2026-12-20T10:00:00", name="a", email="a@x.co")
    before, _ = _survive([excel], order=("excel", "sap"))
    after, _ = _survive([excel, _src("sap", "sap:1", "2026-12-21T10:00:00", name="b")], order=("excel", "sap"))
    assert after["name"] == "a"
    assert changes(dict(before, source_keys=np.array(["excel:1"])), after, C) == [("source_keys", "excel:1", "excel:1, sap:1")]
    assert changes(after, after, C) == []


def test_a_group_comes_from_one_source_and_is_never_mixed():
    sap = _src("sap", "sap:1", "2026-12-20T10:00:00", name="a", email="a@x.co")
    c4c = _src("c4c", "c4c:1", "2026-12-21T10:00:00", name="a", mobile1="01000000002")
    group = [{"name": "Contact", "attributes": ["email", "mobile1"], "rule": "priority", "sources": []}]
    g, prov = _survive([sap, c4c], groups=group)
    assert g["email"] == "a@x.co" and g["mobile1"] is None and "mobile1" not in prov
    g, _ = _survive([sap, c4c], groups=[dict(group[0], sources=["c4c"])])
    assert g["email"] is None and g["mobile1"]
    g, prov = _survive([sap, c4c, _src("steward", "steward:9", "2026-12-01T10:00:00", mobile1="01000000009")], groups=group)
    assert g["email"] == "a@x.co" and prov["mobile1"] == "steward:9"


def test_a_correction_holds_until_the_source_sends_another_value():
    from repoio_stream.corrections import corrected
    raw, mapping = {"Mobile": "0223456789", "Name": "x"}, {"mobile1": "Mobile", "name": "Name"}
    fix = {"mobile1": {"value": "01001234567", "was": "0223456789", "applied": True}, "email": {"value": "a@b.co", "was": "", "applied": True}}
    attrs = ["name", "mobile1", "email"]
    assert to_record(C, *corrected(raw, mapping, fix), attrs) == {"name": "x", "mobile1": "01001234567", "email": "a@b.co"}  # one was not mapped
    assert to_record(C, *corrected(dict(raw, Mobile="01099999999"), mapping, fix), attrs)["mobile1"] == "01099999999"
    # a new one is used on its first run, before what the source has is kept with it
    assert to_record(C, *corrected(raw, mapping, {"name": {"value": "y", "was": None, "applied": False}}), attrs)["name"] == "y"
    assert corrected(raw, mapping, None) == (raw, mapping) and raw == {"Mobile": "0223456789", "Name": "x"}


def test_a_source_nobody_placed_comes_last_in_the_order_of_its_flow():
    cfg = effective(C, dict(MODEL, sourcePriority=["c4c"], sources=["c4c", "sap", "excel"]))
    assert cfg["survivorship"]["source_priority"] == {"steward": 0, "c4c": 1, "sap": 2, "excel": 3}


# ---------------------------------------------------------------- the user's model (model-driven-mastering, ADR-0028)
from repoio_stream.model import (attributes, effective, extend, model_domain, names, suggestions,  # noqa: E402
                                 to_record, validate)

# A model saved before ADR-0028: attribute paths, read as the suggestions of the same columns
MODEL = {"name": "Customers", "version": 1, "attributes": ["name", "mobile1", "address.stateId"],
         "required": ["address.stateId"], "comparisons": ["name_norm", "phone_key", "state_id", "email"],
         "autoMerge": 0.9, "review": 0.7, "sourcePriority": ["c4c", "excel"]}


def test_suggestions_are_the_contract_fields_with_their_type_and_sensitivity():
    sug = {a["name"]: a for a in suggestions(C)}
    assert {"name", "mobile1", "state_id"} <= set(sug) and "sales_areas" not in sug
    assert sug["name"]["type"] == "name" and sug["state_id"]["path"] == "address.stateId"
    assert sug["national_id"]["sensitivity"] == "restricted" and sug["mobile1"]["sensitivity"] == "confidential"
    assert sug["mobile1"]["mask"] == "phone" and sug["name"]["sensitivity"] == "none"


def test_effective_config_follows_the_model():
    cfg = effective(C, MODEL)
    assert {c["column"] for c in cfg["match"]["comparisons"]} == {"name_norm", "phone_key", "state_id"}  # no email in model
    assert "email" not in cfg["match"]["blocking"] and "phone_key" in cfg["match"]["blocking"]
    holds = {e["column"] for e in cfg["dq"]["expectations"] if e["severity"] == "hold"}
    assert holds == {"name", "state_id"}
    assert all(e["column"] in {"name", "mobile1", "state_id", "has_contact"} for e in cfg["dq"]["expectations"])
    assert cfg["match"]["auto_merge_threshold"] == 0.9 and cfg["survivorship"]["source_priority"] == {"steward": 0, "c4c": 1, "excel": 2}


def test_holding_findings_makes_every_data_quality_rule_hold():
    # match-rules-in-model §5: a record with any finding is held, not compared
    cfg = effective(C, dict(MODEL, match={"holdFindings": True}))
    assert cfg["dq"]["expectations"] and all(e["severity"] == "hold" for e in cfg["dq"]["expectations"])
    assert any(e["severity"] == "flag" for e in effective(C, MODEL)["dq"]["expectations"])


def test_a_raw_c4c_record_becomes_the_models_record():
    raw = {"ObjectID": "00163E", "Name": "مكتبة الشروق", "Mobile": "01001234567", "StateCode": "01", "Fax": "x", "Email": "a@b.co"}
    mapping = {"name": "Name", "mobile1": "Mobile", "address.stateId": "StateCode", "email": "Email"}  # a flow saved by path
    rec = to_record(C, raw, mapping, names(attributes(C, MODEL)))
    assert rec == {"name": "مكتبة الشروق", "mobile1": "01001234567", "address": {"stateId": "01"}}  # email not in the model
    s = C.standardise(rec)
    assert s["state_id"] == "01" and s["phone_key"] == "+201001234567" and s["email"] is None


def test_validate_refuses_models_that_cannot_master():
    assert validate(C, MODEL) == []
    assert any("name attribute" in p for p in validate(C, dict(MODEL, attributes=["mobile1"])))
    assert any("below" in p for p in validate(C, dict(MODEL, review=0.95)))
    assert any("comparison" in p for p in validate(C, dict(MODEL, comparisons=["email"])))


# The user's own attributes: names, types and sensitivity he chose (openspec/changes/repository-attributes)
OWN = {"name": "Mine", "version": 2, "required": ["governorate"], "comparisons": [], "autoMerge": 0.9, "review": 0.7,
       "attributes": [
           {"name": "customer_name", "en": "Customer", "ar": "العميل", "type": "name", "sensitivity": "none", "mask": "full"},
           {"name": "governorate", "en": "Governorate", "ar": "المحافظة", "type": "code", "sensitivity": "none", "mask": "full"},
           {"name": "tax_no", "en": "Tax no.", "ar": "الرقم الضريبي", "type": "digits", "sensitivity": "restricted", "mask": "last4"},
           {"name": "mobile1", "en": "Mobile", "ar": "موبايل", "type": "text", "sensitivity": "none", "mask": "full"}]}


def test_the_users_own_attributes_master_records():
    d = Domain.load("customer", CONFIG)
    assert validate(d, OWN) == []
    assert sorted(extend(d, attributes(d, OWN))) == ["customer_name", "governorate", "tax_no"]  # mobile1 is a contract column
    cfg = effective(d, OWN)
    assert cfg["name_field"] == "customer_name" and cfg["block_field"] is None
    cmp_ = {c["column"] for c in cfg["match"]["comparisons"]}
    assert cmp_ == {"name_norm", "governorate", "tax_no"}  # mobile1 is text here: no phone comparison
    assert {"name_block", "tax_no"} <= set(cfg["match"]["blocking"]) and "phone_key" not in cfg["match"]["blocking"]
    assert {e["column"] for e in cfg["dq"]["expectations"] if e["severity"] == "hold"} == {"customer_name", "governorate"}
    raw = {"id": "7", "Client": "مكتبة النور", "Gov": "01", "Tax": "123-456-789", "Mob": "01001234567"}
    rec = to_record(d, raw, {"customer_name": "Client", "governorate": "Gov", "tax_no": "Tax", "mobile1": "Mob"},
                    names(cfg["attributes"]))
    assert rec == {"customer_name": "مكتبة النور", "governorate": "01", "tax_no": "123-456-789", "mobile1": "01001234567"}
    out = model_domain(d, cfg, cfg["attributes"]).standardise(rec)
    assert out["tax_no"] == "123456789" and out["mobile1"] == "01001234567" and out["phone_key"] is None
    assert out["name_norm"] and out["name"] is None


def test_validate_checks_the_users_attribute_definitions():
    bad = lambda **kw: dict(OWN, attributes=OWN["attributes"][:1] + [dict(OWN["attributes"][1], **kw)])  # noqa: E731
    assert any("Technical name" in p for p in validate(C, bad(name="Gov Name")))
    assert any("used by the platform" in p for p in validate(C, bad(name="master_id")))
    assert any("unknown type" in p for p in validate(C, bad(type="money")))
    assert any("unknown sensitivity" in p for p in validate(C, bad(sensitivity="secret")))
    assert any("Only one attribute can be the name" in p for p in validate(C, bad(type="name")))
    assert any("Two attributes" in p for p in validate(C, bad(name="customer_name")))


# ---------------------------------------------------------------- bounded matching (golden records read by blocking key)
def _golden(d, uid, **kw):
    g = d.standardise(kw)
    g.update(d.match_keys(g))
    g["uid"] = uid
    return g


def test_matching_only_the_candidate_golden_records_gives_the_same_pairs():
    from repoio_stream.match import blocking_values, candidates, score
    new = pd.DataFrame([row(C, "n:c4c:1", name="مكتبة الشروق", mobile1="01001234567", address={"stateId": "01"}),
                        row(C, "n:c4c:2", name="مدارس النيل", email="info@nile.example", address={"stateId": "02"})])
    golden = pd.DataFrame([
        _golden(C, "g:GR-C-000001", name="مكتبه الشروق", mobile1="0100 123 4567", address={"stateId": "01"}),  # same phone
        _golden(C, "g:GR-C-000002", name="مدارس النيل الدولية", email="info@nile.example", address={"stateId": "02"}),  # same e-mail
        _golden(C, "g:GR-C-000003", name="مكتبة الشروق", address={"stateId": "01"}),  # same name block
    ] + [_golden(C, f"g:GR-C-{9000 + i:06d}", name=f"عميل رقم {i}", mobile1=f"0122{i:07d}", address={"stateId": "09"}) for i in range(40)])
    values = blocking_values(new, C.cfg)
    cand = candidates(golden, values)
    assert set(cand["uid"]) == {"g:GR-C-000001", "g:GR-C-000002", "g:GR-C-000003"}  # 40 unrelated records not read
    full, bounded = score(new, golden, C.cfg), score(new, cand, C.cfg)
    key = lambda df: sorted((min(a, b), max(a, b), round(p, 6)) for a, b, p in zip(df["uid_l"], df["uid_r"], df["match_probability"]))
    assert key(full) == key(bounded) and len(full) > 0
    assert not any(a.startswith("g:") and b.startswith("g:") for a, b in zip(full["uid_l"], full["uid_r"]))


def test_matching_spills_to_the_stream_volume_not_the_working_directory(tmp_path, monkeypatch):
    """The image runs in / where the stream's user cannot write: DuckDB spilled to ./.tmp and every large batch failed.
    Scoring runs from a read-only directory, with a memory limit small enough to spill, and its spill files go to the
    configured directory."""
    import os
    import stat
    from repoio_stream.match import cluster, duckdb_connection, score
    ro = tmp_path / "ro"
    ro.mkdir()
    spill = tmp_path / "spill"
    monkeypatch.setenv("REPOIO_MATCH_TEMP_DIR", str(spill))
    monkeypatch.setenv("REPOIO_MATCH_MEMORY", "64MB")
    con = duckdb_connection()
    got = dict(con.execute("SELECT name, value FROM duckdb_settings() WHERE name IN ('temp_directory', 'memory_limit')").fetchall())
    con.close()
    assert got["temp_directory"] == str(spill) and got["memory_limit"] == "61.0 MiB"
    ro.chmod(stat.S_IRUSR | stat.S_IXUSR)
    monkeypatch.chdir(ro)
    golden = pd.DataFrame([row(C, "g:GR-C-000001", name="مكتبة الشروق", mobile1="01001234567", address={"stateId": "01"})])
    new = pd.DataFrame([row(C, "n:c4c:1", name="مكتبه الشروق", mobile1="0100 123 4567", address={"stateId": "01"})])
    assignment, _ = cluster(list(new["uid"]), score(new, golden, C.cfg), {}, C.cfg)
    assert assignment["n:c4c:1"] == "g:GR-C-000001"
    assert not os.path.exists(ro / ".tmp")


def _shared_name_batch(n_new: int):
    """n_new new customers and 30 golden records sharing one name key (محمد|), two of them also sharing a phone."""
    new = pd.DataFrame([row(C, "n:c4c:p", name="محمد احمد علي", mobile1="01001234567")] +
                       [row(C, f"n:c4c:{i}", name=f"محمد {i} علي") for i in range(n_new - 1)])
    golden = pd.DataFrame([_golden(C, "g:GR-C-000001", name="محمد احمد علي", mobile1="0100 123 4567")] +
                          [_golden(C, f"g:GR-C-{100 + i:06d}", name=f"محمد {i} علي") for i in range(29)])
    return new, golden


def test_a_shared_name_key_over_the_limit_does_not_block_but_the_phone_still_pairs():
    from repoio_stream.match import blocking_values, candidates, pair_estimate, score, stop_values
    new, golden = _shared_name_batch(20)
    counts = {b: golden[b].dropna().astype(str).value_counts().to_dict() for b in C.cfg["match"]["blocking"] if b in golden}
    stops = stop_values(new, counts, C.cfg, limit=40)  # 20 new + 30 golden hold محمد|
    assert stops["name_block"] == {"محمد|"} and not stops["phone_key"]
    assert pair_estimate(new, counts, stops, C.cfg) == 1  # only the phone: 1 new × 1 golden
    assert pair_estimate(new, counts, {}, C.cfg) > 600  # without the limit: 20·19/2 + 20·30 + the phone
    values = blocking_values(new, C.cfg, stops)
    assert "name_block" not in values
    cand = candidates(golden, values)
    assert set(cand["uid"]) == {"g:GR-C-000001"}  # the 29 others are not read
    pairs = score(new, cand, C.cfg, stops)
    assert {(a, b) for a, b in zip(pairs["uid_l"], pairs["uid_r"])} <= {("n:c4c:p", "g:GR-C-000001"), ("g:GR-C-000001", "n:c4c:p")}
    assert len(pairs) == 1
    within = stop_values(new, counts, C.cfg, limit=500)
    assert not within["name_block"]  # under the limit the name key still blocks
    assert len(score(new, golden, C.cfg, within)) >= 1


def test_the_rules_a_held_record_can_fail_name_their_columns_and_severity():
    # match-rules-in-model §5: the console names what a held record failed from the rules the stream applies
    from repoio_stream.control import dq_rules
    rules = {r["id"]: r for r in dq_rules(C, effective(C, dict(MODEL, match={"holdFindings": True})))}
    assert rules["contactable"]["columns"] and set(rules["contactable"]["columns"]) <= set(C.phone_cols) | {"email"}
    assert "mobile1" in rules["contactable"]["columns"] and rules["contactable"]["expected"].startswith("at least one of")
    assert all(r["severity"] == "hold" for r in rules.values())
    flagged = {r["id"]: r for r in dq_rules(C, effective(C, MODEL))}
    assert flagged["name_required"]["severity"] == "hold" if "name_required" in flagged else True
    assert any(r["severity"] == "flag" for r in flagged.values())
    assert all(r["columns"] == [r["column"]] for r in flagged.values() if r["column"] not in ("has_contact",) and not r["column"].endswith("_count"))
