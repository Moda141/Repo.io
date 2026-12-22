"""Keeps the golden records' index in step (openspec/changes/global-search): follows changes.<domain>, reads those records from
Iceberg through Trino and writes them; builds a domain's index again when its model changes, when the counts differ and
once a day. Reads the lake, writes OpenSearch and its own state in Postgres, never a golden table."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import os
import time

import httpx
import psycopg

from . import search_index as X

ENV = os.environ.get
SEARCH, TRINO, DSN = ENV("REPOIO_SEARCH_URL", "http://opensearch:9200").rstrip("/"), ENV("REPOIO_TRINO_HTTP", "http://trino:8080").rstrip("/"), ENV("REPOIO_DB_DSN", "")
KAFKA = ENV("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
DOMAINS = [d.strip() for d in ENV("REPOIO_DOMAINS", "customer,vendor,product,employee").split(",") if d.strip()]
BULK, KEYS = 2000, 500
CHECK_SECONDS, DAY = float(ENV("REPOIO_SEARCH_CHECK_SECONDS", "60")), timedelta(hours=24)


def log(text: str) -> None:
    print(f"repoio-search: {text}", flush=True)


class Trino:
    """Trino's statement protocol: pages of rows, so a table of any size is read without holding it."""

    def __init__(self, http: httpx.Client):
        self.http = http

    def pages(self, sql: str):
        r = self.http.post(f"{TRINO}/v1/statement", content=sql.encode(), headers={"X-Trino-User": "repoio-search", "X-Trino-Catalog": "lake"})
        while True:
            r.raise_for_status()
            b = r.json()
            if b.get("error"):
                raise RuntimeError(f"Trino: {b['error'].get('errorName')}: {str(b['error'].get('message'))[:300]}")
            if b.get("data"):
                yield b["data"]
            if not b.get("nextUri"):
                return
            r = self.http.get(b["nextUri"])

    def rows(self, sql: str) -> list:
        return [x for p in self.pages(sql) for x in p]


class Index:
    """One domain's index behind the alias golden-<domain>."""

    def __init__(self, http: httpx.Client, domain: str):
        self.http, self.domain, self.alias = http, domain, f"golden-{domain}"

    def _call(self, method: str, path: str, **kw) -> dict:
        r = self.http.request(method, f"{SEARCH}/{path}", **kw)
        if r.status_code >= 400:
            raise RuntimeError(f"OpenSearch: {r.status_code} {r.text[:300]}")
        return r.json() if r.content else {}

    def exists(self) -> bool:
        return self.http.head(f"{SEARCH}/_alias/{self.alias}").status_code == 200

    def create(self) -> str:
        name = f"{self.alias}-{datetime.now(timezone.utc):%Y%m%d%H%M%S}"
        self._call("PUT", name, json={"settings": X.SETTINGS, "mappings": X.MAPPING})
        return name

    def write(self, docs, index: str | None = None) -> int:
        """Documents by the record's version: an older read never replaces a newer one."""
        lines = []
        for mid, version, doc in docs:
            head = {"_id": mid, "version": version, "version_type": "external_gte"}
            lines += [json.dumps({"index" if doc else "delete": head})] + ([json.dumps(doc, ensure_ascii=False)] if doc else [])
        if not lines:
            return 0
        out = self._call("POST", f"{index or self.alias}/_bulk", content=("\n".join(lines) + "\n").encode(), headers={"Content-Type": "application/x-ndjson"})
        bad = [x for i in out.get("items", []) for x in i.values() if x.get("status", 200) >= 400 and x["status"] not in (404, 409)]
        if bad:
            raise RuntimeError(f"OpenSearch refused {len(bad)} documents: {str(bad[0].get('error'))[:300]}")
        return len(docs)

    def count(self) -> int:
        self._call("POST", f"{self.alias}/_refresh")
        return self._call("GET", f"{self.alias}/_count")["count"]

    def swap(self, name: str) -> None:
        old = [i for i in self._call("GET", f"{self.alias}-*") if i != name]
        self._call("POST", "_aliases", json={"actions": [{"add": {"index": name, "alias": self.alias}}] + [{"remove_index": {"index": i}} for i in old]})

    def drop(self, name: str) -> None:
        self.http.delete(f"{SEARCH}/{name}")


def models(conn) -> dict[str, tuple[str, dict]]:
    """domain → (stamp, columns) of each domain with a published model."""
    rows = conn.execute("SELECT r.domain, m.id::text || ':' || coalesce(m.published_at::text, ''), m.attributes FROM repository r JOIN data_model m ON m.id = r.model_id "
                        "WHERE m.status = 'published' AND r.status = 'active'").fetchall()
    return {d: (stamp, X.fields([a for a in attrs if isinstance(a, dict)])) for d, stamp, attrs in rows if d in DOMAINS}


def save(conn, domain: str, **kw) -> None:
    cols = list(kw)
    conn.execute(f"INSERT INTO search_index (domain, {', '.join(cols)}) VALUES (%s{', %s' * len(cols)}) ON CONFLICT (domain) DO UPDATE SET "
                 + ", ".join(f"{c} = EXCLUDED.{c}" for c in cols) + ", updated_at = now()", (domain, *kw.values()))


