# Change: saved-list-views

Author: Mohamed · Status: **approved 2026-12-15** (the product owner asked for it now, before the plan continues;
views per user only) · Milestone: M4 (console), with M1 (control-plane API)

## Why

On the list pages, filters stay set when the user comes back later, so a page often opens filtered without the user
noticing. The product owner wants (2026-12-15):

1. A list page returns to its original state when the user leaves it, unless the user pinned the filters.
2. On every data list, "Save as view" with a name; the user's views appear in the views menu next to "Standard",
   as in SAP Fiori's variant management.

Today Open requests keeps views in the browser's local storage and Golden records keeps its filters per repository in
local storage; neither follows the user to another browser, and nothing resets.

## What changes

### 1. Views in the service (control plane)
- Flyway V19: `ui_view(id UUID PRIMARY KEY, owner TEXT, page TEXT, name TEXT, state JSONB, created_at, updated_at,
  UNIQUE (owner, page, name))`.
- `GET /api/v1/ui-views?page=<page>` → the caller's views for that page, by name. Only the caller's: a view is never
  shared, listed for, or readable by another user (no admin read either: there is nothing in it to govern).
- `POST /api/v1/ui-views` `{page, name, state}` → saves the view; the same name on the same page replaces it.
- `DELETE /api/v1/ui-views/{id}` → deletes the caller's own view (another user's id is 404). A deleted view is gone:
  it is a personal preference, not master data or audit.
- Limits: `page` is a console page key (`^[a-z][a-zA-Z0-9.-]{0,63}$`), `name` 1–60 characters without control
  characters, `state` a JSON object of at most 8 KB, at most 50 views per user and page.
- The state holds UI parameters only (tab, search text, filters, sort, columns): never record values. What a view
  then shows is authorised by the page's own API calls, as for any filter.

### 2. Console
- One shared helper (`util/views.js`) for every list page: the views menu (Standard, the user's views, Save as view,
  Delete the current view), the save dialog, the pin, and the reset. Each page gives it three functions: `capture()`
  (its state), `apply(state)` and `reset()` (its standard state).
- Reset: when the user opens a list page again after leaving it, it starts from Standard (filters, search, tab and
  sort cleared; the current view is Standard). Columns chosen with "Adapt" and the repository picked stay: they are
  layout, not filters.
- Pin: a pin button next to the views menu ("Keep my filters"). Pinned, the page reopens as the user left it. The pin
  and the last state are kept per page in this browser (a per-browser convenience, like the theme).
- Saved views come from the service, so they follow the user to any browser; Open requests' local views are moved to
  the service the first time the page opens, then removed from local storage.
- Pages with the views menu, the pin and the reset (as built): Golden records, Open requests, Job runs, Match
  detection, Quarantine, Data quality tests, Reference data, New request (templates catalog), Templates, Audit log,
  Users, API management. Golden records and Job runs keep their preset views (Needs review, Low quality; Failed,
  Active, Mine) after Standard.
- Pages with the reset only (a search box and facets, or a page inside a domain), pinned or not through
  their own state: Broadcasts, Data sync, Reports, Domains, Workflows, Domain overview, Reference list.
- Not yet: Connections (its search is not bound to a model); editors (template studio, DQ editor) and single-record
  pages are not lists and keep their state.

## Out of scope
- Shared or public views, a default view per user, and views for another user: later, if asked.

## Verification
- Service: `ViewTest` (own views only, replace by name, delete own only, limits, signed out is 401) and the contract
  test (every operation in the OpenAPI file is served); `mvn verify` in CI.
- Console: build; in the harness, on each page: set a filter, leave and come back → Standard; pin, leave and come back
  → kept; save a view, reload → in the menu, applying it restores the state; delete it. English and Arabic.
