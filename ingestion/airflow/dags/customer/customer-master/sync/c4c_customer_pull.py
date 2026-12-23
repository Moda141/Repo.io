"""Pull SAP C4C accounts into raw.customer as they are (M2, ADR-0005 folder layout: customer/customer-master/sync).

OData v2 `CorporateAccountCollection`, filtered on the change timestamp since the last watermark and read page by
page (`$top` + `$skip`, resumable). Every account is published with all its OData fields under their own names
(openspec/changes/model-driven-mastering): the user maps them to the model in Data sync. The record key is C4C's
`ObjectID`. Each run is listed under Data jobs with a link to this run, and the field names it saw are offered in
Data sync. The tenant URL and the technical user come from environment variables (Key Vault on AKS), never from the
database (CLAUDE.md rule 13). Paused when created; it runs once a C4C tenant is configured. No repository is needed: the accounts land in raw
and show in Tables; every run, failed ones too, is recorded with its reason (openspec/changes/raw-before-repository).
"""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timedelta, timezone

import pendulum
import requests
from airflow.sdk import Param, dag, get_current_context, task

DAG_ID = "customer__customer-master__sync__c4c_customer_pull"
SOURCE = "c4c"


@dag(dag_id=DAG_ID, schedule=timedelta(minutes=15),
     start_date=pendulum.datetime(2026, 11, 1, tz="UTC"), catchup=False, max_active_runs=1,
     is_paused_upon_creation=True, tags=["domain:customer", "kind:sync", "source:c4c"],
     # Optional: "Trigger DAG" asks for it; empty reads every changed account. C4C_MAX_RECORDS sets it for scheduled runs.
     params={"max_records": Param(None, type=["null", "integer"], minimum=0, title="Number of records",
                                  description="Read at most this many accounts in this run (empty: all of them).")})
