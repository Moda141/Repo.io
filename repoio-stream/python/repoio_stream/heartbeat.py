"""The mastering job reports its queries to the control plane (openspec/changes/stream-status), from a thread of its own: a
long merge or maintenance never stops the reports."""
from __future__ import annotations

from datetime import datetime
from datetime import timezone
import json
import re
import threading

from pyspark.sql import SparkSession

from .settings import DB_DSN

EVERY = 20  # seconds
PARTS = ("ingest", "master")


def _offsets(raw) -> dict[str, dict[str, int]]:
    """Kafka offsets as Spark reports them: {topic: {partition: offset}}, as text or already read."""
    if isinstance(raw, str):
        raw = json.loads(raw) if raw.strip().startswith("{") else {}
    return raw or {}


def _between(progress: dict, start: str, end: str) -> int:
    """Records between two offsets of every source."""
    n = 0
    for src in progress.get("sources") or []:
        a, b = _offsets(src.get(start)), _offsets(src.get(end))
        for topic, parts in b.items():
            n += sum(max(0, int(o) - int((a.get(topic) or {}).get(p, 0))) for p, o in parts.items())
    return n


def reading(progress: dict | None) -> dict:
    """What a query's last progress report says; the batch fields only when that batch had records."""
    if not progress:
        return {"looked_at": None, "waiting": 0, "batch_at": None, "records": None, "rate": None}
    # from the offsets, not numInputRows: Spark counts a record again each time a batch is read again
    at, records = progress.get("timestamp"), _between(progress, "startOffset", "endOffset")
    seconds = (progress.get("durationMs") or {}).get("triggerExecution", 0) / 1000
    return {"looked_at": at, "waiting": _between(progress, "endOffset", "latestOffset"), "batch_at": at if records else None,
            "records": records or None, "rate": round(records / seconds, 1) if records and seconds else None}


def _dict(progress) -> dict | None:
    """The progress as Spark's own JSON. Its fields differ by Spark version: 4.0.5 gives the offsets as Python text."""
    raw = getattr(progress, "json", None)
    return json.loads(raw) if raw else progress


def beat(s: SparkSession, conn, started: dict[str, datetime]) -> None:
    now, wait = datetime.now(timezone.utc), {}
    for q in s.streams.active:
        part, _, domain = (q.name or "").partition("-")
        if part not in PARTS:
            continue
        r = reading(_dict(q.lastProgress))
        wait[domain] = wait.get(domain, 0) + r["waiting"]
        conn.execute(
            "INSERT INTO stream_status (domain, part, started_at, beat_at, busy, batch_at, records, rate, looked_at, waiting) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (domain, part) DO UPDATE SET started_at = EXCLUDED.started_at, "
            "beat_at = EXCLUDED.beat_at, busy = EXCLUDED.busy, batch_at = coalesce(EXCLUDED.batch_at, stream_status.batch_at), "
            "records = coalesce(EXCLUDED.records, stream_status.records), rate = coalesce(EXCLUDED.rate, stream_status.rate), "
            "looked_at = coalesce(EXCLUDED.looked_at, stream_status.looked_at), waiting = EXCLUDED.waiting",
            (domain, part, started.setdefault(q.name, now), now, bool(q.status.get("isTriggerActive")), r["batch_at"], r["records"],
             r["rate"], r["looked_at"], r["waiting"]))
    for domain, n in wait.items():
        conn.execute("INSERT INTO stream_waiting (domain, at, waiting) VALUES (%s, to_timestamp(floor(extract(epoch FROM %s::timestamptz) / 300) * 300), %s) "
                     "ON CONFLICT (domain, at) DO UPDATE SET waiting = greatest(stream_waiting.waiting, EXCLUDED.waiting)", (domain, now, n))
    conn.execute("DELETE FROM stream_waiting WHERE at < now() - interval '1 day'")


def start(s: SparkSession) -> None:
    """Reports until the job ends; a control plane that does not answer is tried again at the next report."""
    if not DB_DSN:
        return
    started: dict[str, datetime] = {}
    wake = threading.Event()

    def run() -> None:
        import psycopg
        while True:
            try:
                with psycopg.connect(DB_DSN, autocommit=True, connect_timeout=10) as conn:
                    beat(s, conn, started)
            except Exception as e:  # noqa: BLE001 - reporting never ends the job
                print(f"repoio: stream status not reported: {type(e).__name__}", flush=True)
            wake.wait(EVERY)

    threading.Thread(target=run, name="heartbeat", daemon=True).start()


def error_class(e: BaseException) -> str:
    """The innermost error a message names, or the error's own class: never the text, it can hold record values."""
    named = re.findall(r"\b(?:\w+\.)*(\w+(?:Error|Exception))\b", str(e))
    return named[-1] if named else type(e).__name__


def failed(s: SparkSession, e: BaseException) -> None:
    """The job ends on an error: kept with the queries that stopped."""
    if not DB_DSN:
        return
    import psycopg
    running = {q.name for q in s.streams.active}
    with psycopg.connect(DB_DSN, autocommit=True, connect_timeout=10) as conn:
        for domain, part in conn.execute("SELECT domain, part FROM stream_status").fetchall():
            if f"{part}-{domain}" not in running:
                conn.execute("UPDATE stream_status SET error = %s, error_at = now(), busy = false "
                             "WHERE domain = %s AND part = %s", (error_class(e), domain, part))
