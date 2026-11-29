"""Pull changed SAP C4C accounts into raw.customer (M2, ADR-0005 folder layout: customer/customer-master/sync).

OData v2 `CorporateAccountCollection` filtered on the change timestamp since the last watermark; rows are mapped with
the same C4C mapping as the upload (repoio_ingest.mapping) and published with the same envelope, so the mastering job
treats both channels alike. The tenant URL and the technical user come from environment variables (Key Vault on
AKS), never from the database (CLAUDE.md rule 13). Paused when created; it runs once a C4C tenant is configured.
"""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timedelta, timezone

import pendulum
import requests
from airflow.sdk import Variable, dag, task

WATERMARK = "c4c_customer_pull_watermark"


@dag(dag_id="customer__customer-master__sync__c4c_customer_pull", schedule=timedelta(minutes=15),
     start_date=pendulum.datetime(2026, 11, 1, tz="UTC"), catchup=False, max_active_runs=1,
     is_paused_upon_creation=True, tags=["domain:customer", "repository:customer-master", "kind:sync", "source:c4c"])
def c4c_customer_pull():
    @task
    def pull() -> dict:
        from confluent_kafka import Producer
        from repoio_ingest.c4c import ca_bundle, odata_root
        from repoio_ingest.mapping import envelope, load_mapping, map_rows

        # The tenant address, the service root or a pasted collection URL all work.
        base = odata_root(os.environ.get("C4C_BASE_URL", ""))
        user, password = os.environ.get("C4C_USERNAME", ""), os.environ.get("C4C_PASSWORD", "")
        if not base or not user or not password:
            raise RuntimeError("Set C4C_BASE_URL, C4C_USERNAME and C4C_PASSWORD (a read-only technical user) first.")
        changed_field = os.environ.get("C4C_CHANGED_FIELD", "ChangedOn")
        since = Variable.get(WATERMARK, default="1970-01-01T00:00:00Z")
        started = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        url = (f"{base}/CorporateAccountCollection?$format=json&$top=1000"
               f"&$filter={changed_field} ge datetimeoffset'{since}'")
        rows, header = [], None
        session = requests.Session()
        session.auth = (user, password)
        # Certificate checks always on; on a network that inspects HTTPS the connection carries its root certificate.
        bundle = ca_bundle(os.environ.get("C4C_CA_CERTIFICATE", ""))
        if bundle:
            session.verify = bundle
        while url:
            try:
                r = session.get(url, timeout=120)
            except requests.exceptions.SSLError as e:
                raise RuntimeError(
                    "The C4C certificate is not trusted. On a company network that inspects HTTPS, set C4C_CA_CERTIFICATE "
                    "in .env to the network's root certificate (from IT, or the browser's padlock: the top of the "
                    "certificate chain, exported as Base-64) and run docker compose up -d again.") from e
            if r.status_code == 401:
                raise RuntimeError("C4C refused the sign-in: check C4C_USERNAME and C4C_PASSWORD.")
            r.raise_for_status()
            d = r.json()["d"]
            for item in d.get("results", []):
                flat = {k: ("" if v is None else str(v)) for k, v in item.items() if not isinstance(v, dict)}
                if header is None:
                    header = list(flat)
                rows.append([flat.get(h, "") for h in header])
            url = d.get("__next")
        if not rows:
            Variable.set(WATERMARK, started)
            return {"accounts": 0}
        mapping = load_mapping("c4c_customer")
        mapped = map_rows([header, *rows], mapping)
        batch = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        p = Producer({"bootstrap.servers": os.environ.get("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092"),
                      "enable.idempotence": True, "acks": "all"})
        errors: list[str] = []
        for sid, rec in mapped.records.items():
            m = envelope("c4c", sid, rec, batch, "pull", now)
            p.produce("raw.customer", key=m["sourceKey"].encode(), value=json.dumps(m, ensure_ascii=False).encode(),
                      on_delivery=lambda e, _m: errors.append(str(e)) if e else None)
            p.poll(0)
        p.flush(60)
        if errors:
            raise RuntimeError(f"Kafka refused {len(errors)} records; the watermark is not moved.")
        Variable.set(WATERMARK, started)
        return {"accounts": len(mapped.records), "rejectedRows": len(mapped.errors), "batchId": batch}

    pull()


c4c_customer_pull()
