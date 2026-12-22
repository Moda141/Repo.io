"""The stewards' data quality tests (openspec/changes/data-quality-tests-m3) as Great Expectations expectations.

One definition for every place a test runs: the gate (pandas, every micro-batch), the preview (pandas, a sample) and the
measure (Spark, the whole table). `prepare` turns a column's values into what the expectation reads: None means there is
nothing to check on that record, so a value that is missing never fails a format check."""
from __future__ import annotations

from datetime import date
from datetime import datetime
from datetime import timezone
import re

import pandas as pd

GATE_CHECKS = ("notNull", "requiredWhen", "inList", "pattern", "length", "range", "notFuture")  # decided record by record
TABLE_CHECKS = ("rowCount", "fresh")
NUMERIC = ("range", "notFuture")
_MS_DATE = re.compile(r"/Date\((-?\d+)")


def key(test: dict) -> str:
    """The test's id among a record's failures and the domain's rules."""
    return f"test_{test['id']}"


def problem(test: dict) -> str | None:
    """Why a test cannot run, or None: it is then left out and never stops the stream."""
    if test["check"] == "inList" and not test.get("values"):
        return f"the list {test['params'].get('list')} has no values"
    if test["check"] == "pattern":
        try:
            re.compile(_pattern(test, "pandas"))
        except re.error as e:
            return f"the pattern cannot be read: {e}"
    return None


def columns(test: dict) -> list[str]:
    """The columns a test reads."""
    return [c for c in (test["column"], test["params"].get("whenCol") if test["check"] == "requiredWhen" else None) if c]


def _pattern(test: dict, engine: str) -> str:
    # the whole value, and ASCII classes in both engines (\d is not ٣): Java's default, asked for in Python
    return ("(?a)" if engine == "pandas" else "") + f"^(?:{test['params'].get('regex') or ''})$"


def text(v) -> str | None:
    """A value as the text a test reads; None when it is empty."""
    if v is None or (isinstance(v, float) and v != v):
        return None
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (list, tuple, set)) or hasattr(v, "tolist"):
        return ", ".join(x for x in (text(i) for i in v) if x) or None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip() or None


def _number(v: str) -> float | None:
    try:
        f = float(v.replace(",", ""))
        return f if f == f else None
    except ValueError:
        return None


def _epoch(v: str) -> float | None:
    """A date or a time as seconds, in the forms the sources send."""
    ms = _MS_DATE.search(v)
    if ms:
        return int(ms.group(1)) / 1000.0
    for form in (v.replace("Z", "+00:00"), v[:10]):
        try:
            d = datetime.fromisoformat(form)
            return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp()
        except ValueError:
            pass
    for form in ("%d/%m/%Y", "%d.%m.%Y", "%Y%m%d"):
        try:
            return datetime.strptime(v, form).replace(tzinfo=timezone.utc).timestamp()
        except ValueError:
            pass
    return None


def _end_of_today() -> float:
    today = datetime.now(timezone.utc).date()
    return datetime.combine(date.fromordinal(today.toordinal() + 1), datetime.min.time(), timezone.utc).timestamp()


def bounds(test: dict) -> tuple[float | None, float | None]:
    if test["check"] == "notFuture":
        return None, _end_of_today()
    p = test["params"]
    return tuple(None if p.get(k) in (None, "") else float(p[k]) for k in ("min", "max"))


def prepare(test: dict, rows: pd.DataFrame) -> pd.Series:
    """What the expectation reads for each record, None where there is nothing to check."""
    check = test["check"]
    vals = [text(v) for v in rows[test["column"]]]
    if check == "requiredWhen":  # only the records the condition names: "1" filled, "0" empty
        want = str(test["params"].get("whenVal") or "").strip()
        when = [text(v) for v in rows[test["params"]["whenCol"]]]
        vals = [None if w != want else "1" if v else "0" for v, w in zip(vals, when)]
    if check in NUMERIC:
        lo, hi = bounds(test)
        unreadable = lo - 1 if lo is not None else (hi if hi is not None else 0.0) + 1  # outside, so it fails
        read = _epoch if check == "notFuture" else _number
        nums = [None if v is None else read(v) for v in vals]
        return pd.Series([None if v is None else unreadable if n is None else n for v, n in zip(vals, nums)],
                         index=rows.index, dtype="float64")
    return pd.Series(vals, index=rows.index, dtype="object")


