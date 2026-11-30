# Change · Model-driven mastering: repository → model → source mapping → golden records

Author: Mohamed · Status: **approved 2026-11-30** (Mohamed, after the v0.4.3 trial: "login → create repo → create
rule & model → ingest → see it on the golden record"; mapping belongs in Data sync, not in code; the local version
lighter and the tool opening empty) · Target: M1/M3/M4 gaps found in the trial

## Problem (trial of v0.4.3)

1. Field mappings are fixed in code (`repoio_ingest/mappings/*.yaml`), written for the C4C export file. The OData
   pull returns other field names (`StateCode`, …), so name, governorate and phone did not reach golden records.
2. The platform starts with a repository and a built-in model per domain (Flyway V3), so data goes straight to
   golden records; the user cannot live the journey.
3. Pull runs are not listed under Data jobs.
4. The language list on the sign-in page does not open.
5. The local stack is heavy: twelve streaming queries for six domains run even when nothing is configured.

## The journey this change delivers

```
sign in → create a repository (domain page) → create its model: attributes, quality, matching, survivorship
(Models & rules) → ingest a source as it is (upload or C4C pull) → map the source's fields to the model's
attributes (Data sync) → publish the model and deploy the flow → merge → golden records with the model's columns
```

## Rules

1. **Raw is the source as it is.** Upload and pull publish every source field under its own name to `raw.<domain>`
   and Iceberg `lake.raw.<domain>`; no mapping in code. The connector knows only its system's record key
   (C4C `ObjectID`; for a file the column the user picks). Field names seen per (domain, source) are recorded in the
   control plane (`source_field`) with a sample value, so Data sync can offer them.
2. **A model is chosen, not invented.** A model belongs to one repository and picks attributes from the domain's
   contract (`repoio-spec` schema, via the domain definition); it never adds a field. The domain's name attribute is
   always in the model. Per model: required attributes (hold in quarantine when missing), match comparisons on
   (from the domain's comparison catalogue), auto-merge and review thresholds, source priority for survivorship.
   Draft → published; a published version is immutable, a change is version N+1.
3. **Mapping lives in Data sync.** A flow is (repository, source system, record key, attribute ← source field).
   Draft → deployed. Only deployed flows feed the merge.
4. **No golden records without a published model.** Raw always lands; staging, matching and golden records run
   only for sources with a deployed flow into a repository whose model is published. Publishing a model or
   deploying a flow re-merges what is already in raw for that domain (the merge the user expects after assign).
5. **One receiving repository per domain in this change.** ADR-0001 allows several; golden tables are per domain
   today, so publishing a model into a second repository of the same domain is refused with a clear message.
   Several repositories per domain need per-repository golden tables (follow-up).
6. **The platform starts empty.** No repositories or models are created by migrations; V5 removes the V3
   repositories when nothing refers to them. CI creates its repositories through the APIs, like a user.
7. **Light by default.** The mastering job starts the streaming queries of a domain only when that domain has a
   published model; Spark runs with 1.5 GB by default.

## Scope

- **Control plane (Flyway V5):** `data_model`, `sync_flow`, `source_field`; `repository.model_id`; `ingest_batch`
  gains `run_url` and the `pull` channel for Data jobs; V3 repositories removed when unreferenced.
- **Service:** `GET/POST /api/v1/repositories`, `GET /api/v1/repositories/{id}`;
  `GET /api/v1/domains/{domain}/attributes` (catalogue: attribute, label, kind, comparison available);
  `GET/POST /api/v1/models`, `PUT /api/v1/models/{id}` (draft), `POST /api/v1/models/{id}/publish`;
  `GET /api/v1/domains/{domain}/source-fields`; `GET/POST /api/v1/flows`, `PUT /api/v1/flows/{id}`,
  `POST /api/v1/flows/{id}/deploy`. Admin or steward; every change audited.
- **Ingest:** `POST /ingest/v1/{domain}/files?source=&key=` publishes rows as they are; the C4C pull publishes
  OData items as they are, records its run in `ingest_batch` (with the Airflow run link) and its fields.
- **Stream:** domain definitions stay the attribute catalogue (kinds, standardisation, comparisons); the model and
  flows come from the control plane; reprocess from raw on publish/deploy.
- **Console:** Create repository (domain page), Create model + attributes + rules + publish (Models & rules),
  flow with field mapping + deploy (Data sync), repository page shows its assigned model, Data jobs lists pull runs,
  sign-in language list fixed. Same layout as the prototype; additions only where the journey needs them.

## Out

Several receiving repositories per domain, struct attributes (sales areas, bank rows) in flow mappings,
transformations in mappings, connection records (M9), scheduling a flow from the console (the C4C DAG keeps its
schedule).

## Verification

- Unit: raw-as-is upload, pull paging (existing), model validation (name attribute, schema-only attributes,
  thresholds), mapping of a raw record to a model record.
- CI trial (real stack): empty start → API creates repository, model, uploads a file as it is, maps it, deploys,
  publishes → golden records carry exactly the model's attributes; an unmapped source stays in raw.
- Console e2e: the journey pages open without errors in English and Arabic; the sign-in language list opens.
