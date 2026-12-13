# ADR-0032 — Opaque console links (app-state keys, as SAP Fiori does)

- Status: **accepted** (2026-12-12, Mohamed: "الرابط نفسه يبقي مشفر زي ال SAP"; link lifetimes: "ماشي")
- Spec: `openspec/changes/opaque-console-links`
- Amends: `docs/ui-pages.md` (routes), `docs/user-journey.md` (shared links), ADR-0022 (security), `SECURITY.md`.
- Does not change: authorization is decided by the server on every API call (CLAUDE.md §6 rule 9, ADR-0022); the
  session cookie (ADR-0026).

## Context

Console links show what a user is looking at: a master ID (`#/golden-records/customer-master/GR-C-000184`), a
repository, a change request number, filters and search text in `?query`. The product owner wants the link itself to
be unreadable, as in SAP Fiori.

SAP does not encrypt its links. A Fiori link keeps the app readable (`#Customer-display`) and replaces the parameters
with a random key (`sap-xapp-state=…`); the parameters are stored on the server under that key. Nothing in the link
can be decrypted, because nothing is in it.

## Decision

1. **Page readable, parameters opaque.** A console link is `#/<page>?s=<key>`: the page name stays (it names a
   screen, not data), every parameter (IDs, repository, filters, search text, tabs) lives on the server under `key`.
   A page without parameters (`#/domains`) has no key.
2. **The key is random, not encrypted.** 128 random bits, base32 (26 characters); it carries no data, so there is no
   encryption key to manage, rotate or leak.
3. **Stored in the control plane.** Postgres table `ui_app_state` (key, payload JSON, created_by, created_at,
   last_used_at, expires_at). Payloads are UI parameters only, never record values.
4. **A key is not a permission.** Opening a key needs a signed-in session; the page's own API calls are authorized as
   today, so a shared link shows a colleague only what their own role allows. Keys are read by any signed-in user so
   links can be shared, as in SAP; each read is not audited (the API calls the page makes are).
5. **Lifetime, two kinds of link:** a navigation link (made while moving through screens, copied to a colleague)
   expires after 90 days without use; a link the platform sends (notifications, approval tasks, announcements) does
   not expire while the item it points to exists — change requests are never deleted, so their links always open.
6. **No personal data in any URL**, console or API: search text and filters that may hold a phone, a national ID, an
   e-mail or a name go in a POST body, not a query string (URLs are kept in browser history, proxy and server logs).
7. **Old readable links** typed or bookmarked are replaced in place by their opaque form when opened (amended 2026-12-13,
   as built: the router still reads them, so nothing breaks, and the address bar never keeps them).

## Consequences

- Every navigation goes through one layer under the router (`util/links.js`): routes and navigation calls are unchanged,
  the address bar shows the page and the key.
- Back/forward, bookmarks and sharing keep working: one key per route for the tab; another tab may make another key
  for the same route, both valid.
- One extra API round trip when a link is opened (resolve the key), cached in the session.
- OpenUI5 has no Fiori launchpad app-state service (that is `sap.ushell`, SAPUI5 only): we build the small equivalent.
