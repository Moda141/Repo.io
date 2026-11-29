# ADR-0027 — Local and quickstart lakehouse stack: Lakekeeper, SeaweedFS, Apache Kafka

- Status: **accepted** (2026-11-29, Mohamed — first full trial through M4).
- Builds on: ADR-0024 (Polaris with Lakekeeper as fallback, decided by the M2 engine matrix).

## Decision

1. **Iceberg REST catalog: Lakekeeper** (`quay.io/lakekeeper/catalog:v0.11.2`) for local Docker, the quickstart and
   the M2 engine matrix. It keeps its state in the control-plane Postgres (its own database), needs one bootstrap
   call and one warehouse definition, and is Apache 2.0. Polaris stays the candidate for AKS until the same matrix
   runs against it; the choice for production is recorded when it does.
2. **Object storage: SeaweedFS** (`chrislusf/seaweedfs:3.97`) as the local S3 endpoint. MinIO no longer publishes
   community container images, so a pinned MinIO tag cannot be pulled. On AKS the warehouse is ADLS Gen2.
3. **Kafka: Apache Kafka** (`apache/kafka:3.9.1`, KRaft, one broker) locally, instead of Redpanda: the same broker
   as production, one less difference.

## Consequences

- One Postgres holds the Repo.io control plane, the Lakekeeper catalog and the Airflow metadata, in separate
  databases.
- The engine matrix (Spark 4.0.1 + Iceberg 1.10 writing, Trino 483 reading, Lakekeeper serving) runs in CI on every
  change to the lakehouse files.
