"""What the job reports about its queries (openspec/changes/stream-status)."""
from pyspark.sql.streaming.listener import StreamingQueryProgress

from repoio_stream.heartbeat import _dict, error_class, reading

BATCH = {"timestamp": "2026-12-23T10:00:00.000Z", "numInputRows": 900, "durationMs": {"triggerExecution": 20000},
         "sources": [{"startOffset": '{"raw.customer":{"0":100,"1":50}}', "endOffset": '{"raw.customer":{"0":300,"1":150}}',
                      "latestOffset": '{"raw.customer":{"0":1000,"1":150}}'}]}


def test_a_batch_read_from_its_offsets():
    assert reading(BATCH) == {"looked_at": BATCH["timestamp"], "waiting": 700, "batch_at": BATCH["timestamp"], "records": 300, "rate": 15.0}


def test_the_first_batch_has_no_start():
    first = {**BATCH, "sources": [{**BATCH["sources"][0], "startOffset": None}]}
    assert reading(first)["records"] == 450


def test_an_idle_query_keeps_its_last_batch():
    idle = {**BATCH, "sources": [{**BATCH["sources"][0], "startOffset": BATCH["sources"][0]["latestOffset"], "endOffset": BATCH["sources"][0]["latestOffset"]}]}
    r = reading(idle)
    assert (r["waiting"], r["batch_at"], r["records"], r["rate"]) == (0, None, None, None)
    assert reading(None)["looked_at"] is None


def test_the_progress_as_spark_gives_it():
    offsets = [{"raw.customer": {"0": n}} for n in (100, 300, 1000)]
    given = {"id": "7a1d2c1e-0000-4000-8000-000000000001", "runId": "7a1d2c1e-0000-4000-8000-000000000002", "name": "ingest-customer",
             "timestamp": BATCH["timestamp"], "batchId": 3, "batchDuration": 20000, "durationMs": {"triggerExecution": 20000},
             "stateOperators": [], "sink": {"description": "foreachBatch", "numOutputRows": -1},
             "sources": [{"description": "kafka", "startOffset": offsets[0], "endOffset": offsets[1], "latestOffset": offsets[2],
                          "numInputRows": 200, "inputRowsPerSecond": 10.0, "processedRowsPerSecond": 10.0}],
             "numInputRows": 200, "inputRowsPerSecond": 10.0, "processedRowsPerSecond": 10.0}
    r = reading(_dict(StreamingQueryProgress.fromJson(given)))
    assert (r["records"], r["waiting"], r["rate"]) == (200, 700, 10.0)
    assert _dict(None) is None


def test_an_error_is_its_class_never_its_text():
    assert error_class(RuntimeError("[X] Traceback: psycopg.errors.ValueError: name 'منى' 0100")) == "ValueError"
    assert error_class(KeyError("mona")) == "KeyError"