def expectation(test: dict, column: str, engine: str = "pandas"):
    """The Great Expectations expectation over the prepared column (or over the table)."""
    import great_expectations as gx  # here: Spark's Python workers only prepare values, without loading it
    e, check, p = gx.expectations, test["check"], test["params"]
    meta = {"repoio_test": test["id"], "version": test.get("version")}
    if check == "notNull":
        return e.ExpectColumnValuesToNotBeNull(column=column, meta=meta)
    if check == "requiredWhen":
        return e.ExpectColumnValuesToBeInSet(column=column, value_set=["1"], meta=meta)
    if check == "unique":
        return e.ExpectColumnValuesToBeUnique(column=column, meta=meta)
    if check == "inList":
        return e.ExpectColumnValuesToBeInSet(column=column, value_set=list(test["values"]), meta=meta)
    if check == "pattern":
        return e.ExpectColumnValuesToMatchRegex(column=column, regex=_pattern(test, engine), meta=meta)
    if check == "rowCount":
        lo, hi = bounds(test)
        return e.ExpectTableRowCountToBeBetween(min_value=None if lo is None else int(lo), max_value=None if hi is None else int(hi), meta=meta)
    if check == "fresh":
        oldest = datetime.now(timezone.utc).timestamp() - 3600.0 * float(p["hours"])
        return e.ExpectColumnMaxToBeBetween(column=column, min_value=oldest, meta=meta)
    lo, hi = bounds(test)
    if check == "length":
        return e.ExpectColumnValueLengthsToBeBetween(column=column, min_value=None if lo is None else int(lo),
                                                     max_value=None if hi is None else int(hi), meta=meta)
    return e.ExpectColumnValuesToBeBetween(column=column, min_value=lo, max_value=hi, meta=meta)


def raised(result) -> str | None:
    """Great Expectations' own error for one expectation, on one line, or None."""
    info = result.exception_info or {}
    for x in [info, *[v for v in info.values() if isinstance(v, dict)]]:
        if x.get("raised_exception"):
            return (str(x.get("exception_message") or "").splitlines() or ["the test could not run"])[0][:300]
    return None


def gate_tests(tests: list[dict], attributes, hold_findings: bool = False) -> list[dict]:
    """The tests the gate applies, record by record: those of the repository that hold or flag, on the model's attributes.
    The owner's match rules may hold every record with a finding (openspec/changes/match-rules-in-model §5)."""
    out, have = [], set(attributes)
    for t in tests:
        if t["level"] != "repository" or t["severity"] == "warn" or t["check"] not in GATE_CHECKS:
            continue
        why = problem(t) or (None if have.issuperset(columns(t)) else "its column is not in the published model")
        if why:
            print(f"repoio: data quality test {t['id']} left out of the gate: {why}", flush=True)
            continue
        out.append(dict(t, gate="hold" if hold_findings or t["severity"] == "quarantine" else "flag"))
    return out


def expected(test: dict) -> str:
    """What the test expects, for the console's record page."""
    p = test["params"]
    span = " to ".join(str(p[k]) for k in ("min", "max") if p.get(k) not in (None, ""))
    return {"notNull": "a value", "requiredWhen": f"a value when {p.get('whenCol')} is {p.get('whenVal')}", "inList": f"a value of the list {p.get('list')}",
            "pattern": f"matches {p.get('regex')}", "length": f"length {span}", "range": span, "notFuture": "a date that is not in the future"}.get(test["check"], test["check"])
