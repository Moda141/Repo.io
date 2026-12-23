# Change: opaque-console-links

Author: Mohamed · Status: **approved 2026-12-12** · Decision: ADR-0032 · Milestone: M4 (console), with M5 (security)

## Why

Console links expose master IDs, repositories, request numbers, filters and search text. The product owner wants the
link itself unreadable, as in SAP Fiori (2026-12-12). SAP's way, followed here: the page stays readable, its parameters
are replaced by a random key stored on the server (an app state), so there is nothing in the link to decrypt.

## What changes

### 1. App states in the service (as built)
- Flyway V18: `ui_app_state(key TEXT PRIMARY KEY (26 base32), hash TEXT (≤ 2,048), created_by, created_at,
  last_used_at, expires_at, item_ref)`.
- `POST /api/v1/app-states` `{key, hash}`: stores the console's internal route under the key the console proposes and
  already shows, so navigation never waits for the service; a taken key is 409 and the console moves to another.
- `GET /api/v1/app-states/{key}` → `{key, hash}` for any signed-in user; 404 for unknown or expired keys; reading
  moves `expires_at` to 90 days later. Expired keys are deleted a hundred at a time as links are made.
- The stored route is UI parameters only (a console route: no scheme, no control characters), never record values.

### 2. Console (as built)
- One layer under the router (`util/links.js`, a HashChanger as UI5 allows): the router keeps its routes and the 217
  `navTo` calls are unchanged; the address bar shows `<page>?s=<key>`, the page being the route's static part
  (`golden-records`, `stewardship/models`), or the page alone when the route has no parameters (`domains`).
- One key per route for the tab (kept in session storage), so back, forward and refresh keep the same link; a link
  opened elsewhere is read from the service before the page opens. A readable route typed or bookmarked before this
  change is replaced in place by its opaque form (no history entry keeps the readable one).
- An unknown or expired key opens the page without its parameters and says so ("This link has expired or is not
  available").
- Copy-link actions share the opaque link once the service has stored its key (`Links.share`).
- Notifications and tasks open through the router, so each click makes a key: their links always open while the item
  exists. Links the service will send by e-mail (later) are minted by the service with `item_ref` and no expiry.

### 3. No personal data in URLs
- API reads whose filters can hold personal data (golden record search, quarantine and pair search, audit search,
  users) take them in a POST body; GET keeps only IDs, paging and codes.
- Built 2026-12-23: any GET with a query can be sent as `POST <path>:search` with its parameters in the body; the console sends
  every read with search text or attribute values that way (`util/api.js`), and one filter answers it as the GET, under the same
  roles. A CI check fails when the console puts one in an address.
- A CI check scans the console's network calls in the e2e run for query strings carrying the test fixtures' phones,
  e-mails and names.

- **A link opened the moment it was made (2026-12-21):** the tab that made the key saves it in the background, so another
  tab can ask for it first. "Not found" is asked again after 0.5, 1 and 2 seconds before the link counts as expired
  (`util/links.js`); found in CI, where the record link opened in a second session failed now and then.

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
