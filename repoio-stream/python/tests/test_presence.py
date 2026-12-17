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


def test_a_merged_golden_record_keeps_its_mark_and_both_histories_say_so():
    """openspec/changes/merged-golden-records: the merged record names the one it joined; that one names it."""
    from repoio_stream.presence import merge_marks
    merged, joined = {"GR-C-2": "GR-C-1"}, {"GR-C-1": ["GR-C-2"]}
    assert merge_marks("GR-C-2", None, "Deactivated", merged, joined) == ("GR-C-1", [("merged_into", None, "GR-C-1")])
    assert merge_marks("GR-C-1", None, "Active", merged, joined) == (None, [("merged_from", None, "GR-C-2")])
    # later rewrites keep the mark without writing the history again; an empty value read back is no mark
    assert merge_marks("GR-C-2", "GR-C-1", "Deactivated", {}, {}) == ("GR-C-1", [])
    assert merge_marks("GR-C-3", float("nan"), "Active", {}, {}) == (None, [])
