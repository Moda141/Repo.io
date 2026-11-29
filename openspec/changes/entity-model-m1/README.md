# Change · Entity model + REST (M1) — slice 1: Customer

Author: Mohamed · Status: **proposed — awaiting review** · Target: M1 (first slice)

## Summary

Start production code with one vertical slice: the **Customer** entity
contract, the **ChangeRequest** flow for customers, and a Dropwizard
service that runs locally against Postgres 15 in Docker. The rest of M1
(Vendor, Product, templates, reference data, repository registry UI
feeds) follows in later slices against the same patterns.

This replaces the earlier draft of this change, which said the slice
"writes directly to Postgres". That conflicts with CLAUDE.md §2 and
rule 12: golden records never live in Postgres. In this slice customer
data enters the platform **only as the proposed values of a change
request** (workflow state, control plane). Golden customer rows arrive
in Iceberg with M2/M3.

## Scope

### In

1. **Customer JSON Schema** (`repoio-spec`, draft 2020-12, OpenAPI 3.1
   compatible), built from the approved prototype's customer model
   (`design-reference/openui5-prototype/webapp/model/golden.json`,
   `templates.json`):

   | Group | Fields |
   |-------|--------|
   | Identity | `masterId` (read-only), `name` (required), `nameEn`, `accountType` (required, code), `segment` (code), `commercialRegister`, `taxNumber`, `nationalId`, `parentName`, `linkedAccountId` |
   | Contact | `mobile1`, `mobile2`, `mobile3`, `phone`, `whatsapp`, `contactMobile`, `email` |
   | Address | `address` object: `stateId`, `city`, `street`, `postalCode`, `salesDistrict` |
   | Territory | `mainTerritoryId`, `territory1Id`, `territory2Id` |
   | Classification | `finalStages` (array of codes), `finalSubject`, `promotionGroup`, `classificationGroup` |
   | Sales | `salesAreas` array (required, ≥ 1): `salesOrg`, `distChannel`, `division` (required), `customerGroup`, `paymentTerms`, `priceList` — the (`salesOrg`, `distChannel`, `division`) combination unique per customer, mapped to C4C account sales data and ERP KNVV |
   | System | `sourceIds`, `modelVersion`, `changedAt` (read-only) |

   - Sensitive fields carry `x-repoio-classification` (ADR-0022):
     `nationalId` restricted (last 4 shown), `taxNumber` confidential,
     phones and email personal. **M1 only annotates**; masking is
     enforced in M5 with OPA. Request APIs in M1 return values only to
     the requester and stewards of the request.
   - Composite uniqueness is declared as
     `x-repoio-unique: ["salesOrg","distChannel","division"]` and
     enforced by the service validator (JSON Schema cannot express it).
   - Coded fields are strings in M1. Checking them against reference
     lists comes with the reference-data slice; until then the API says
     "not validated against reference data" in the validation report,
     it never pretends.

2. **ChangeRequest** schema update and API for the `customer` domain:
   - Types in this slice: `Create`, `Change`, `Deactivate`. (`Merge`
     arrives with matching in M3.)
   - States: `Draft → Submitted → Approved | Rejected`, and
     `Draft | Submitted → Withdrawn`. `In approval` (multi-step,
     Flowable, M7) and `Deployed` (applied to the golden record, M3)
     stay in the enum and are not reachable in M1. `Withdrawn` is added.
   - Rules: only the requester edits a Draft; a steward approves or
     rejects; **the requester can never approve their own request**;
     a rejection needs a comment; Approved, Rejected and Withdrawn are
     final in M1.
   - Optimistic locking: every request has a `version`; edits and
     transitions need `If-Match`, a stale version gets `412`.
   - `Change` requests name the `masterId` and hold only the changed
     fields. The base version of the golden record is recorded from M3,
     when golden reads exist; in M1 it is `null` and the response says
     so.
   - Every transition is written to an append-only history (who, from,
     to, comment, when). A database trigger rejects updates and deletes
     on the history table.

3. **Repository registry, minimal**: the `repository` table and a
   read API, so a request names its repository (ADR-0001). The slice
   ships one configuration row through a Flyway migration:
   `customer-master` in domain `customer`. This is configuration, not
   sample data; no customer records are seeded anywhere.

4. **Golden record read endpoint**:
   `GET /api/v1/goldenRecords/customer/{masterId}` returns
   `501 Not Implemented` (problem+json) linking a tracking issue until
   the Iceberg read path lands. Never fake data.

