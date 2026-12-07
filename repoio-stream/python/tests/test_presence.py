"""openspec/changes/upload-replace: which records a replace upload leaves absent, and the golden status that follows."""
from repoio_stream.presence import absent_keys, golden_status


def test_records_left_out_of_the_file_are_absent():
    seen = {"excel:A-1", "excel:A-2", "excel:A-3", "c4c:A-2"}
    assert absent_keys(seen, "excel", ["A-1", "A-3"]) == ["excel:A-2"]


def test_other_sources_are_never_touched():
    assert absent_keys({"c4c:A-1", "c4c:A-2"}, "excel", []) == []


def test_a_whole_file_leaves_nothing_absent():
    assert absent_keys({"excel:A-1"}, "excel", ["A-1", "A-9"]) == []


def test_status_follows_the_sources():
    assert golden_status(False, "Active", True) == "Active"
    assert golden_status(False, "Active", False) == "Absent"
    assert golden_status(False, "Absent", True) == "Active"  # a source came back
    assert golden_status(False, None, True) == "Active"


def test_a_deactivated_record_stays_deactivated():
    assert golden_status(True, "Active", True) == "Deactivated"
    assert golden_status(False, "Deactivated", True) == "Deactivated"
    assert golden_status(False, "Deactivated", False) == "Deactivated"
