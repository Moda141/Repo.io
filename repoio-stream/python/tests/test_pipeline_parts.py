import pandas as pd
import yaml
from pathlib import Path

from repoio_stream.standardise import normalise_name, phone_e164, standardise
from repoio_stream.survivorship import changes, survive

CFG = yaml.safe_load((Path(__file__).parents[2] / "config" / "customer.yaml").read_text(encoding="utf-8"))


def test_standardise_arabic_and_phones():
    assert normalise_name("مَكْتَبَةُ  الشُّرُوق") == normalise_name("مكتبه الشروق")
    assert normalise_name("أحمد") == normalise_name("احمد")
    assert phone_e164("0100 123 4567") == "+201001234567"
    assert phone_e164("٠١٠٠١٢٣٤٥٦٧") == "+201001234567"
    assert phone_e164("0223334444") == "+20223334444"
    assert phone_e164("+201001234567") == "+201001234567"
    s = standardise({"name": "مكتبة الشروق", "mobile1": "01001234567", "address": {"stateId": "01"},
                     "salesAreas": [{"salesOrg": "1000", "distChannel": "10", "division": "01"}] * 2})
    assert s["phone_key"] == "+201001234567" and s["sales_area_count"] == 1 and s["has_contact"]
    assert s["name_block"].endswith("|01")


def test_gate_holds_and_flags():
    from repoio_stream.dq import Gate
    rows = [standardise({"name": "مكتبة", "accountType": "02", "mobile1": "01001234567",
                         "salesAreas": [{"salesOrg": "1", "distChannel": "1", "division": "1"}]}),
            standardise({"name": "", "mobile1": "12"}),
            standardise({"name": "بدون نوع", "email": "a@b.co"})]
    df = Gate(CFG).run(pd.DataFrame(rows))
    assert df.loc[0, "dq_failures"] == [] and df.loc[0, "quality_score"] == 100.0
    assert df.loc[1, "dq_hold"] and "name_present" in df.loc[1, "dq_failures"]
    assert not df.loc[2, "dq_hold"] and "account_type_present" in df.loc[2, "dq_failures"]


def test_match_merges_a_known_duplicate_and_keeps_distinct_apart():
    from repoio_stream.match import cluster, score
    def row(uid, **kw):
        s = standardise(kw)
        s["uid"] = uid
        return s
    golden = pd.DataFrame([row("g:GR-C-000001", name="مكتبة الشروق", mobile1="01001234567", address={"stateId": "01"})])
    new = pd.DataFrame([
        row("n:c4c:1", name="مكتبه الشروق", mobile1="0100 123 4567", address={"stateId": "01"}),
        row("n:c4c:2", name="مكتبة النور", mobile1="01111111111", address={"stateId": "02"}),
    ])
    pairs = score(new, golden, CFG)
    assignment, decisions = cluster(list(new["uid"]), pairs, {}, CFG)
    assert assignment["n:c4c:1"] == "g:GR-C-000001"
    assert assignment["n:c4c:2"].startswith("c:")


def test_survivorship_priority_and_change_log():
    a = {"source_system": "upload", "source_key": "upload:1", "received_at": "2026-11-29T10:00:00",
         **standardise({"name": "اسم قديم", "email": "old@x.co"}), "quality_score": 80.0}
    b = {"source_system": "c4c", "source_key": "c4c:1", "received_at": "2026-11-28T10:00:00",
         **standardise({"name": "اسم سي فور سي", "salesAreas": [{"salesOrg": "1", "distChannel": "1", "division": "1"}]}),
         "quality_score": 100.0}
    g, prov = survive([a, b], CFG)
    assert g["name"] == "اسم سي فور سي" and prov["name"] == "c4c:1"
    assert g["email"] == "old@x.co" and g["sales_areas"]
    assert ("name", None, "اسم سي فور سي") in changes(None, g)


def test_first_batch_without_golden_records_dedupes_itself():
    from repoio_stream.match import cluster, score
    def row(uid, **kw):
        s = standardise(kw)
        s["uid"] = uid
        return s
    new = pd.DataFrame([row("n:c4c:1", name="مكتبة الشروق", mobile1="01001234567", address={"stateId": "01"}),
                        row("n:c4c:2", name="مكتبه الشروق", mobile1="0100 123 4567", address={"stateId": "01"}),
                        row("n:c4c:3", name="مكتبة النور", mobile1="01111111111", address={"stateId": "02"})])
    pairs = score(new, pd.DataFrame(), CFG)
    assignment, _ = cluster(list(new["uid"]), pairs, {}, CFG)
    assert assignment["n:c4c:1"] == assignment["n:c4c:2"] != assignment["n:c4c:3"]


def test_survivorship_accepts_numpy_arrays_and_nan_from_spark():
    import numpy as np
    a = {"source_system": "c4c", "source_key": "c4c:1", "received_at": "2026-11-29", "quality_score": float("nan"),
         **standardise({"name": "اسم"})}
    a["final_stages"] = np.array(["P1"])
    a["sales_areas"] = np.array([{"salesOrg": "1", "distChannel": "1", "division": "1"}], dtype=object)
    g, _ = survive([a], CFG)
    assert g["final_stages"] == ["P1"] and len(g["sales_areas"]) == 1 and g["quality_score"] is None
    prev = dict(g, final_stages=np.array(["P1"]))
    assert ("final_stages", '["P1"]', '["P1"]') not in changes(prev, g)
