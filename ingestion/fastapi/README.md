# repoio-ingest (ingestion/fastapi)

> Status: **in-progress** — upload and records push work end to end in CI; the C4C pull DAG is written and not yet
> run against a real tenant.
> Milestone: M2 · Owner domain: ingestion

Push ingest: `POST /ingest/v1/customer/files` (C4C export, .xlsx/.csv, mapped by `repoio_ingest/mappings/c4c_customer.yaml`),
`POST /ingest/v1/customer/records` (JSON), `GET /ingest/v1/batches[/{id}/errors]`. Every call needs a Repo.io session
with the STEWARD or ADMIN role. Valid accounts go to the Kafka topic `raw.customer` with provenance and an idempotency
key; batches and rejected rows are recorded in the control plane (`ingest_batch`).

```bash
pip install -e ".[dev]" && pytest -q tests      # tests
docker build -f docker/ingest.Dockerfile .      # image
```

The live C4C pull is the Airflow DAG `customer__customer-master__sync__c4c_customer_pull`
(`ingestion/airflow/dags/customer/customer-master/sync/`), paused until `C4C_BASE_URL`, `C4C_USERNAME` and
`C4C_PASSWORD` are set.