5. **Dropwizard 4.0.17 service** (Java 17, JDBI3, Jersey, Flyway):
   - Admin health checks: database, migrations applied.
   - Auth: OIDC bearer tokens verified against a configured issuer and
     JWKS. Roles from a token claim: `REQUESTER`, `STEWARD`. Entra ID is
     wired in M5 by configuration only. Locally, a pinned mock OIDC
     server in the dev compose issues tokens; it never ships in images
     or Helm.

6. **OpenAPI 3.1 contract** authored in `repoio-spec`
   (`openapi/repoio-api.yaml`, referencing the JSON Schemas) and
   committed. The service is tested against it. The Java SDK in
   `repoio-sdk` is generated from it at build time.

7. **Local Docker** (`docker/compose/dev.yml`): Postgres 15 (pinned),
   the mock OIDC server, and the service image (multi-stage build).
   `make dev` brings it up; `make test` runs the tests. Kafka, Iceberg
   and OpenSearch are not in this compose; they come with M2.

### API (this slice)

| Method & path | Who |
|---------------|-----|
| `GET /api/v1/schemas/customer` | any authenticated user |
| `POST /api/v1/customers/validate` — validate a payload, returns a field-level report, creates nothing | any authenticated user |
| `GET /api/v1/repositories?domain=customer` · `GET /api/v1/repositories/{name}` | any authenticated user |
| `POST /api/v1/changeRequests` — creates a Draft | REQUESTER |
| `GET /api/v1/changeRequests?domain=&state=&mine=` · `GET /api/v1/changeRequests/{id}` | requester of the request, STEWARD |
| `PATCH /api/v1/changeRequests/{id}` — edit a Draft (`If-Match`) | requester |
| `POST /api/v1/changeRequests/{id}/submit` · `/withdraw` | requester |
| `POST /api/v1/changeRequests/{id}/approve` · `/reject` | STEWARD, not the requester |
| `GET /api/v1/changeRequests/{id}/history` | requester, STEWARD |
| `GET /api/v1/goldenRecords/customer/{masterId}` | 501 until M2/M3 |

Errors use `application/problem+json`. Validation errors list the field
path, the rule and a message in English and Arabic.

### Control-plane tables (Flyway, forward-only)

`repository`, `change_request` (proposed values as `jsonb`, `version`),
`change_request_event` (append-only), `cr_number_seq`. No golden-record
tables.

### Out (later slices or milestones)

- Vendor, Product, Author, Employee, Store schemas.
- Request templates, template studio, reference data and hierarchies,
  role → domain grants (next M1 slices).
- **Relationship type catalog and the Relationship builder, and the
  Favorites page — deferred to a later phase** (decision 2026-11-29,
  Mohamed). The milestone plan marks them deferred.
- Duplicate check (needs golden records, M3).
- Workflows (Flowable, M7), write-back (M9), masking enforcement (M5).
- UI: the console stays the prototype until M4.

## Verification

Builds and tests run in GitHub Actions (Maven Central and Docker Hub
are not reachable from the agent's workspace) and locally with
`make dev` / `make test`.

- `mvn -B verify`: unit tests and integration tests on a real
  Postgres 15 (Testcontainers), no mocks.
- Schema tests: valid and invalid customer payloads, including a
  duplicate sales area and a missing required field.
- Migration test: migrations apply to an empty database; the history
  trigger rejects `UPDATE` and `DELETE`.
- Flow tests: every allowed transition; every forbidden one (self
  approval, edit after submit, stale `If-Match`, reject without a
  comment) refused with the right status.
- Contract tests: every response validates against the OpenAPI file.
- Golden read returns 501, never data.
- `docker compose -f docker/compose/dev.yml config` and a smoke script
  (health, create → submit → approve with two tokens) run in CI.

## Open questions for review

1. **Auth in local Docker**: a pinned mock OIDC server
   (`ghcr.io/navikt/mock-oauth2-server`) issuing tokens for test users,
   or a dev-only header switch? Proposed: the OIDC server, so the same
   code path runs as with Entra ID.
2. **Phone format**: accept Egyptian local numbers (`01xxxxxxxxx`,
   `0xxxxxxxxx`) and E.164 (`+20…`), stored as entered? Proposed: yes,
   normalisation to E.164 happens in standardisation (M3).
3. **Request numbers**: `CR-000001` continuing across domains, as in
   the prototype? Proposed: yes.
