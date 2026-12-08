# repoio-service

> Status: **in-progress** — M1 slice 1 (Customer) implemented and tested; Vendor, Product, templates and reference data follow in the next M1 slices.
> Milestone: M1
> Owner domain: entity-model

## Purpose

The Dropwizard 4 service of the control plane: sign-in with local accounts, users (Excel import, roles, password
reset), the repository registry, customer validation against the `repoio-spec` contract, and the change request flow
(Draft → Submitted → Approved / Rejected, Withdrawn). It does **not** store or serve golden records: those live in
Apache Iceberg and are read from M2/M3 on; until then `GET /api/v1/goldenRecords/customer/{masterId}` answers 501.

## Entry points

| Entry point | What it is |
|-------------|------------|
| `com.nahdetmisr.repoio.RepoioApplication` | main class (`java -jar repoio-service-*.jar server config.yml`) |
| `auth/AuthResource` | `/api/v1/auth/*` — sign-in, sign-out, password change, current user |
| `users/UserResource` | `/api/v1/users/*` — list, Excel / CSV import, roles, password reset (ADMIN) |
| `customers/CustomerResource` | `/api/v1/schemas/customer`, `/api/v1/customers/validate` |
| `repositories/RepositoryResource` | `/api/v1/repositories` |
| `requests/ChangeRequestResource` | `/api/v1/changeRequests/*` |
| `golden/GoldenRecordResource` | `/api/v1/goldenRecords/customer/{masterId}` — 501 until M2/M3 |
| `bootstrap/sql/migrations/flyway/` | Flyway migrations, applied at start-up |

## Build

```bash
mvn -B -pl repoio-service -am package          # jar in repoio-service/target
docker build -f docker/Dockerfile .             # image
```

## Run (local dev)

```bash
make dev      # Postgres 15 + the service: API on http://localhost:8585, health on http://localhost:8586/healthcheck
make smoke    # sign in admin/admin, import two users, create → submit → approve a customer request
make stop     # keep the data · make reset deletes the database volume
```

First sign-in on local Docker: **`admin` / `admin`** (ADR-0026). The service asks for a new password; on local
Docker "Later" is allowed.

## Test

```bash
mvn -B verify   # unit tests + integration tests on a real Postgres 15 (Testcontainers, needs Docker)
```

## Configuration

| Variable | Purpose | Default | Required |
|----------|---------|---------|----------|
| `REPOIO_DB_URL` | JDBC URL of the control-plane Postgres | — | yes |
| `REPOIO_DB_USER` | database user | — | yes |
| `REPOIO_DB_PASSWORD` | database password (Key Vault on AKS) | — | yes |
| `REPOIO_ENV` | `dev` on local Docker; anything else is a real environment | `prod` | no |
| `REPOIO_BOOTSTRAP_ADMIN_PASSWORD` | password of the first account `admin`, used only while there is no user; outside dev at least 12 characters and never `admin` | — | on first start |
| `REPOIO_TRINO_PARALLEL` | threads for the Trino reads one request runs side by side (shared by all requests; openspec/changes/performance-baseline) | `32` | no |
| `REPOIO_LAKE_CACHE_ROWS` | rows of lake reads kept until a table they read changes, all answers together (openspec/changes/lake-read-cache); `0` turns it off | `50000` | no |
| `REPOIO_LAKE_VERSION_TTL_MS` | how long a table's snapshot lookup is reused: the most an answer can lag the latest commit | `1000` | no |

## Dependencies

- Upstream: Postgres 15 (control plane).
- Downstream: the OpenUI5 console (M4), the MCP server (M5).
- Pinned libraries (root `pom.xml`): Dropwizard 4.0.17, Flyway 10.20.1, PostgreSQL JDBC 42.7.4, networknt
  json-schema-validator 1.5.2 (validates against the spec's JSON Schemas), Bouncy Castle 1.79 (Argon2id),
  Apache POI 5.3.0 (Excel import), Testcontainers 1.20.4 (tests).

## API surface / contracts

- `repoio-spec/src/main/resources/openapi/repoio-api.yaml` and the JSON Schemas it references. `ContractTest` fails
  when an operation exists on one side only, or when a response does not match its schema.
- Errors are `application/problem+json` with field errors in English and Arabic.

## Operational notes

- Health: `GET :8586/healthcheck` (database reachable, migrations applied).
- Sign-in attempts, password changes and resets, imports go to `auth_event` (append-only, never the password).
- Change request transitions go to `change_request_event` (append-only).
- Sessions: server side (`app_session`, SHA-256 of the cookie), 30 minutes idle, 12 hours at most.

## Related specs

- `openspec/changes/entity-model-m1`, ADR-0001, ADR-0022, ADR-0026.
