"""FastAPI push ingest (openspec/changes/lakehouse-foundation)."""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone

import httpx
import psycopg
from confluent_kafka import Producer
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from .files import UnreadableFile, read_table
from .raw import (SOURCE, BadKey, Records, RowError, envelope, fail_batch, finish_batch, from_rows, note, record_fields,
                  replace_marker, start_batch)

SERVICE_URL = os.environ.get("REPOIO_SERVICE_URL", "http://repoio-service:8585")
KAFKA = os.environ.get("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
DB = os.environ.get("REPOIO_DB_DSN", "")
MAX_BYTES = int(os.environ.get("REPOIO_INGEST_MAX_BYTES", str(100 * 1024 * 1024)))
UPLOAD_ROLES = {"ADMIN", "STEWARD"}
DOMAINS = ["customer", "vendor", "product", "employee"]  # ADR-0029

app = FastAPI(title="Repo.io push ingest", version="0.3.0", root_path="")
_producer: Producer | None = None


def producer() -> Producer:
    global _producer
    if _producer is None:
        _producer = Producer({"bootstrap.servers": KAFKA, "enable.idempotence": True, "acks": "all",
                              "linger.ms": 50, "compression.type": "zstd"})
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
    if not UPLOAD_ROLES.intersection(me.get("roles", [])):
        raise Problem(403, "not_allowed", "Uploading source data needs the STEWARD or ADMIN role.")
    return me


@app.get("/ingest/health")
def health():
    return {"status": "ok"}


def _publish(recs: Records, batch_id: str, channel: str, source_system: str, file_name: str | None, user: str,
             domain: str, replace: bool = False) -> dict:
    """Records as they are → raw.<domain>; the batch, its rejected rows and the source's field names → control plane."""
    now = datetime.now(timezone.utc).isoformat()
    p = producer()
    failures: list[str] = []
    for sid, rec in recs.records.items():
        msg = envelope(source_system, sid, rec, batch_id, channel, now, domain)
        p.produce(f"raw.{domain}", key=msg["sourceKey"].encode(), value=json.dumps(msg, ensure_ascii=False).encode(),
                  on_delivery=lambda err, _m: failures.append(str(err)) if err else None)
        p.poll(0)
    if replace:
        # openspec/changes/upload-replace: after the records, the list of ids this file holds; the stream marks the
        # source's other records absent (kept in raw, their golden records Absent, never deleted)
        msg = replace_marker(source_system, batch_id, sorted(recs.records), now, domain)
        p.produce(f"raw.{domain}", key=f"{source_system}:__replace__".encode(), value=json.dumps(msg, ensure_ascii=False).encode(),
                  on_delivery=lambda err, _m: failures.append(str(err)) if err else None)
    p.flush(30)
    status = "failed" if failures else "published"
    accepted = 0 if failures else len(recs.records)
    if DB:
        with psycopg.connect(DB, autocommit=True) as conn:
            start_batch(conn, batch_id, domain, source_system, channel, user, file_name, status="received")
            finish_batch(conn, batch_id, recs.total_rows, accepted, recs.errors, status)
            if failures:
                fail_batch(conn, batch_id, f"The event bus did not accept {len(failures)} records: {failures[0]}")
            else:
                record_fields(conn, domain, source_system, recs.fields)
    if failures:
        raise Problem(503, "kafka_unavailable", "The event bus did not accept the records; nothing was published.")
    return {"batchId": batch_id, "sourceSystem": source_system, "keyField": recs.key, "totalRows": recs.total_rows,
            "replace": replace,
            "records": len(recs.records), "rejectedRows": len(recs.errors), "fields": sorted(recs.fields),
            "errors": [e.__dict__ | {"messageAr": e.message_ar} for e in recs.errors[:200]], "status": status}


def _check(domain: str, source: str) -> None:
    if domain not in DOMAINS:
        raise Problem(404, "unknown_domain", f"Unknown domain: {domain}")
    if not SOURCE.match(source):
        raise Problem(400, "bad_source", "Name the source with lowercase letters, digits, - or _ (for example excel or c4c).")
    # No repository is needed: the source lands in raw as it is and shows in Tables; golden records come only once a
    # repository's model is published and a flow maps the source (openspec/changes/raw-before-repository).


@app.post("/ingest/v1/{domain}/files")
async def upload_file(domain: str, source: str = "excel", key: str | None = None, limit: int | None = None,
                      replace: bool = False, file: UploadFile = File(...), me: dict = Depends(current_user)):
    """A sheet (.xlsx/.csv) as it is: every column kept under its own name. `key` names the column that identifies a
record (default: the first column); `source` names the source system (default excel); `limit`, optional, keeps
    only the first rows. `replace`: the file is the whole source — records of this source not in it are marked absent
    (openspec/changes/upload-replace); not with `limit`, since a sample is not the whole source."""
    if limit is not None and limit < 0:
        raise Problem(400, "bad_limit", "The number of records cannot be negative.")
    if replace and limit:
        raise Problem(400, "replace_with_limit", "Replace needs the whole file, not only its first rows.")
    _check(domain, source)
    content = await file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise Problem(413, "file_too_large", f"The file is larger than {MAX_BYTES // (1024 * 1024)} MB.")
    try:
        recs = from_rows(read_table(content, file.filename or ""), key, limit or None)
    except (UnreadableFile, BadKey) as e:
        raise Problem(400, "bad_file", str(e)) from e
    return _publish(recs, str(uuid.uuid4()), "upload", source, file.filename, me["user"]["username"], domain, replace)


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
    return _publish(recs, str(uuid.uuid4()), "records", source, None, me["user"]["username"], domain)


@app.get("/ingest/v1/batches")
async def batches(me: dict = Depends(current_user)):
    with psycopg.connect(DB) as conn:
        cur = conn.execute("SELECT id, domain, source_system, channel, file_name, submitted_by, submitted_at, "
                           "total_rows, accepted_rows, rejected_rows, status, run_url, finished_at, error FROM ingest_batch "
                           "ORDER BY submitted_at DESC LIMIT 200")
        cols = [d.name for d in cur.description]
        return [_json(dict(zip(cols, r))) for r in cur.fetchall()]


@app.get("/ingest/v1/batches/{batch_id}/errors")
async def batch_errors(batch_id: uuid.UUID, me: dict = Depends(current_user)):
    with psycopg.connect(DB) as conn:
        cur = conn.execute("SELECT line, source_id, field, message, message_ar FROM ingest_batch_error "
                           "WHERE batch_id = %s ORDER BY line LIMIT 5000", (str(batch_id),))
        return [dict(zip(["line", "sourceId", "field", "message", "messageAr"], r)) for r in cur.fetchall()]


def _json(d: dict) -> dict:
    return {k: (v.isoformat() if hasattr(v, "isoformat") else str(v) if isinstance(v, uuid.UUID) else v) for k, v in d.items()}
