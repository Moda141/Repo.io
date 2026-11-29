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
from .mapping import MissingColumns, Mapped, envelope, load_mapping, map_rows

SERVICE_URL = os.environ.get("REPOIO_SERVICE_URL", "http://repoio-service:8585")
KAFKA = os.environ.get("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
DB = os.environ.get("REPOIO_DB_DSN", "")
MAX_BYTES = int(os.environ.get("REPOIO_INGEST_MAX_BYTES", str(100 * 1024 * 1024)))
UPLOAD_ROLES = {"ADMIN", "STEWARD"}
TOPIC = "raw.customer"

app = FastAPI(title="Repo.io push ingest", version="0.2.0", root_path="")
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


def _publish(mapped: Mapped, batch_id: str, channel: str, source_system: str, file_name: str | None, user: str) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    p = producer()
    failures: list[str] = []
    for sid, rec in mapped.records.items():
        msg = envelope(source_system, sid, rec, batch_id, channel, now)
        p.produce(TOPIC, key=msg["sourceKey"].encode(), value=json.dumps(msg, ensure_ascii=False).encode(),
                  on_delivery=lambda err, _m: failures.append(str(err)) if err else None)
        p.poll(0)
    p.flush(30)
    status = "failed" if failures else "published"
    accepted = 0 if failures else len(mapped.records)
    if DB:
        with psycopg.connect(DB, autocommit=True) as conn:
            conn.execute(
                "INSERT INTO ingest_batch (id, domain, source_system, channel, file_name, submitted_by, total_rows, "
                "accepted_rows, rejected_rows, status) VALUES (%s, 'customer', %s, %s, %s, %s, %s, %s, %s, %s)",
                (batch_id, source_system, channel, file_name, user, mapped.total_rows, accepted, len(mapped.errors), status))
            for e in mapped.errors[:5000]:
                conn.execute("INSERT INTO ingest_batch_error (batch_id, line, source_id, field, message, message_ar) "
                             "VALUES (%s, %s, %s, %s, %s, %s)",
                             (batch_id, e.line, e.source_id, e.field, e.message, e.message_ar))
    if failures:
        raise Problem(503, "kafka_unavailable", "The event bus did not accept the records; nothing was published.")
    return {"batchId": batch_id, "sourceSystem": source_system, "totalRows": mapped.total_rows,
            "accounts": len(mapped.records), "rejectedRows": len(mapped.errors),
            "errors": [e.__dict__ | {"messageAr": e.message_ar} for e in mapped.errors[:200]], "status": status}


@app.post("/ingest/v1/customer/files")
async def upload_customer_file(file: UploadFile = File(...), me: dict = Depends(current_user)):
    content = await file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise Problem(413, "file_too_large", f"The file is larger than {MAX_BYTES // (1024 * 1024)} MB.")
    try:
        rows = read_table(content, file.filename or "")
        mapping = load_mapping("c4c_customer")
        mapped = map_rows(rows, mapping)
    except (UnreadableFile, MissingColumns) as e:
        raise Problem(400, "bad_file", str(e)) from e
    return _publish(mapped, str(uuid.uuid4()), "upload", mapping["source_system"], file.filename, me["user"]["username"])


@app.post("/ingest/v1/customer/records")
async def push_customer_records(request: Request, me: dict = Depends(current_user)):
    """JSON body: {"sourceSystem": "c4c", "records": [{"sourceId": "...", ...customer fields}]}"""
    body = await request.json()
    records = body.get("records") if isinstance(body, dict) else None
    if not isinstance(records, list) or not records:
        raise Problem(400, "records_required", "Send {\"sourceSystem\": ..., \"records\": [...]}")
    source = str(body.get("sourceSystem") or "c4c")
    mapped = Mapped(total_rows=len(records))
    from .mapping import RowError
    for i, r in enumerate(records, start=1):
        sid = str(r.get("sourceId") or "").strip() if isinstance(r, dict) else ""
        if not sid or not r.get("name"):
            mapped.errors.append(RowError(i, sid or None, "sourceId" if not sid else "name",
                                          "Each record needs sourceId and name.", "كل سجل يحتاج رقم المصدر والاسم."))
            continue
        mapped.records[sid] = {k: v for k, v in r.items() if k != "sourceId"}
    return _publish(mapped, str(uuid.uuid4()), "records", source, None, me["user"]["username"])


@app.get("/ingest/v1/batches")
async def batches(me: dict = Depends(current_user)):
    with psycopg.connect(DB) as conn:
        cur = conn.execute("SELECT id, domain, source_system, channel, file_name, submitted_by, submitted_at, "
                           "total_rows, accepted_rows, rejected_rows, status FROM ingest_batch "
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
