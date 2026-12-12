# Change: opaque-console-links

Author: Mohamed · Status: **approved 2026-12-12** · Decision: ADR-0032 · Milestone: M4 (console), with M5 (security)

## Why

Console links expose master IDs, repositories, request numbers, filters and search text. The product owner wants the
link itself unreadable, as in SAP Fiori (2026-12-12). SAP's way, followed here: the page stays readable, its parameters
are replaced by a random key stored on the server (an app state), so there is nothing in the link to decrypt.

## What changes

### 1. App states in the service
- Flyway migration: `ui_app_state(key TEXT PRIMARY KEY, payload JSONB NOT NULL, created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ, last_used_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, item_ref TEXT)`, index on `expires_at`.
- `POST /api/v1/app-states` `{page, params}` → `{key}`; the same user, page and params get the same key back while it
  is valid (stable links for bookmarks and back/forward).
- `GET /api/v1/app-states/{key}` → `{page, params}` for any signed-in user; 404 for unknown or expired keys; updates
  `last_used_at` and moves `expires_at` to 90 days later.
- Housekeeping deletes expired keys (existing Airflow housekeeping DAG).
- Payload limits: 8 KB, UI parameters only (validated against the console's route list in `repoio-spec`).

### 2. Console
- `manifest.json` routes become `<page>:?query:` with one parameter `s`; one helper (`util/nav.js`) mints the key on
  navigation and resolves it when a route matches, cached per session.
- Every `navTo` and every hand-built hash in controllers goes through the helper; a CI check fails on a route pattern
  or a `navTo` with any parameter other than `s`.
- An unknown or expired key opens the page empty with a message strip ("This link has expired").
- Links the platform sends (notifications, tasks, announcements, broadcasts) are minted by the service with no expiry
  while their item exists (`expires_at` null, `item_ref` set; deleted with the item).

### 3. No personal data in URLs
- API reads whose filters can hold personal data (golden record search, quarantine and pair search, audit search,
  users) take them in a POST body; GET keeps only IDs, paging and codes.
- A CI check scans the console's network calls in the e2e run for query strings carrying the test fixtures' phones,
  e-mails and names.

## Out of scope
- Encrypting API paths (master IDs in `/api/v1/goldenRecords/...` are not personal data and the calls are made by the
  console, not typed by users).
- Making the page name opaque too (Fiori keeps it readable; decide here if wanted).

## Acceptance
- No console link in the e2e run contains a master ID, repository name, CR number, search text or filter value.
- A link copied by one user opens for another with the same page and parameters, and shows only what the second
  user's role allows.
- Back, forward, refresh and bookmarks work; an expired key shows the expiry message.
- No API query string in the e2e run carries a fixture phone, e-mail or name.
- Screens checked in RTL and LTR; the UI perf guard does not regress (the resolve is one cached call).

## Decisions (Mohamed, 2026-12-12)
1. Links opaque as in SAP: the page name stays readable (`#/golden-records?s=…`), every parameter behind the key.
2. Two kinds of link: navigation links expire after 90 days without use; links the platform sends live as long as
   their item (a change request's link always opens).
