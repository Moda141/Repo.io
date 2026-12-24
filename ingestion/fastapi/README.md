# repoio-ingest (ingestion/fastapi)

> Status: **in-progress** — upload and records push work end to end in CI; the C4C pull DAG is written and not yet
> run against a real tenant.
> Milestone: M2 · Owner domain: ingestion

Push ingest keeps source records as they are (openspec/changes/model-driven-mastering): every field under the source's
own name, no mapping in code. `POST /ingest/v1/{domain}/files?source=&key=` (.xlsx/.csv: `source` names the source
system, `key` the column that identifies a record, default the first), `POST /ingest/v1/{domain}/records` (JSON with
`sourceId`), `GET /ingest/v1/batches[/{id}[/errors]]`. A CSV may be gzipped (`.csv.gz`); `background=true` answers 202 with the batch
and loads the file after (openspec/changes/large-uploads): limits `REPOIO_INGEST_MAX_BYTES` (100 MB sent) and
`REPOIO_INGEST_MAX_UNPACKED` (500 MB unpacked). Every call needs a Repo.io session with the STEWARD or ADMIN role,
and no repository is needed: the source lands in raw and shows in Tables (openspec/changes/raw-before-repository);
golden records come once a repository's model is published and a Data sync flow maps the source. Records go to the Kafka topic `raw.<domain>` with
provenance and an idempotency key; batches, rejected rows and the field names seen (`source_field`, offered in Data
sync) are recorded in the control plane; a failed run keeps its reason (`error`). The user maps fields to the model's attributes in Data sync.

```bash
pip install -e ".[dev]" && pytest -q tests      # tests
docker build -f docker/ingest.Dockerfile .      # image
```

The live C4C pull is the Airflow DAG `customer__customer-master__sync__c4c_customer_pull`
(`ingestion/airflow/dags/customer/customer-master/sync/`), paused until `C4C_BASE_URL`, `C4C_USERNAME` and
`C4C_PASSWORD` are set. It reads `CorporateAccountCollection` page by page (resumable), publishes the OData fields as
they are (key `ObjectID`), and lists each run under Data jobs with a link to the Airflow run.

## Search worker (openspec/changes/global-search)

`python -m repoio_ingest.search_worker` (container `repoio-search`) keeps the golden records' search projection in OpenSearch:
it follows `changes.<domain>`, and builds a domain's index again when its model changes, when the counts differ and once a
day. `search_index.py` says what a document holds; a restricted attribute is never in it. Settings: `REPOIO_SEARCH_URL`,
`REPOIO_TRINO_HTTP`, `REPOIO_KAFKA_BOOTSTRAP`, `REPOIO_DB_DSN`, `REPOIO_DOMAINS`, `REPOIO_SEARCH_CHECK_SECONDS`.
