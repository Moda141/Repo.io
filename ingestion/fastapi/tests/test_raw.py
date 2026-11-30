import pytest

from repoio_ingest.raw import BadKey, envelope, from_rows

ROWS = [["Account ID", "Name", "StateCode", "Mobile", "Fax"],
        ["1001", "مكتبة الشروق", "01", "01001234567", ""],
        ["", "No key", "02", "", ""],
        ["", "", "", "", ""],
        ["1002", "Dar El Maaref", "", "0223334444", ""]]


def test_every_column_is_kept_under_its_own_name():
    r = from_rows(ROWS)
    assert r.key == "Account ID" and r.total_rows == 3
    assert r.records["1001"] == {"Account ID": "1001", "Name": "مكتبة الشروق", "StateCode": "01", "Mobile": "01001234567"}
    assert r.records["1002"]["Mobile"] == "0223334444" and "StateCode" not in r.records["1002"]
    assert [e.line for e in r.errors] == [3]
    assert r.fields == {"Account ID": "1001", "Name": "مكتبة الشروق", "StateCode": "01", "Mobile": "01001234567", "Fax": ""}


def test_the_key_column_is_chosen_by_name():
    r = from_rows(ROWS, "name")
    assert set(r.records) == {"مكتبة الشروق", "No key", "Dar El Maaref"} and r.key == "Name"
    with pytest.raises(BadKey):
        from_rows(ROWS, "ObjectID")


def test_the_same_record_twice_has_the_same_idempotency_key():
    a = envelope("excel", "1001", {"Name": "x"}, "b1", "upload", "t1", "customer")
    b = envelope("excel", "1001", {"Name": "x"}, "b2", "upload", "t2", "customer")
    assert a["idempotencyKey"] == b["idempotencyKey"] and a["sourceKey"] == "excel:1001"
