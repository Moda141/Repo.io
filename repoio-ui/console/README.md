# repoio-console

> Status: **in-progress** (M4)
> Milestone: M4 — OpenUI5 console
> Owner domain: ui5

## Purpose

The Repo.io console: the approved OpenUI5 prototype
(`repoio-ui/design-reference/openui5-prototype`), page for page and pixel
for pixel, fed by the platform's APIs instead of sample data. OpenUI5
1.136 on `sap.tnt.ToolPage` with the `sap_horizon` theme (Morning Horizon, ADR-0035),
Arabic RTL and English LTR.

The console owns no business rule (CLAUDE.md rule 6): the APIs validate,
authorize and mask. It ships **no sample data** (rule 2).

## How the data gets in

The prototype's pages read shared JSON models (`data`, `golden`,
`requests`, `users`, …). In the console those models are filled by
`webapp/util/live.js` from the APIs, in the shapes the pages expect.
A model's `dataLoaded()` waits for its API calls.

| Model | Source |
|-------|--------|
| `data` (domains, repositories, sources, upload channels) | `GET /api/v1/repositories`, `/goldenRecords/{domain}/stats` |
| `golden` (lists, record, sources, history) | `GET /api/v1/goldenRecords/{domain}[/{masterId}]` |
| `requests`, `templates` (model templates per domain), `workflows` | `GET /api/v1/changeRequests[/{id}/history]`, `GET /api/v1/schemas/{domain}?resolved=true` |
| `users` | `GET /api/v1/users` (Admin) |
| `runs` (uploads as runs of the domain's upload job) | `GET /ingest/v1/batches` |
| `stewardship` (pairs, quarantine) | `GET /api/v1/stewardship/{domain}/pairs`, `/quarantine` |
| `admin` (audit) | `GET /api/v1/audit` (Admin) |
| `rules` (attribute labels) | the domain schemas |

Configuration kept from the prototype — the check catalog, widget map,
request types, API catalog, home links — is in `webapp/model/config`,
written by `tools/split_config.py`. Pages whose backend comes later keep
their layout, start empty and show a strip naming their milestone
(`webapp/model/pages.json`).

Actions that change data go to the APIs: change requests (create,
submit, approve, reject, withdraw), steward decisions (confirm / reject a
pair, release / discard a quarantined record), users (import, roles,
password reset) and source uploads (Connections › CSV / Excel uploads ›
Upload, posted to `/ingest/v1/{domain}/files`).

## Entry points

| Entry point | What it is |
|-------------|------------|
| `webapp/index.html` | the console; sign-in first (ADR-0026) |
| `webapp/Component.js` | models, routing, milestone strip |
| `webapp/util/live.js` | the data layer (APIs → models) |
| `webapp/util/api.js` | same-origin calls, problem+json errors |
| `docker/console.Dockerfile`, `docker/console/nginx.conf` | image: static files on nginx, `/api` → repoio-service, `/ingest` → repoio-ingest |

## Build

```bash
cd repoio-ui/console
npm ci
npm run build          # ui5 build self-contained --all → dist/ (with themes, CLDR, message bundles)
```

## Run (local dev)

```bash
make dev               # the whole stack; console on http://localhost:8585 — admin / admin
```

## Test

```bash
./scripts/e2e-trial.sh                       # the stack end to end (API)
cd tests/e2e/console && npm install && node console.e2e.mjs   # the console in a browser, English and Arabic
```

Both run in CI (`trial-e2e`).

## Not yet

Template studio and reference data (next M1 slice), workflows (M7),
Python tests (M8), connections hub and write-back (M9), analytics (M10),
announcements, feeds, global search on OpenSearch, record rating and
lineage (M4 follow-ups) — see `docs/feature-coverage.md`.
