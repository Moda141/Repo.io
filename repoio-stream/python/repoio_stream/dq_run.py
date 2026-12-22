"""The measure of the data quality tests: every live test over the whole of its table, once a night and on demand, with
Great Expectations on Spark (openspec/changes/data-quality-tests-m3). Reads the lake, writes counts and a few failing
source keys to the control plane; it holds nothing — the gate does, record by record."""
from __future__ import annotations

import json
import os

import great_expectations as gx
from great_expectations.data_context.types.base import ProgressBarsConfig
import pandas as pd
from pyspark import StorageLevel
from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F
from pyspark.sql.types import DoubleType, StringType, StructField, StructType
from pyspark.sql.window import Window

from . import dq_tests
from .control import _db, read_tests

NIGHT_HOUR = int(os.environ.get("REPOIO_DQ_HOUR", "1"))  # UTC
KEYS = 20
KEEP_DAYS = 120


def schedule(domains) -> None:
    """Queues the night's run of each domain with a live test, once a day; one missed while the platform was down is
    queued when it is back."""
    since = "date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + make_interval(hours => %s)"
    with _db() as c:
        c.execute(f"INSERT INTO dq_run (domain, kind) SELECT DISTINCT t.domain, 'scheduled' FROM dq_test t WHERE t.live_version IS NOT NULL "
                  f"AND NOT t.paused AND t.domain = ANY(%s) AND now() >= {since} AND NOT EXISTS (SELECT 1 FROM dq_run r "
                  f"WHERE r.domain = t.domain AND r.kind = 'scheduled' AND r.requested_at >= {since})", (list(domains), NIGHT_HOUR, NIGHT_HOUR))
        c.execute("DELETE FROM dq_run WHERE requested_at < now() - make_interval(days => %s)", (KEEP_DAYS,))


def run_next(s: SparkSession, domains) -> bool:
    """Runs the oldest queued run of the domains. Returns whether one ran."""
    with _db() as c:
        row = c.execute("UPDATE dq_run SET status = 'running' WHERE id = (SELECT id FROM dq_run WHERE status = 'queued' "
                        "AND domain = ANY(%s) ORDER BY requested_at LIMIT 1) RETURNING id, domain, tests", (list(domains),)).fetchone()
        if not row:
            return False
        run_id, name, only = row
        tests = [t for t in read_tests(c, [name]).get(name, []) if only is None or t["id"] in only]
    error = None
    try:
        measure(s, name, run_id, tests)
    except Exception as e:  # noqa: BLE001 - recorded on the run; the next one goes on
        error = (str(e).splitlines() or [type(e).__name__])[0][:500]
        print(f"repoio: {name} data quality run {run_id} failed: {error}", flush=True)
    with _db() as c:
        c.execute("UPDATE dq_run SET status = %s, finished_at = now(), error = %s WHERE id = %s", ("failed" if error else "done", error, run_id))
    return True


def measure(s: SparkSession, name: str, run_id: int, tests: list[dict]) -> None:
    """One read per table: its tests are validated together, and their results saved together."""
    groups: dict[str | None, list[dict]] = {}
    for t in tests:
        groups.setdefault(t["source"], []).append(t)
    for source, group in groups.items():
        table = source_records(s, name, source) if source else repository_records(s, name)
        have = None if source else set(table.columns)
        results = validate(table, group, have, from_json=bool(source))
        with _db() as c, c.transaction():
            for t, r in results:
                # a test deleted or run again meanwhile keeps nothing
                c.execute("INSERT INTO dq_result (test, run, version, checked, failed, pass_rate, failing_keys, error) "
                          "SELECT id, %s, %s, %s, %s, %s, %s, %s FROM dq_test WHERE id = %s ON CONFLICT DO NOTHING",
                          (run_id, t["version"], r["checked"], r["failed"], r["pass"], r["keys"], r["error"], t["id"]))


def repository_records(s: SparkSession, name: str) -> DataFrame:
    """The repository's current source records: the accepted ones, and those held now in place of their earlier version."""
    held = s.table(f"lake.quarantine.{name}").where("status = 'open'").drop("status", "resolved_at", "resolved_by")
    staged = s.table(f"lake.staged.{name}")
    cols = [c for c in staged.columns if c in held.columns]
    return staged.join(held.select("source_key").distinct(), "source_key", "left_anti").select(cols).unionByName(held.select(cols))


