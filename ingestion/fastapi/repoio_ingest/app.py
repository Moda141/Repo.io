"""FastAPI push ingest (openspec/changes/lakehouse-foundation)."""
from __future__ import annotations

import json
import logging
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager, nullcontext
from datetime import datetime, timezone

import httpx
import psycopg
from confluent_kafka import KafkaException, Producer
from fastapi import Depends, FastAPI, File, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from .files import TooLarge, UnreadableFile, rows_of, unpacked
from .publish import LARGEST, Sender, Stuck, allow_size
from .raw import (SOURCE, BadKey, Records, RowError, envelope, fail_batch, fail_lost_uploads, finish_batch, from_rows, key_column,
                  note, record_fields, replace_marker, show_progress, start_batch)

SERVICE_URL = os.environ.get("REPOIO_SERVICE_URL", "http://repoio-service:8585")
KAFKA = os.environ.get("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
DB = os.environ.get("REPOIO_DB_DSN", "")
MB = 1024 * 1024
MAX_BYTES = int(os.environ.get("REPOIO_INGEST_MAX_BYTES", str(100 * MB)))
MAX_UNPACKED = int(os.environ.get("REPOIO_INGEST_MAX_UNPACKED", str(500 * MB)))  # a gzipped file, once unpacked
PROGRESS_EVERY = 10_000
UPLOAD_ROLES = {"ADMIN", "STEWARD"}
DOMAINS = ["customer", "vendor", "product", "employee"]  # ADR-0029

log = logging.getLogger("repoio.ingest")
LOADS = ThreadPoolExecutor(max_workers=1, thread_name_prefix="upload")  # one file at a time bounds the memory


@asynccontextmanager
async def lifespan(_: FastAPI):
    if DB:
        try:
            with psycopg.connect(DB, autocommit=True, connect_timeout=5) as conn:
                fail_lost_uploads(conn)
        except psycopg.Error as e:  # the control plane comes up later: the batches keep saying they run
            log.warning("lost uploads not marked: %s", e)
    yield


app = FastAPI(title="Repo.io push ingest", version="0.4.0", root_path="", lifespan=lifespan)
_producer: Producer | None = None


def producer() -> Producer:
    global _producer
    if _producer is None:
        _producer = Producer({"bootstrap.servers": KAFKA, "enable.idempotence": True, "acks": "all",
                              "linger.ms": 50, "compression.type": "zstd", "message.max.bytes": LARGEST})
    return _producer


def problem(status: int, code: str, detail: str, errors: list | None = None) -> JSONResponse:
    body = {"type": "about:blank", "title": code.replace("_", " "), "status": status, "detail": detail, "code": code}
    if errors:
        body["errors"] = errors
    return JSONResponse(body, status_code=status, media_type="application/problem+json")


class Problem(Exception):
    def __init__(self, status: int, code: str, detail: str):
        self.status, self.code, self.detail = status, code, detail


@app.exception_handler(Problem)
async def _problem(_: Request, e: Problem):
    return problem(e.status, e.code, e.detail)


async def current_user(request: Request) -> dict:
    """The Repo.io session decides who may upload: the cookie is checked by repoio-service (ADR-0026)."""
    cookie = request.headers.get("cookie", "")
    async with httpx.AsyncClient(timeout=10) as c:
        r = await c.get(f"{SERVICE_URL}/api/v1/auth/me", headers={"cookie": cookie})
    if r.status_code != 200:
        raise Problem(401, "not_signed_in", "Sign in first.")
    me = r.json()
    if me.get("mustChangePassword") and not me.get("changeLaterAllowed"):
        raise Problem(403, "password_change_required", "Change your password before you continue.")
    if not UPLOAD_ROLES.intersection(me.get("roles", [])):
        raise Problem(403, "not_allowed", "Uploading source data needs the STEWARD or ADMIN role.")
    return me


@app.get("/ingest/health")
def health():
    return {"status": "ok"}


def _publish(recs: Records, batch_id: str, channel: str, source_system: str, file_name: str | None, user: str,
             domain: str, replace: bool = False, begun: bool = False) -> dict:
    """Records as they are → raw.<domain>; the batch, its rejected rows and the source's field names → control plane.
    begun: the batch is already recorded (a file loaded after the answer)."""
    now = datetime.now(timezone.utc).isoformat()
    topic, out, failure = f"raw.{domain}", Sender(producer()), None
    with psycopg.connect(DB, autocommit=True) if DB else nullcontext() as conn:
        if conn and not begun:
            start_batch(conn, batch_id, domain, source_system, channel, user, file_name)
        try:
            for n, (sid, rec) in enumerate(recs.records.items(), start=1):
                msg = envelope(source_system, sid, rec, batch_id, channel, now, domain)
                out.send(topic, msg["sourceKey"], json.dumps(msg, ensure_ascii=False).encode())
                if conn and n % PROGRESS_EVERY == 0:
                    show_progress(conn, batch_id, recs.total_rows, out.accepted)
            out.drain()
            if out.errors:
                failure = f"The event bus did not accept {len(out.errors)} of {len(recs.records)} records: {out.errors[0]}"
            elif replace:
                # openspec/changes/upload-replace: after the records, the list of ids this file holds; the stream marks the
                # source's other records absent (kept in raw, their golden records Absent, never deleted)
                ids = json.dumps(replace_marker(source_system, batch_id, sorted(recs.records), now, domain), ensure_ascii=False).encode()
                allow_size(KAFKA, topic, len(ids))
                out.send(topic, f"{source_system}:__replace__", ids)
                out.drain()
                if out.errors:
                    failure = f"The records are in, but the list that replaces the previous batch was not accepted: {out.errors[0]}"
        except (Stuck, KafkaException) as e:
            failure = str(e)
        if conn:
            finish_batch(conn, batch_id, recs.total_rows, out.accepted if failure else len(recs.records), recs.errors, "failed" if failure else "published")
            if failure:
                fail_batch(conn, batch_id, f"{failure} Upload it again: records already received are not added twice.")
            else:
                record_fields(conn, domain, source_system, recs.fields)
    if failure:
        raise Problem(503, "kafka_unavailable", failure)
    return {"batchId": batch_id, "sourceSystem": source_system, "keyField": recs.key, "totalRows": recs.total_rows,
            "replace": replace,
            "records": len(recs.records), "rejectedRows": len(recs.errors), "fields": sorted(recs.fields),
            "errors": [e.__dict__ | {"messageAr": e.message_ar} for e in recs.errors[:200]], "status": "published"}


def _check(domain: str, source: str) -> None:
    if domain not in DOMAINS:
        raise Problem(404, "unknown_domain", f"Unknown domain: {domain}")
    if not SOURCE.match(source):
        raise Problem(400, "bad_source", "Name the source with lowercase letters, digits, - or _ (for example excel or c4c).")
    # No repository is needed: the source lands in raw as it is and shows in Tables; golden records come only once a
    # repository's model is published and a flow maps the source (openspec/changes/raw-before-repository).


@app.post("/ingest/v1/{domain}/files")
async def upload_file(domain: str, source: str = "excel", key: str | None = None, limit: int | None = None,
                      replace: bool = False, background: bool = False, file: UploadFile = File(...), me: dict = Depends(current_user)):
    """A sheet (.xlsx/.csv, or a CSV gzipped) as it is: every column kept under its own name. `key` names the column that
    identifies a record (default: the first column); `source` names the source system (default excel); `limit`, optional,
    keeps only the first rows. `replace`: the file is the whole source — records of this source not in it are marked absent
    (openspec/changes/upload-replace); not with `limit`, since a sample is not the whole source. `background`: answers 202
    with the batch once the file is received and loads it after (openspec/changes/large-uploads)."""
    if limit is not None and limit < 0:
        raise Problem(400, "bad_limit", "The number of records cannot be negative.")
    if replace and limit:
        raise Problem(400, "replace_with_limit", "Replace needs the whole file, not only its first rows.")
    _check(domain, source)
    if (file.size or 0) > MAX_BYTES:
        raise Problem(413, "file_too_large", f"The file is {file.size / MB:.0f} MB; the largest is {MAX_BYTES // MB} MB. Split it in parts.")
    name = file.filename or ""
    held = await run_in_threadpool(_receive, file.file, name, key)
    batch_id, user = str(uuid.uuid4()), me["user"]["username"]
    if not background or not DB:
        return await run_in_threadpool(_load, held, name, key, limit, batch_id, source, user, domain, replace)
    with psycopg.connect(DB, autocommit=True) as conn:
        start_batch(conn, batch_id, domain, source, "upload", user, name)
    LOADS.submit(_load_later, held, name, key, limit, batch_id, source, user, domain, replace)
    return JSONResponse({"batchId": batch_id, "sourceSystem": source, "status": "running"}, status_code=202)


def _receive(source, name: str, key: str | None):
    """The file on disk, its header and key column checked, so a wrong file is refused at once."""
    try:
        held = unpacked(source, MAX_UNPACKED)
    except TooLarge as e:
        raise Problem(413, "file_too_large", f"The file holds more than {MAX_UNPACKED // MB} MB of data. Split it in parts.") from e
    except UnreadableFile as e:
        raise Problem(400, "bad_file", str(e)) from e
    try:
        key_column(next(rows_of(held, name), []), key)
        return held
    except (UnreadableFile, BadKey) as e:
        held.close()
        raise Problem(400, "bad_file", str(e)) from e


def _load(held, name: str, key: str | None, limit: int | None, batch_id: str, source: str, user: str, domain: str, replace: bool,
          begun: bool = False) -> dict:
    with held:
        try:
            recs = from_rows(rows_of(held, name), key, limit or None)
        except (UnreadableFile, BadKey) as e:
            raise Problem(400, "bad_file", str(e)) from e
    return _publish(recs, batch_id, "upload", source, name, user, domain, replace, begun)


def _load_later(*args) -> None:
    """After the answer: what goes wrong is on the batch, where Data jobs shows it."""
    batch_id = args[4]
    try:
        _load(*args, begun=True)
    except Exception as e:  # noqa: BLE001 — nobody waits for this thread
        log.exception("upload %s failed", batch_id)
        with psycopg.connect(DB, autocommit=True) as conn:
            row = conn.execute("SELECT status FROM ingest_batch WHERE id = %s", (batch_id,)).fetchone()
            if row and row[0] != "failed":  # _publish has not said why
                fail_batch(conn, batch_id, e.detail if isinstance(e, Problem) else f"The file could not be loaded: {type(e).__name__}")


@app.post("/ingest/v1/{domain}/records")
async def push_records(domain: str, request: Request, me: dict = Depends(current_user)):
    """JSON body: {"sourceSystem": "...", "records": [{"sourceId": "...", ...any fields}]} — kept as they are."""
    body = await request.json()
    records = body.get("records") if isinstance(body, dict) else None
    if not isinstance(records, list) or not records:
        raise Problem(400, "records_required", "Send {\"sourceSystem\": ..., \"records\": [...]}")
    source = str(body.get("sourceSystem") or "api")
    _check(domain, source)
    recs = Records(total_rows=len(records), key="sourceId")
    for i, r in enumerate(records, start=1):
        sid = str(r.get("sourceId") or "").strip() if isinstance(r, dict) else ""
        if not sid:
            recs.errors.append(RowError(i, None, "sourceId", "Each record needs a sourceId.", "كل سجل يحتاج رقم المصدر."))
            continue
        rec = {k: v for k, v in r.items() if k != "sourceId"}
        recs.records[sid] = rec
        note(recs.fields, rec)
    return await run_in_threadpool(_publish, recs, str(uuid.uuid4()), "records", source, None, me["user"]["username"], domain)


@app.get("/ingest/v1/batches")
async def batches(me: dict = Depends(current_user)):
    with psycopg.connect(DB) as conn:
        cur = conn.execute("SELECT id, domain, source_system, channel, file_name, submitted_by, submitted_at, "
                           "total_rows, accepted_rows, rejected_rows, status, run_url, finished_at, error FROM ingest_batch "
                           "ORDER BY submitted_at DESC LIMIT 200")
        cols = [d.name for d in cur.description]
        return [_json(dict(zip(cols, r))) for r in cur.fetchall()]


@app.get("/ingest/v1/batches/{batch_id}")
async def batch(batch_id: uuid.UUID, me: dict = Depends(current_user)):
    """One batch: a large file on its way shows how many of its records are sent."""
    with psycopg.connect(DB) as conn:
        r = conn.execute("SELECT id, domain, source_system, file_name, total_rows, accepted_rows, rejected_rows, status, error "
                         "FROM ingest_batch WHERE id = %s", (str(batch_id),)).fetchone()
    if r is None:
        raise Problem(404, "no_batch", "No such batch.")
    return dict(zip(["batchId", "domain", "sourceSystem", "fileName", "totalRows", "records", "rejectedRows", "status", "error"],
                    [str(r[0]), *r[1:]]))


@app.get("/ingest/v1/batches/{batch_id}/errors")
async def batch_errors(batch_id: uuid.UUID, me: dict = Depends(current_user)):
    with psycopg.connect(DB) as conn:
        cur = conn.execute("SELECT line, source_id, field, message, message_ar FROM ingest_batch_error "
                           "WHERE batch_id = %s ORDER BY line LIMIT 5000", (str(batch_id),))
        return [dict(zip(["line", "sourceId", "field", "message", "messageAr"], r)) for r in cur.fetchall()]


def _json(d: dict) -> dict:
    return {k: (v.isoformat() if hasattr(v, "isoformat") else str(v) if isinstance(v, uuid.UUID) else v) for k, v in d.items()}
