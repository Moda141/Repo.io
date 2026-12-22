from repoio_ingest import search_index as X

ATTRS = [{"name": "name", "type": "name", "sensitivity": "none"}, {"name": "mobile1", "type": "phone", "sensitivity": "confidential"},
         {"name": "home_phone", "type": "phone", "sensitivity": "restricted"}, {"name": "city", "type": "text", "sensitivity": "none"},
         {"name": "national_id", "type": "digits", "sensitivity": "restricted"}]


def test_a_restricted_attribute_never_enters_the_index():
    f = X.fields(ATTRS)
    assert f == {"name": "name", "phones": ["mobile1"], "place": "city"}
    sql = X.select("customer", f)
    assert "home_phone" not in sql and "national_id" not in sql
    assert X.fields([dict(ATTRS[0], sensitivity="restricted")])["name"] is None


def test_a_phone_is_its_digits_whatever_it_was_written_as():
    for v in ("+201001234567", "0020 100 123 4567", "0100-123-4567", "٠١٠٠١٢٣٤٥٦٧"):
        assert X.phone_digits(v) == "01001234567"
    assert X.phone_digits("+20223456789") == "0223456789"
    assert X.phone_digits("+966512345678") == "966512345678"
    assert X.phone_digits(None) is None


def test_a_document_and_a_merged_record():
    f = X.fields(ATTRS)
    row = ["GR-C-000001", 3, "Active", 92.5, "2026-12-22T10:00:00.000Z", "c4c:1\x1fexcel:9", None, "مكتبة", "+201001234567", "القاهرة"]
    mid, version, doc = X.document(row, f)
    assert (mid, version, doc["phones"], doc["phonesEnd"]) == ("GR-C-000001", 3, ["01001234567"], ["76543210010"])
    assert doc["sourceKeys"] == ["c4c:1", "excel:9"] and doc["place"] == "القاهرة"
    assert set(doc) == set(X.MAPPING["properties"])
    assert X.document(row[:6] + ["GR-C-000009"] + row[7:], f)[2] is None


def test_an_event_says_when_it_happened():
    from repoio_ingest.search_worker import happened
    assert happened(b'{"at": "2026-12-22T10:00:00"}').isoformat() == "2026-12-22T10:00:00+00:00"
    assert happened(None).year == 9999
