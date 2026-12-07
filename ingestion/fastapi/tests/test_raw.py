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


def test_an_optional_limit_keeps_only_the_first_rows():
    r = from_rows(ROWS, limit=2)
    assert r.total_rows == 2 and list(r.records) == ["1001"] and [e.line for e in r.errors] == [3]
    assert from_rows(ROWS, limit=None).total_rows == 3


def test_the_record_limit_is_optional_and_checked():
    from repoio_ingest.c4c import record_limit
    assert record_limit(None) is None and record_limit("") is None and record_limit(0) is None
    assert record_limit("500") == 500 and record_limit(20) == 20
    for bad in ("ten", -1):
        with pytest.raises(ValueError):
            record_limit(bad)


def test_replace_marker_lists_the_ids_the_file_holds():
    from repoio_ingest.raw import replace_marker
    m = replace_marker("excel", "b-1", ["A-2", "A-1"], "2026-12-07T10:00:00+00:00", "customer")
    assert m == {"type": "replace", "entity": "customer", "sourceSystem": "excel", "batchId": "b-1",
                 "presentIds": ["A-2", "A-1"], "receivedAt": "2026-12-07T10:00:00+00:00"}
    assert "sourceKey" not in m  # never taken for a record
