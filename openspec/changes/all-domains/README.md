# Change · All six Phase 1 domains through M1–M3

Author: Mohamed · Status: **approved 2026-11-29 (Mohamed: "على كل الـ domains مش customer بس";
C4C feeds Customer only, the other domains come from Excel)** · Target: M1 slices 2–3, M2, M3

## Summary

Slice 1 and the lakehouse foundation built the full path for **Customer**. This change runs the same
path, unchanged in shape, for **Vendor, Product, Author, Employee and Store**: contract, requests,
upload, standardise, DQ gate, Splink match, survivorship, golden records in Iceberg v3, golden reads.

## Scope

1. **Contracts** (`repoio-spec`): one JSON Schema per domain under `json/schema/entity/`, generated
   from the domain field definitions by `repoio-spec/tools/gen_entity_schemas.py` (Customer stays
   hand-written). Classification (`x-repoio-classification`) and row uniqueness (`x-repoio-unique`,
   e.g. vendor bank rows) are declared in the schema.
2. **Domain definitions** (`repoio-stream/config/<domain>.yaml`): fields and kinds, DQ expectations,
   match model (blocking, comparisons, thresholds), survivorship priority, master ID prefix:
   `GR-C` customer, `GR-V` vendor, `GR-P` product, `GR-A` author, `GR-E` employee, `GR-S` store.
3. **Service** (`repoio-service`): the domain list, validators, master ID patterns and golden columns
   are derived from the schemas (`entities.Domains`). New and generalised APIs:
   `GET /api/v1/domains`, `GET /api/v1/schemas/{domain}`, `POST /api/v1/entities/{domain}/validate`
   (`/customers/validate` kept, deprecated), change requests for every domain,
   `GET /api/v1/goldenRecords/{domain}[/stats|/{masterId}]` with masking by classification.
4. **Control plane**: Flyway `V3` adds one repository per domain (`vendor-master`, …) — configuration,
   not sample data.
5. **Ingest** (`ingestion/fastapi`): `POST /ingest/v1/{domain}/files?source=` — Customer takes `c4c`
   or `excel`, the other domains `excel`; `GET /ingest/v1/{domain}/template` gives the Excel columns.
   Mappings in `repoio_ingest/mappings/excel_<domain>.yaml`.
6. **Stream** (`repoio-stream`): one generic job; `REPOIO_DOMAINS` selects the domains (default all
   six); per domain an ingest and a master query, and approved requests applied for every domain.
7. **Kafka**: `raw|staged|matched|golden|changes.<domain>` for all six domains.

## Out

Connections hub (M9), live sources other than C4C, reference-data checks of coded values (next M1
slice), masking by repository access (M5), relationships between domains (deferred).

## Verification

- `repoio-spec`: every schema accepts a valid record and rejects missing required fields, bad
  patterns, duplicate rows and wrong master ID prefixes.
- `repoio-service`: unit tests for the domain registry and masking; flow tests creating requests in
  every domain, a wrong-prefix master ID refused, golden reads 503 without Trino and 404 for an
  unknown domain; the OpenAPI ↔ resources check.
- `repoio-stream`: parametrised duplicate / distinct matching tests for every domain.
- `scripts/e2e-trial.sh` (CI `trial-e2e`): besides the customer path, Excel uploads of vendors and
  products are mastered (duplicates merged, bank rows united, phones in E.164, master IDs `GR-V` /
  `GR-P`), the tables are Iceberg v3, and the records are read through the API.
