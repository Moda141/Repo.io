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
