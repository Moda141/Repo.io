from repoio_ingest.files import read_table
from repoio_ingest.mapping import envelope, load_mapping, map_rows


def test_c4c_rows_group_by_account_with_one_sales_area_per_row():
    csv = ("Account ID,Name,Mobile,Sales Organization,Distribution Channel,Division,State\n"
           "1001,مكتبة الشروق,0100 123 4567,1000,10,01,01\n"
           "1001,مكتبة الشروق,,1000,20,01,01\n"
           ",بدون رقم,,,,,\n"
           "1002,,0111,,,,\n").encode("utf-8-sig")
    m = map_rows(read_table(csv, "x.csv"), load_mapping())
    assert list(m.records) == ["1001"]
    rec = m.records["1001"]
    assert rec["name"] == "مكتبة الشروق"
    assert rec["mobile1"] == "0100 123 4567"
    assert rec["address"] == {"stateId": "01"}
    assert len(rec["salesAreas"]) == 2
    assert {e.field for e in m.errors} == {"sourceId", "name"}
    assert m.total_rows == 4


def test_idempotency_key_is_stable_and_content_sensitive():
    a = envelope("c4c", "1", {"name": "x"}, "b1", "upload", "t")
    b = envelope("c4c", "1", {"name": "x"}, "b2", "upload", "t2")
    c = envelope("c4c", "1", {"name": "y"}, "b1", "upload", "t")
    assert a["idempotencyKey"] == b["idempotencyKey"] != c["idempotencyKey"]
    assert a["sourceKey"] == "c4c:1"


def test_missing_columns_are_reported():
    import pytest
    from repoio_ingest.mapping import MissingColumns
    with pytest.raises(MissingColumns):
        map_rows(read_table(b"Foo,Bar\n1,2\n", "x.csv"), load_mapping())


def test_excel_mapping_for_every_domain_groups_repeating_rows():
    for d in ["customer", "vendor", "product", "author", "employee", "store"]:
        m = load_mapping(f"excel_{d}")
        assert m["domain"] == d and m["name_field"] in m["fields"]
    csv = ("sourceId,name,taxNumber,bankKey,accountNumber\n"
           "V1,دار الطباعة,123456789,NBE,111\nV1,دار الطباعة,123456789,CIB,222\n").encode()
    m = map_rows(read_table(csv, "v.csv"), load_mapping("excel_vendor"))
    assert len(m.records["V1"]["banks"]) == 2 and m.records["V1"]["taxNumber"] == "123456789"
    p = map_rows(read_table(b"sourceId,title,isbn,authorIds\nP1,Math 1,9789771234567,\"A1,A2\"\n", "p.csv"), load_mapping("excel_product"))
    assert p.records["P1"]["authorIds"] == ["A1", "A2"]