def build(conn, trino: Trino, index: Index, stamp: str, f: dict) -> int:
    """A new index from the golden table, taken into use when it is complete. Changes made meanwhile are read again."""
    t0, started, n = time.monotonic(), datetime.now(timezone.utc) - timedelta(minutes=1), 0
    name = index.create()
    try:
        batch: list = []
        for page in trino.pages(X.select(index.domain, f)):
            batch += [d for d in (X.document(r, f) for r in page) if d[2]]
            while len(batch) >= BULK:
                n += index.write(batch[:BULK], name)
                batch = batch[BULK:]
        n += index.write(batch, name)
        since = started.strftime("%Y-%m-%d %H:%M:%S")
        late = [X.document(r, f) for r in trino.rows(X.select(index.domain, f, f"changed_at >= TIMESTAMP '{since} UTC'"))]
        for i in range(0, len(late), BULK):
            index.write(late[i:i + BULK], name)
        index.swap(name)
    except Exception:
        index.drop(name)
        raise
    save(conn, index.domain, stamp=stamp, documents=index.count(), built_at=started, synced_at=datetime.now(timezone.utc), error=None)
    log(f"{index.domain}: {n} golden records indexed in {time.monotonic() - t0:.0f}s")
    return n


def follow(conn, trino: Trino, index: Index, f: dict, ids: list[str]) -> None:
    """The records of some change events as they are now."""
    ids = sorted({i for i in ids if X.re.fullmatch(r"GR-[A-Z]-\d+", i or "")})
    for i in range(0, len(ids), KEYS):
        part = ", ".join(f"'{x}'" for x in ids[i:i + KEYS])
        index.write([X.document(r, f) for r in trino.rows(X.select(index.domain, f, f"master_id IN ({part})"))])
    if ids:
        save(conn, index.domain, synced_at=datetime.now(timezone.utc))


def due(conn, trino: Trino, index: Index, stamp: str) -> bool:
    """Whether the index is built again: none yet, another model, a day old, or not the golden table's count twice running."""
    row = conn.execute("SELECT stamp, built_at FROM search_index WHERE domain = %s", (index.domain,)).fetchone()
    if not row or row[0] != stamp or not row[1] or datetime.now(timezone.utc) - row[1] > DAY or not index.exists():
        return True
    have, want = index.count(), trino.rows(f"SELECT count(*) FROM golden.{index.domain} WHERE merged_into IS NULL")[0][0]
    save(conn, index.domain, documents=have)
    off, OFF[index.domain] = OFF.get(index.domain), have != want
    return bool(off and have != want)


def happened(value: bytes | None) -> datetime:
    """When a change event was made; one that does not say is taken as new."""
    try:
        at = datetime.fromisoformat(json.loads(value or b"{}")["at"])
        return at if at.tzinfo else at.replace(tzinfo=timezone.utc)
    except (KeyError, TypeError, ValueError):
        return datetime.max.replace(tzinfo=timezone.utc)


OFF: dict[str, bool] = {}


def main() -> None:
    from confluent_kafka import Consumer
    consumer = Consumer({"bootstrap.servers": KAFKA, "group.id": "repoio-search", "auto.offset.reset": "earliest", "enable.auto.commit": False,
                         "topic.metadata.refresh.interval.ms": 30000, "allow.auto.create.topics": False})
    consumer.subscribe([f"changes.{d}" for d in DOMAINS])
    http = httpx.Client(timeout=120, trust_env=False)
    trino, idx, checked, current = Trino(http), {d: Index(http, d) for d in DOMAINS}, 0.0, {}
    log(f"started for {', '.join(DOMAINS)}")
    while True:
        try:
            with psycopg.connect(DSN, autocommit=True) as conn:
                while True:
                    if time.monotonic() - checked >= CHECK_SECONDS or not checked:
                        checked = time.monotonic()
                        found = models(conn)
                        for d, (stamp, f) in found.items():
                            if not f["name"]:
                                current.pop(d, None)
                                save(conn, d, error="the model has no name that may be searched")
                                continue
                            try:
                                if due(conn, trino, idx[d], stamp):
                                    build(conn, trino, idx[d], stamp, f)
                                    OFF[d] = False
                                current[d] = (f, conn.execute("SELECT built_at FROM search_index WHERE domain = %s", (d,)).fetchone()[0])
                            except Exception as e:  # noqa: BLE001 - said on the domain; the others go on, the next round tries again
                                save(conn, d, error=str(e)[:500])
                                log(f"{d}: {str(e)[:300]}")
                    got: dict[str, list[str]] = {}
                    msgs = consumer.consume(num_messages=BULK, timeout=2.0)
                    for m in msgs:
                        if m.error() is None:
                            d = m.topic().split(".", 1)[1]
                            # what happened before the index was built is in it; a domain without one is built whole
                            if d in current and happened(m.value()) >= current[d][1]:
                                got.setdefault(d, []).append((m.key() or b"").decode())
                    for d, ids in got.items():
                        follow(conn, trino, idx[d], current[d][0], ids)
                    if msgs:
                        consumer.commit(asynchronous=False)
        except Exception as e:  # noqa: BLE001 - Postgres, Trino or OpenSearch may be restarting: uncommitted changes are read again
            log(f"{type(e).__name__}: {str(e)[:300]}")
            for tp in consumer.assignment():
                back = consumer.committed([tp], timeout=10)[0]
                if back.offset >= 0:
                    consumer.seek(back)
            time.sleep(5)


if __name__ == "__main__":
    main()
