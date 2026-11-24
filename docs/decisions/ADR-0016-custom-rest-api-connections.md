# ADR-0016 — Custom REST API connections

- Status: **accepted** (2026-11-23, Mohamed)
- Amends:
  - ARCHITECTURE.md §2.5 (Connections hub);
  - journey J9;
  - `docs/ui-pages.md` (Connections);
  - `docs/milestone-plan.md` M9;
  - the `repoio-integrations` and `repoio-ingestion` skills.
- Does not change:
  - tokens live in the secret store, never in Postgres;
  - write-back happens only through a workflow with a Write-back Task;
  - one connection record serves both ingest and write-back;
  - data platforms reading golden records are not connections
    (ADR-0006).

## Context

The connection types are SAP HANA (ERP), SAP C4C, SQL Server and file
upload. Some systems Nahdet Misr uses have neither a database Repo.io may
read nor a dedicated connector, but they do expose a REST API. Examples are
an e-commerce platform, a school portal, a logistics partner or an in-house
service. These systems need a governed way in, and sometimes a way back,
without writing a new connector for each one.

## Decision

### 1. A generic connection type: REST API

There is a new connection type, `rest_api` (**REST API — custom**), in the
Connections hub. It sits next to the dedicated types and does not replace
them. A system with a dedicated connector keeps using it.

### 2. Connection properties

| Section | Properties |
|---------|------------|
| Endpoint | Base URL (HTTPS only), optional OpenAPI document URL, timeout, rate limit (requests per minute) |
| Security | TLS verification (on by default); an optional client certificate (mTLS), given as a secret-store reference |
| Authentication | OAuth 2.0 client credentials (token URL, client ID, client secret, scope) · API key (header name and key) · bearer token · basic. Every secret is stored in the secret store, and the registry keeps only its reference and a masked hint. |
| Health check | A path called by *Test connection* and by the periodic check, for example `/health` or a list call with `limit=1`, with the expected status |
| Resources (read) | One or more **resources**. Each is a GET path (for example `/v2/customers`), a records path in the response (JSONPath, for example `$.data[*]`), a key field, and the entity it feeds. |
| Paging and change capture (per resource) | Paging: none, page number, offset/limit, cursor or next link, with its parameter names. Incremental: full, or an *updated since* parameter fed from the last successful run's high-water mark. |
| Write-back (optional) | Per resource: the method (POST to create; PUT or PATCH to change), a path template (for example `/v2/customers/{sourceKey}`), an idempotency header, and *read before write* (ETag / If-Match) for the conflict check |
| Schedule | As for the other pull sources (Airflow, ADR-0005) |

### 3. Resources behave like source tables

- **Schema:** a resource's records are sampled at *Test connection* and
  flattened into columns. Nested objects become dotted names (`address.city`),
  and arrays become child resources. The result is shown like a source
  table.
- **Uses:** the same tools then work on it unchanged:
  - the repository's field → model-attribute mapping (ADR-0001);
  - profiling and data quality tests;
  - the template studio (ADR-0015 §1b), where the fields are listed under
    the resource;
  - reference lists, which are seeded from a resource column's distinct
    values and approved by a steward.
- **Ingest:** a generic REST connector in `ingestion/src/metadata` reads
  through an Airflow pull DAG. It writes to `raw.<entity>` with the source
  key and the run's high-water mark. Like every other source, it does no
  matching and no business logic.
- **Push:** a system that can call out uses the existing FastAPI push
  endpoint with a token issued in API management. That is not this
  connection type.

### 4. Write-back

- A REST write-back runs only from a workflow's Write-back Task, through a
  generic REST adapter in `repoio-clients`.
- The body is built from the connection's **field allowlist** and the
  resource's column mapping. A field outside the allowlist is refused.
- The call carries the idempotency key `(ChangeRequest id, version)` in the
  configured header.
- With *read before write*, the adapter reads the record and compares it
  with the last ingested value, or sends If-Match. A changed source routes
  the item to review.

### 5. Guardrails

- **Configuration only, no code.** There is no scripting, JavaScript or
  templating language in the connection. Payload reshaping happens in the
  mapping and the standardise step. Anything a connection cannot express
  needs a dedicated connector, decided on its own.
- **HTTPS only.** Hosts are allowed by an egress allowlist that admins
  maintain. Calls to private or link-local addresses are refused unless the
  admin has listed that host.
- **Limits per connection:** a timeout, a rate limit, a maximum response
  size and a maximum number of pages per run. Retries use backoff on 429
  and 5xx.
- **Logs:** they record the method, path, status and duration. Bodies are
  never logged, and query parameters named in the secret list are masked.
- **RBAC:** `administer connections`, as for every other type.

## Consequences

- **M2:** the generic REST connector (resources, paging, incremental) and
  its DAG template.
- **M9:**
  - the connection type, its form and *Test connection* (auth, health
    path, sample of each resource);
  - the generic REST write-back adapter;
  - egress allowlist administration.
- **Prototype:** the Connections hub offers *REST API (custom)* with the
  property sheet above, and a sample REST connection.

## Open questions

1. Which systems will use it first, so that the first resources and auth
   schemes are tested against real APIs?
2. Whether OAuth 2.0 authorization-code (user-delegated) access is ever
   needed. This ADR covers only service-to-service access.