def c4c_customer_pull():
    @task
    def pull() -> dict:
        import psycopg
        from repoio_ingest.c4c import pull_window, record_limit
        from repoio_ingest.raw import fail_batch, start_batch

        dsn = os.environ.get("REPOIO_DB_DSN", "")
        if not dsn:  # the one failure Data jobs learns from Airflow alone (openspec/changes/raw-before-repository)
            raise RuntimeError("REPOIO_DB_DSN is not set: the pull records its runs and fields in the control plane.")
        # No repository is needed: the accounts land in raw.customer as they are and show in Tables; golden records
        # come once a repository's model is published and a Data sync flow maps C4C.
        ctx = get_current_context()
        # An optional cap for this run (trigger form), else for every run (C4C_MAX_RECORDS); a capped run is a sample:
        # it does not move the watermark, so the next full run still reads everything.
        limit = record_limit((ctx.get("params") or {}).get("max_records")) or record_limit(os.environ.get("C4C_MAX_RECORDS"))
        run_url = (os.environ.get("REPOIO_AIRFLOW_URL", "http://localhost:8081").rstrip("/")
                   + f"/dags/{DAG_ID}/runs/{ctx['run_id']}")
        # The run is recorded before anything can fail, so Data jobs lists it with its reason.
        # Where it starts comes from the control plane (V14), not from Airflow Variables: the last complete pull's start,
        # or an interrupted pull continued with its own window and batch from the page it reached. A capped run (a
        # sample) neither moves the window nor is continued.
        with psycopg.connect(dsn, autocommit=True) as conn:
            last = conn.execute(
                "SELECT max(submitted_at) FROM ingest_batch WHERE domain = 'customer' AND source_system = %s "
                "AND channel = 'pull' AND status = 'published' AND file_name IS NULL", (SOURCE,)).fetchone()[0]
            open_run = None if limit else conn.execute(
                "SELECT id, pull_since, pull_skip FROM ingest_batch WHERE domain = 'customer' AND source_system = %s "
                "AND channel = 'pull' AND status IN ('running', 'failed') AND file_name IS NULL AND pull_since IS NOT NULL "
                "AND (%s::timestamptz IS NULL OR submitted_at > %s) ORDER BY submitted_at DESC LIMIT 1",
                (SOURCE, last, last)).fetchone()
            w = pull_window(last, open_run)
            if w["resume"]:
                batch = w["batch"]
                conn.execute("UPDATE ingest_batch SET status = 'running', finished_at = NULL, error = NULL, run_url = %s "
                             "WHERE id = %s", (run_url, batch))
            else:
                batch = str(uuid.uuid4())
                start_batch(conn, batch, "customer", SOURCE, "pull", "airflow", run_url=run_url,
                            file_name=f"first {limit} records" if limit else None)
                conn.execute("UPDATE ingest_batch SET pull_since = %s, pull_skip = 0 WHERE id = %s", (w["since"], batch))
            # max_active_runs=1: while this run works no other pull runs, so a run still marked running is one that was
            # stopped (a restart, a deploy); it is closed with that reason instead of showing Running for ever.
            conn.execute("UPDATE ingest_batch SET status = 'failed', finished_at = now(), error = %s WHERE domain = 'customer' "
                         "AND source_system = %s AND channel = 'pull' AND status = 'running' AND id <> %s",
                         (("Interrupted: the pull stopped before it finished (a restart or a deploy). A later run "
                           "continued from the last complete pull."), SOURCE, batch))
        since, skip = w["since"], w["skip"]
        try:
            return _read(since, skip, batch, limit, dsn)
        except Exception as e:
            with psycopg.connect(dsn, autocommit=True) as conn:
                fail_batch(conn, batch, str(e) or type(e).__name__)
            raise

    def _read(since: datetime, skip: int, batch: str, limit: int | None, dsn: str) -> dict:
        import psycopg
        from confluent_kafka import Producer
        from repoio_ingest.c4c import (
            ca_bundle,
            collection_pages,
            odata_root,
            odata_time,
            refusal,
        )
        from repoio_ingest.raw import (
            RowError,
            add_progress,
            envelope,
            note,
            record_fields,
        )
        from repoio_ingest.secrets import SecretStoreError
        from repoio_ingest.secrets import read as read_secret

        # The C4C connection made in the console (ADR-0030): its address in the control plane, its user name and
        # password in the secret store. Without one, the C4C_* settings of .env are used, as before.
        with psycopg.connect(dsn) as conn:
            made = conn.execute("SELECT id, base_url, page_size, secret_ref FROM connection WHERE kind = 'c4c' AND domain = 'customer'").fetchone()
        if made:
            conn_id, base_url, page_size, ref = made
            try:
                cred = read_secret(ref)
            except SecretStoreError as e:
                raise RuntimeError(f"The C4C connection's credentials could not be read: {e}") from None
            base, user, password = odata_root(base_url), cred.get("username", ""), cred.get("password", "")
            if not user or not password:
                raise RuntimeError("The C4C connection has no user name or password: enter them again in Connections.")
        else:
            conn_id = None
            # The tenant address, the service root or a pasted collection URL all work.
            base = odata_root(os.environ.get("C4C_BASE_URL", ""))
            user, password = os.environ.get("C4C_USERNAME", ""), os.environ.get("C4C_PASSWORD", "")
            if not base or not user or not password:
                raise RuntimeError("Create the SAP C4C connection in Connections (or set C4C_BASE_URL, C4C_USERNAME and "
                                   "C4C_PASSWORD) first.")
            page_size = int(os.environ.get("C4C_PAGE_SIZE", "1000"))
        changed_field = os.environ.get("C4C_CHANGED_FIELD", "ChangedOn")
        if limit:
            page_size = min(page_size, limit)
        session = requests.Session()
        session.auth = (user, password)
        # Certificate checks always on; on a network that inspects HTTPS the connection carries its root certificate.
        bundle = ca_bundle(os.environ.get("C4C_CA_CERTIFICATE", ""))
        if bundle:
            session.verify = bundle

        def check_failed(why: str) -> None:
            """A sign-in or certificate failure is a failed check of the connection (its card shows it)."""
            if conn_id:
                with psycopg.connect(dsn, autocommit=True) as c:
                    c.execute("UPDATE connection SET last_check_at = now(), last_check_ok = FALSE, last_check_by = 'airflow', "
                              "last_check_detail = %s WHERE id = %s", (why, conn_id))

        def get(url: str) -> dict:
            try:
                r = session.get(url, timeout=120)
            except requests.exceptions.SSLError as e:
                check_failed("The C4C certificate is not trusted (C4C_CA_CERTIFICATE).")
                raise RuntimeError(
                    "The C4C certificate is not trusted. On a company network that inspects HTTPS, set C4C_CA_CERTIFICATE "
                    "in .env to the network's root certificate (from IT, or the browser's padlock: the top of the "
                    "certificate chain, exported as Base-64) and run docker compose up -d again.") from e
            if r.status_code == 401:
                check_failed("C4C refused the user name or password (401).")
                raise RuntimeError("C4C refused the sign-in: check the user name and password of the C4C connection.")
            if r.status_code >= 400:  # C4C's own words say what is wrong with the call
                raise RuntimeError(refusal(r.status_code, r.reason, r.text))
            return r.json()

        p = Producer({"bootstrap.servers": os.environ.get("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092"),
                      "enable.idempotence": True, "acks": "all"})
        accounts = 0
        # Every page is published on its own, so 950K accounts never sit in memory at once; after each page the
        # position is saved, and the watermark moves only when the whole collection was read.
        read = skip
        for next_skip, items in collection_pages(get, base, "CorporateAccountCollection",
                                                 f"{changed_field} ge datetimeoffset'{odata_time(since)}'", page_size, skip):
            if limit and read + len(items) > limit:
                items = items[: max(0, limit - read)]
            read += len(items)
            fields: dict[str, str] = {}
            errors: list[RowError] = []
            published = 0
            now = datetime.now(timezone.utc).isoformat()
            failures: list[str] = []
            for n, it in enumerate(items, start=next_skip - len(items) + 1):
                rec = {k: v for k, v in it.items() if k != "__metadata" and not isinstance(v, dict) and v not in (None, "")}
                sid = str(rec.get("ObjectID") or "").strip()
                if not sid:
                    errors.append(RowError(n, None, "ObjectID", "The account has no ObjectID.", "الحساب بدون ObjectID."))
                    continue
                note(fields, rec)
                m = envelope(SOURCE, sid, rec, batch, "pull", now, "customer")
                p.produce("raw.customer", key=m["sourceKey"].encode(), value=json.dumps(m, ensure_ascii=False).encode(),
                          on_delivery=lambda e, _m: failures.append(str(e)) if e else None)
                p.poll(0)
                published += 1
            p.flush(60)
            if failures:
                raise RuntimeError(f"Kafka refused {len(failures)} records; the next run continues from this page.")
            accounts += published
            with psycopg.connect(dsn, autocommit=True) as conn:
                add_progress(conn, batch, len(items), published, errors)
                record_fields(conn, "customer", SOURCE, fields)
                conn.execute("UPDATE ingest_batch SET pull_skip = %s WHERE id = %s", (next_skip, batch))
            if limit and read >= limit:
                break
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute("UPDATE ingest_batch SET status = 'published', finished_at = now() WHERE id = %s", (batch,))
            if conn_id:  # a successful pull is a successful check of the connection
                conn.execute("UPDATE connection SET last_check_at = now(), last_check_ok = TRUE, last_check_by = 'airflow', "
                             "last_check_detail = %s WHERE id = %s", (f"Pulled {accounts} accounts.", conn_id))
        return {"accounts": accounts, "batchId": batch, "limit": limit}

    pull()


c4c_customer_pull()
