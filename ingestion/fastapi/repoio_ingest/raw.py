"""Source records as they are (openspec/changes/model-driven-mastering).

Ingest keeps every field under the source's own name; the user maps fields to a model in Data sync. The connector
knows only the record key: C4C's ObjectID, or the column the user picks for a file. Field names seen per source are
recorded in the control plane with one sample value, so Data sync can offer them.
"""
from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Iterable
from dataclasses import dataclass, field

SOURCE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")


@dataclass
class RowError:
    line: int
    source_id: str | None
    field: str | None
    message: str
    message_ar: str


@dataclass
class Records:
    records: dict[str, dict] = field(default_factory=dict)
    errors: list[RowError] = field(default_factory=list)
    fields: dict[str, str] = field(default_factory=dict)  # field → first non-empty sample
    total_rows: int = 0
    key: str = ""


class BadKey(ValueError):
    pass


def key_column(header: list[str], key: str | None) -> int:
    """Where the key column is: the named one, else the first."""
    if not any(h.strip() for h in header):
        raise BadKey("The file has no header row.")
    names = [h.strip() for h in header]
    want = (key or names[0]).strip().lower()
    if want not in [n.lower() for n in names]:
        raise BadKey(f"The file has no column named {key!r}. Columns: {', '.join(n for n in names if n)}.")
    return [n.lower() for n in names].index(want)


def from_rows(rows: Iterable[list[str]], key: str | None = None, limit: int | None = None) -> Records:
    """A table (first row = header) → one record per key, every column kept under its own name. `limit` keeps only the
    first data rows (an optional cap for a test). Rows are taken one at a time: a large file is never held twice."""
    it = iter(rows)
    header = [h.strip() for h in next(it, [])]
    k = key_column(header, key)
    out = Records(key=header[k])
    for row in it:
        if not any(str(c).strip() for c in row):
            continue
        if limit and out.total_rows >= limit:
            break
        out.total_rows += 1
        sid = str(row[k]).strip() if k < len(row) else ""
        if not sid:
            out.errors.append(RowError(out.total_rows + 1, None, header[k], f"The row has no value in the key column {header[k]}.",
                                       f"الصف بدون قيمة في عمود المفتاح {header[k]}."))
            continue
        rec = {h: str(v).strip() for h, v in zip(header, row) if h and str(v).strip()}
        out.records[sid] = rec
        note(out.fields, rec)
    for h in header:
        if h:
            out.fields.setdefault(h, "")
    return out


def note(fields: dict[str, str], rec: dict) -> None:
    for f, v in rec.items():
        if isinstance(v, (dict, list)):
            continue
        if not fields.get(f) and v not in (None, ""):
            fields[f] = str(v)[:200]
        fields.setdefault(f, "")


def envelope(source_system: str, source_id: str, record: dict, batch_id: str, channel: str, received_at: str,
             entity: str) -> dict:
    """The raw.<entity> message: provenance plus an idempotency key (the same record twice gives the same key)."""
    canonical = json.dumps(record, sort_keys=True, ensure_ascii=False)
    return {
        "entity": entity,
        "sourceSystem": source_system,
        "sourceId": source_id,
        "sourceKey": f"{source_system}:{source_id}",
        "idempotencyKey": hashlib.sha256(f"{source_system}:{source_id}:{canonical}".encode()).hexdigest(),
        "batchId": batch_id,
        "channel": channel,
        "receivedAt": received_at,
        "record": record,
    }


def replace_marker(source_system: str, batch_id: str, present_ids: list[str], received_at: str, entity: str) -> dict:
    """The control message after a replace upload: the ids the file holds (openspec/changes/upload-replace)."""
    return {"type": "replace", "entity": entity, "sourceSystem": source_system, "batchId": batch_id,
            "presentIds": list(present_ids), "receivedAt": received_at}


# ---------------------------------------------------------------- control plane (psycopg connection)
def record_fields(conn, domain: str, source_system: str, fields: dict[str, str]) -> None:
    for f, sample in fields.items():
        conn.execute("INSERT INTO source_field (domain, source_system, field, sample) VALUES (%s, %s, %s, %s) "
                     "ON CONFLICT (domain, source_system, field) DO UPDATE SET seen_at = now(), "
                     "sample = coalesce(nullif(EXCLUDED.sample, ''), source_field.sample)",
                     (domain, source_system, f[:200], sample or None))


def start_batch(conn, batch_id: str, domain: str, source_system: str, channel: str, user: str,
                file_name: str | None = None, run_url: str | None = None, status: str = "running") -> None:
    conn.execute("INSERT INTO ingest_batch (id, domain, source_system, channel, file_name, submitted_by, status, run_url) "
                 "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                 (batch_id, domain, source_system, channel, file_name, user, status, run_url))


def finish_batch(conn, batch_id: str, total: int, accepted: int, errors: list[RowError], status: str) -> None:
    conn.execute("UPDATE ingest_batch SET total_rows = %s, accepted_rows = %s, rejected_rows = %s, status = %s, "
                 "finished_at = now() WHERE id = %s", (total, accepted, len(errors), status, batch_id))
    for e in errors[:5000]:
        conn.execute("INSERT INTO ingest_batch_error (batch_id, line, source_id, field, message, message_ar) "
                     "VALUES (%s, %s, %s, %s, %s, %s)", (batch_id, e.line, e.source_id, e.field, e.message, e.message_ar))


def show_progress(conn, batch_id: str, total: int, sent: int) -> None:
    """A large file on its way: how many of its records are sent."""
    conn.execute("UPDATE ingest_batch SET total_rows = %s, accepted_rows = %s WHERE id = %s AND status = 'running'", (total, sent, batch_id))


def fail_lost_uploads(conn) -> int:
    """At the service's start: files it was loading when it stopped (openspec/changes/large-uploads)."""
    return conn.execute("UPDATE ingest_batch SET status = 'failed', finished_at = now(), error = 'The ingest service restarted while "
                        "it loaded this file. Upload it again: records already received are not added twice.' "
                        "WHERE channel = 'upload' AND status IN ('received', 'running')").rowcount


def fail_batch(conn, batch_id: str, error: str) -> None:
    """A run that stopped: failed, with the reason Data jobs shows (openspec/changes/raw-before-repository)."""
    conn.execute("UPDATE ingest_batch SET status = 'failed', finished_at = now(), error = %s WHERE id = %s",
                 ((error or "").strip()[:2000] or None, batch_id))


def add_progress(conn, batch_id: str, total: int, accepted: int, errors: list[RowError]) -> None:
    """A pull page: adds its counts to the running batch."""
    conn.execute("UPDATE ingest_batch SET total_rows = total_rows + %s, accepted_rows = accepted_rows + %s, "
                 "rejected_rows = rejected_rows + %s WHERE id = %s", (total, accepted, len(errors), batch_id))
    for e in errors[:1000]:
        conn.execute("INSERT INTO ingest_batch_error (batch_id, line, source_id, field, message, message_ar) "
                     "VALUES (%s, %s, %s, %s, %s, %s)", (batch_id, e.line, e.source_id, e.field, e.message, e.message_ar))
