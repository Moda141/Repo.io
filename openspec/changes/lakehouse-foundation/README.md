# Change · Lakehouse foundation (M2)

Author: Mohamed · Status: **proposed** · Target: M2

## Summary

Introduce Apache Iceberg (REST catalog + Index + Table), Apache Kafka
(event bus) and FastAPI (push-ingest API) as the data plane for Repo.io.
Keep Postgres as the control plane for governance metadata only.

See [docs/architecture/README.md](../../../docs/architecture/README.md)
for the full reference.

## Why

1. Golden-record lookups need sub-100ms latency to serve SAP C4C and the
   UI without a secondary cache. The Iceberg Index gives us that from
   the data plane itself.
2. Our source systems (SAP C4C webhooks, SAP ERP batch, SQL Server CDC,
   spreadsheets) have very different cadences. Kafka decouples them from
   the matching/survivorship work.
3. We want the same tables Spark writes to be the ones Trino and
   Power BI read. Iceberg is the only catalog that gives us both without
   a copy step.

## What changes

- New modules: `repoio-catalog`, `repoio-stream`, `ingestion/fastapi`
- `docker/` gains compose stacks for Iceberg REST, Kafka (Redpanda in dev),
  Spark, Trino
- `repoio-service` learns to read golden records via the Iceberg Index
  (no new write path yet)
- `repoio-spec` adds the first entity (`Customer`) if M1 hasn't shipped it
- CI publishes Iceberg + Spark images alongside the existing service image

## Non-goals

- No change to the Dropwizard REST surface users already have
- No live-sync back to SAP C4C in this change (that's the outbox in M3)
- No UI changes (M4)

## Rollout

1. Dev `docker-compose up` runs the whole stack locally
2. Staging on AKS behind an internal VNet
3. Production after a 2-week shadow run against SAP C4C

---

## Design for the first full trial (2026-11-29, approved by Mohamed: "execute through M4")

Decisions from the review: customer data enters both by **uploading a C4C
export** (Excel/CSV, push) and by a **live C4C pull** (OData, scheduled);
the full stack runs on a 16 GB laptop; **installation is one file and one
command**: one `docker-compose.yml` from the release, `docker compose
up -d`, open the console, sign in `admin` / `admin`.

| Piece | Choice (pinned) |
|-------|-----------------|
| Object storage (local) | SeaweedFS `chrislusf/seaweedfs:3.97` (S3 API). MinIO community images are no longer published. On AKS: ADLS Gen2. |
| Iceberg REST catalog | Lakekeeper `quay.io/lakekeeper/catalog:v0.11.2` on the control-plane Postgres (ADR-0027) |
| Event bus | Apache Kafka `apache/kafka:3.9.1` (KRaft, one broker) |
| Push ingest | FastAPI service `repoio-ingest` (Python 3.11) |
| Pull ingest | Airflow `apache/airflow:3.4.0-python3.11` (ADR-0005), DAG `customer/customer-master/sync/c4c_customer_pull` |
| Query engine | Trino `trinodb/trino:483` |
| Table format | Iceberg spec v3 if the engine matrix passes (Spark 4.0.1 + Iceberg 1.10 writes, Trino 483 reads); otherwise v2 with the failing check recorded |

Flow: upload or pull → `raw.<entity>` topic (key = source system + source
ID, idempotency key = hash of the source record) → Spark writes
`raw.customer` Iceberg table → M3 jobs.

Push API (`repoio-ingest`, behind the console at `/ingest`):

- `POST /ingest/v1/customer/files` — a C4C export (.xlsx/.csv); the
  columns are mapped to the Customer schema by the C4C column mapping
  (`ingestion/mappings/c4c_customer.yaml`); each row is validated; valid
  rows go to `raw.customer`, rejected rows are reported per line. A batch
  ID is returned and listed under Data jobs.
- `POST /ingest/v1/customer/records` — JSON records (the C4C callback
  shape).
- Every call needs a Repo.io session (the service checks it).

Live C4C pull: OData v2 `CorporateAccountCollection` (and the address and
sales-area navigations) with `$filter=ChangedOn gt <watermark>`; tenant URL
and the technical user's credentials come from environment variables (Key
Vault on AKS), never from the database (CLAUDE.md rule 13).