def source_records(s: SparkSession, name: str, source: str) -> DataFrame:
    """The latest version of each record the source sent, without those its last full upload left out."""
    latest = Window.partitionBy("source_key").orderBy(F.col("received_at").desc(), F.col("kafka_offset").desc())
    raw = s.table(f"lake.raw.{name}").where(F.col("source_system") == source).withColumn("_n", F.row_number().over(latest)).where("_n = 1")
    return raw.join(s.table(f"lake.raw.{name}_absent").select("source_key"), "source_key", "left_anti").select("source_key", "received_at", "record")


def prepared(table: DataFrame, tests: list[dict], from_json: bool) -> DataFrame:
    """The records with one column per test holding what its expectation reads (dq_tests.prepare, the gate's own)."""
    row_tests = [t for t in tests if t["check"] not in dq_tests.TABLE_CHECKS]
    need = sorted({c for t in row_tests for c in dq_tests.columns(t)})
    schema = StructType([StructField("source_key", StringType()), StructField("_at", DoubleType())]
                        + [StructField(dq_tests.key(t), DoubleType() if t["check"] in dq_tests.NUMERIC else StringType()) for t in row_tests])

    def part(chunks):
        for pdf in chunks:
            if from_json:
                recs = [json.loads(r) if r else {} for r in pdf["record"]]
                pdf = pdf[["source_key", "_at"]].assign(**{c: pd.Series([r.get(c) for r in recs], index=pdf.index, dtype="object") for c in need})
            yield pdf[["source_key", "_at"]].assign(**{dq_tests.key(t): dq_tests.prepare(t, pdf) for t in row_tests})

    at = F.unix_micros(F.col("received_at").cast("timestamp")) / F.lit(1e6)
    cols = ["record"] if from_json else [c for c in need if c != "source_key"]
    return table.select("source_key", at.alias("_at"), *cols).mapInPandas(part, schema)


def validate(table: DataFrame, tests: list[dict], have: set | None, from_json: bool) -> list[tuple[dict, dict]]:
    """Each test with its counts: {checked, failed, pass, keys, error}."""
    out, run = [], []
    for t in tests:
        gone = sorted(set(dq_tests.columns(t)) - have) if have is not None else []
        why = dq_tests.problem(t) or (f"no column {', '.join(gone)} in the repository's records" if gone else None)
        if why:
            out.append((t, _result(error=why)))
        else:
            run.append(t)
    if not run:
        return out
    df = prepared(table, run, from_json).persist(StorageLevel.DISK_ONLY)
    try:
        total = df.count()
        ctx = gx.get_context(mode="ephemeral")
        ctx.variables.progress_bars = ProgressBarsConfig(globally=False, metric_calculations=False)
        batch = ctx.data_sources.add_spark("lake").add_dataframe_asset("records").add_batch_definition_whole_dataframe("all") \
            .get_batch(batch_parameters={"dataframe": df})
        suite, by = gx.ExpectationSuite(name="measure"), {}
        for t in run:
            col = "_at" if t["check"] == "fresh" else dq_tests.key(t)
            suite.add_expectation(dq_tests.expectation(t, col, "spark"))
            by[t["id"]] = t
        res = batch.validate(ctx.suites.add(suite), result_format={
            "result_format": "SUMMARY", "partial_unexpected_count": KEYS, "unexpected_index_column_names": ["source_key"]})
        for r in res.results:
            out.append((by[r.expectation_config.meta["repoio_test"]], read(r, total)))
    finally:
        df.unpersist()
    return out


def read(r, total: int) -> dict:
    """One Great Expectations result as counts. A table check passes or fails as a whole."""
    why = dq_tests.raised(r)
    if why:
        return _result(error=why)
    v = r.result or {}
    if "element_count" not in v:
        return _result(total, 0 if r.success else 1, 100.0 if r.success else 0.0)
    checked, failed = v["element_count"] - (v.get("missing_count") or 0), v.get("unexpected_count") or 0
    keys = [x["source_key"] for x in v.get("partial_unexpected_index_list") or []][:KEYS]
    return _result(checked, failed, round(100.0 * (checked - failed) / checked, 3) if checked else None, keys)


def _result(checked: int = 0, failed: int = 0, rate: float | None = None, keys: list | None = None, error: str | None = None) -> dict:
    # one failing record of a million is not 100 %
    return {"checked": checked, "failed": failed, "pass": min(rate, 99.999) if rate is not None and failed else rate, "keys": keys or [], "error": error}
