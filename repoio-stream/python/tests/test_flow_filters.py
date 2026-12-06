"""Data sync flow filters (openspec/changes/p1-trial): a record is taken when every condition holds."""
from repoio_stream.model import passes

ACCOUNT = {"ObjectID": "00163E", "AccountType": "02", "Region": "CAI", "Revenue": "1500", "Name": "  Shorouk  "}


def test_no_filters_take_everything():
    assert passes(ACCOUNT, []) and passes(ACCOUNT, None)


def test_equal_and_not_equal_compare_trimmed_text():
    assert passes(ACCOUNT, [{"col": "AccountType", "op": "eq", "val": "02"}])
    assert not passes(ACCOUNT, [{"col": "AccountType", "op": "eq", "val": "2"}])
    assert passes(ACCOUNT, [{"col": "Name", "op": "eq", "val": "Shorouk"}])
    assert not passes(ACCOUNT, [{"col": "Region", "op": "ne", "val": "CAI"}])


def test_in_and_not_in_lists():
    assert passes(ACCOUNT, [{"col": "AccountType", "op": "in", "val": "01, 02"}])
    assert not passes(ACCOUNT, [{"col": "AccountType", "op": "notIn", "val": "02,03"}])
    assert not passes({"ObjectID": "1"}, [{"col": "AccountType", "op": "in", "val": "02"}])  # a missing field is empty


def test_between_numbers_or_text():
    assert passes(ACCOUNT, [{"col": "Revenue", "op": "between", "val": "1000", "val2": "2000"}])
    assert not passes(ACCOUNT, [{"col": "Revenue", "op": "between", "val": "200", "val2": "900"}])
    assert passes(ACCOUNT, [{"col": "Region", "op": "between", "val": "ALX", "val2": "GIZ"}])


def test_every_condition_must_hold():
    both = [{"col": "AccountType", "op": "eq", "val": "02"}, {"col": "Region", "op": "eq", "val": "ALX"}]
    assert not passes(ACCOUNT, both)
