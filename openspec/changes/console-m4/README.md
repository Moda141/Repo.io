# Change · OpenUI5 console (M4) — every page of the approved prototype

Author: Mohamed · Status: **approved 2026-11-29** · Target: M4

## Summary

The console is built **from the approved OpenUI5 prototype** (`repoio-ui/design-reference/openui5-prototype`), as
the user asked: every page, nothing dropped (`docs/feature-coverage.md`). The production app lives in
`repoio-ui/webapp` and is served by nginx (`repoio-console` image), which also routes `/api` to repoio-service and
`/ingest` to repoio-ingest. The UI owns no rules: every model that the prototype loaded from sample JSON is replaced
by an API call.

- **Pages with a backend by M3** work end to end: sign-in (ADR-0026), Home counts, golden records list and record
  (customers), open change requests and the request page (create / submit / approve / reject / withdraw), request
  form for customers, user management (Excel import, roles, reset), data jobs (upload batches and stream status),
  quarantine, match review, audit (sign-in and request history).
- **Pages whose backend comes later** are in the menu with the prototype's layout and an empty state that names the
  milestone that brings their data (no sample data — CLAUDE.md rule 2).
- Arabic RTL and English LTR on every page; Latin digits; `sap_horizon`.

## Verification

- Production build in Docker; Playwright run in CI signs in, uploads a C4C export, waits for golden records, opens a
  record, creates and approves a change request — in Arabic and English.
- Every route of the prototype opens in the console without a console error.

## Delivery (2026-11-29, in progress)

Decision (Mohamed, 2026-11-29): the console looks exactly like the approved prototype. Every prototype page, view and
control is kept unchanged; only the data source changes.

- `util/live.js` fills the prototype's models from the APIs; configuration kept from the prototype is in
  `model/config` (`tools/split_config.py`); no sample record is shipped.
- Pages on the APIs: sign-in, Home, Domain management, Golden records list and record (six domains), Templates
  catalog and request form (model templates per domain until the template studio slice), Open change requests,
  Request page, Match detection, Quarantine, User management, Audit log, Data jobs (uploads), Connections (the
  upload channel and the C4C pull only; the hub is M9).
- New APIs for these pages: `GET /api/v1/schemas/{domain}?resolved=true`, `/api/v1/stewardship/{domain}/pairs|quarantine`
  (list, decide; applied by the mastering job from `steward_action`, Flyway V4), `GET /api/v1/audit`.
- Every other page keeps its layout, starts empty and shows a strip with its milestone (`model/pages.json`).
- Verified in CI (`trial-e2e`): the Playwright run signs in and opens every page in English and Arabic on the
  running stack with no page error, reading golden records of three domains, the record page, requests, the
  request form, users, uploads and Connections.
