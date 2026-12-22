# Feature coverage — every prototype feature, where it is built

Status: **living document** (started 2026-11-29, Mohamed: "every feature
we added goes into production; nothing is dropped").

The approved OpenUI5 prototype (`repoio-ui/design-reference/openui5-prototype`)
and `docs/ui-pages.md` are the feature contract. This file maps **every
page and cross-cutting feature** to the milestone that builds its
**backend** (APIs, tables, jobs) and its **console screen** (OpenUI5,
M4 onward), and tracks production status.

Rules:

1. A milestone is not done while one of its rows here is open.
2. A feature leaves this list only by a written decision (ADR or a dated
   note in the row). Deferred features stay here with their reason.
3. A new prototype feature adds its row in the same change.

Status: ⬜ not started · 🟨 in progress · ✅ done (verified) ·
⏸ deferred by decision.

**Buttons (2026-12-22, Mohamed):** a button either works or is not offered. A handler whose backend is not built is listed in
`repoio-ui/console/webapp/model/pages.json` (`later`): left out on a live page, disabled with its milestone on a pending
one. It leaves the list in the change that builds it.

## Pages

| # | Area | Page / feature (prototype) | Contract | Backend | Console | Status |
|---|------|----------------------------|----------|---------|---------|--------|
| 1 | Access | **Sign-in page** (console sign-in calls the API — repoio-ui/console): user name, password, language, forgot / change password, lockout, first-sign-in password change | ADR-0026 | M1 (local accounts) · M5 (Entra ID on the same page) | M4 | ✅ API (M1) and the prototype's sign-in page on the API, Arabic and English (console e2e in CI) |
| 2 | Home | Counts per domain, my open items, pipeline health, inbox badge, pinned announcement strip, welcome banner | ui-pages §1, J1 | M1 (requests) · M3 (golden counts, health) · M4 (announcements) | M4 | 🟨 prototype Home on the APIs: approvals waiting, quarantine, steps, recent repositories, pipelines from uploads, merge candidates; announcements and steward notes open; the approvals card lists the open requests and decides them through the API (2026-12-22) |
| 3 | Home | Guided tours per role, page tours, preview as another role, best-practice guide per page, user guide | prototype shell | M4 (per-user "seen" flags in the profile API) | M4 | ⬜ |
| 4 | Feeds | Activity stream (permission-filtered), follow domain / record, Announcements tab | ui-pages §3, J13, ADR-0012 | M3 (activity projection over existing events) · M4 | M4 | ⬜ |
| 5 | Feeds | Discussions: posts to a domain channel, comments, likes, @mentions | ADR-0012 | M4 | M4 | ⬜ |
| 6 | Shell | Notification tray (Needs you · Conversations), unread count | ui-pages §Components, ADR-0012 | M4 | M4 | ✅ requests, lists and templates waiting for me; comments and decisions on my work; unread count; pairs and write-back conflicts join with their slices (M7, M9) |
| 7 | Shell | Global search in the top bar, grouped results, Arabic-aware, IDs and phones in any format | ADR-0014 | M2/M3 (OpenSearch projection) · M4 (`GET /search`) | M4 | ⬜ |
| 8 | Shell | Side navigation from server-filtered APIs, collapsed rail, RTL / LTR, language switch | ui-pages §Shell | M4 | M4 | ⬜ |
| 9 | Favorites | Awaiting my approval · My repo · My requests (personal shortcuts) | ui-pages §4 | M1 (the same request filters `mine`, `waiting for me`) | — | ⏸ page deferred 2026-11-29 (Mohamed). The approver inbox stays reachable from the top-bar inbox and the *Waiting for me* tab of Open change requests (row 18). |
| 10 | Domains | Domain management: domains, repositories (one or more per domain, ADR-0001), ID prefix, owner, status, connection details for data platforms (ADR-0006) | ui-pages §4, ADR-0001, ADR-0006 | M1 (repository registry) · M9 (connection details) | M4 | 🟨 registry + read API done: one repository per domain (`customer-master` … `store-master`, Flyway V3) |
| 11 | Domains | Domain overview (Fiori overview page: KPI cards, DQ vs target, match queue, quarantine, repositories, sources donut) | ui-pages §4 | M3 | M4 | 🟨 live from the APIs (repositories, golden counts, quality, queues); sources donut follows source statistics |
| 12 | Domains | Create domain = request to platform admins; Create repository (draft → sources → match model → publish); Add data source | ui-pages §4 | M1 (registry) · M9 (sources) | M4 | 🟨 Create repository (draft until a model is published) through the API (model-driven-mastering); Create domain stays a request (closed enum) |
| 13 | Domains | Repository page (general, attributes with matching role and survivorship, golden records, data sources, tables, **sensitive data access** and classification) | ui-pages §4, ADR-0022 amendment | M1 · M3 · M5 (access) | M4 | 🟨 live: assigned model, its attributes, thresholds, source priority; sensitive data access with M5 |
| 14 | Domains | Source table page (Datasphere pattern: columns, associations, DQ review, dependents, data preview with errors); associations as a data model view with suggested links (`source-table-model-view`) | ui-pages §4 | M2 | M4 | ⬜ |
| 15 | Golden records | List per entity: repository choice, KPIs, visual / compact filters, editing-status tabs, compare 2–3 records, open-CR link, "Request a change" | ui-pages §2, J2 | M1 (501 until M3) · M3 (Iceberg reads) | M4 | 🟨 backend and the list on the API (KPIs, filters, tabs, request a change); columns and filter fields are the repository's model attributes (openspec/changes/grid-lists); record rating (row 49) and compare open; export of the filtered list (CSV, at most 10,000 records) |
| 16 | Golden records | Record object page: one DQ score with rating and match confidence, provenance behind "Show sources", missing required values, open-CR banner, history, relationships, masking with audited reveal | ui-pages §2, ADR-0022 | M3 · M5 (masking, reveal audit) | M4 | 🟨 prototype record page on the API: values, survivorship per field, source records, history, open-request banner, masking from the API; relationships and audited reveal open; lineage section with the customer journey and column lineage from the record API (openspec/changes/customer-journey-lineage) |
| 17 | Golden records | Column-level lineage page | ui-pages §2 | M3 | M4 | 🟨 source fields (flow mapping) → staged records → golden record, from the record API; downstream consumers open (M9) |
| 18 | Requests | Open change requests: tabs, visual / compact filters, saved views, bulk delegation of my tasks, age, SLA | ui-pages §4, J4, ADR-0019 | M1 (states, filters) · M7 (steps, SLA, delegation) | M4 | 🟨 prototype page on the API (tabs, filters, M1 steward step); SLA and delegation with M7 |
| 19 | Requests | Request page: process flow with delegation cards, "what changes" summary, duplicate check outcome, write-back conflict review, approve / send back / reject, discussion, audit with template and workflow versions | ui-pages §4 | M1 (approve / reject, history) · M3 (duplicate check) · M7 (steps, delegation) · M9 (write-back) | M4 | 🟨 prototype page: process flow, values, approve / reject / withdraw with If-Match, history from the API; send back and delegation with M7 |
| 20 | Requests | Templates catalog: role-filtered, grouped by domain, favourites / recent / not available | ui-pages §4, J3 | M1 (next slice) | M4 | 🟨 the published templates of the registry, favourites, recent, not available; nothing ships with the platform; every signed-in user sees every domain until role→domain grants (M5) |
| 21 | Requests | Request form: studio renderer, required-fields counter, autosaved draft, expected duration, duplicate check once required fields are filled | ui-pages §4, ADR-0015 | M1 (next slice) · M3 (duplicate check) | M4 | 🟨 the form is drawn from the published template, lists hold the approved values of the template's system, autosaved draft, duplicate check on the server; tables and attachments open; expected duration needs SLAs (M7) |
| 22 | Requests | Template authoring list (same screen for all, create locked without `tpl.author`) and the template studio | ui-pages §4, ADR-0015 | M1 (next slice) | M4 | 🟨 list and studio on the registry: fields of the published model, list bindings, request fields, conditions, draft → review by another steward → published → next version, archive and restore; author role is the data steward until M5; tables and attachments open |
| 23 | Requests | Reference data: lists per (domain, system), hierarchies, codes per system, proposed → approved → retired, origin = source sync or Excel | ADR-0017 | M1 (next slice) · M9 (source sync) | M4 | 🟨 lists per (domain, system), hierarchies, codes per system, Excel template and upload with a check per row, approval by the list's owner or backup, retire; source sync is M9 |
| 24 | Relationships | Relationships list with bulk upload | ui-pages §4, J12 | M1 type catalog · Ontology track | M4 | ⏸ deferred 2026-11-29 (Mohamed) |
| 25 | Relationships | Relationship builder | ui-pages §4, J12 | Ontology track | M4 | ⏸ deferred 2026-11-29 (Mohamed) |
| 26 | Data quality | Test cases: repository gate and source tests, visual builder or Python, runs, failing records | J10 | M3 (Great Expectations) · M8 (Python tests) | M4 | ⬜ |
| 27 | Data quality | Alerts: rules, routing (in-app, email, Teams), fired alerts | J10 | M6 | M4 | ⬜ |
| 28 | Stewardship | Match detection: pair review, score breakdown, confirm / reject, OR-Tools suggestions (thresholds, blocking, assignment, clusters) | J5, ADR-0013 | M3 | M4 | 🟨 pairs from Iceberg in the prototype page; confirm / reject recorded (steward_action) and applied by the mastering job; both records in full with what is the same or similar marked (2026-12-22); score breakdown per field, assignment and OR-Tools open; a batch confirm sends every pair; assigning a pair to a steward open |
| 29 | Stewardship | Quarantine: inspect, resolve, reprocess | J10 | M3 | M4 | 🟨 held records from Iceberg; release / discard applied by the mastering job; correct and reprocess open |
| 30 | Stewardship | Models & rules: attributes, match, segments, consolidation, survivorship (2026-12-20, Mohamed: the request check tab, the impact test and the parts the platform did not save removed; the duplicate check of request forms is set on the template and scored with the model — plan, deferred list) | J5 | M3 | M4 | 🟨 create a model, add its own attributes with type, sensitivity and masking rule (ADR-0028), required ones, comparisons, thresholds, source priority, publish (model-driven-mastering); match roles per attribute and segment, separators, common words and their cost (match-rules-in-model), segments in one tab, re-match preview and apply (rematch-with-model), a moving record previewed in a popup: what From and To have in common and what will be merged (rematch-move-compare), training of the weights with precision and recall on steward decisions (match-training); the domain configuration's comparisons / blocking / training part removed from the screen (match-training §4, 2026-12-13); per-segment thresholds, request check and impact test later |
| 31 | Ontology | Ontology page: one screen (owner's request, 2026-12-20) — a helicopter view of every domain: every golden record a dot, in the groups the user picks per domain in the side panel (default: customers by governorate → city), with what marks a shared value also picked by the user, coloured by quality band, a pin on records sharing a value with another golden record (lines between them in an opened city), a Relations line saying there is no relation yet (governed relationships draw their lines when the builder exists), a search across the domains that flies to a record, a side panel (figures, places ranked, the picked place or record, review queue, admin). Groups and counts come from the domain summary (`GET /goldenRecords/{domain}/map`), a user's grouping is counted live on request; an opened group reads one page of its records (openspec/changes/ontology-helicopter-view). Still open with the ontology track: concepts and their definitions, rules, inferences and impact on this same screen; SPARQL; the time slider; unusual networks in Match detection; asking in Arabic in the MCP server  Since 2026-12-20 (§8, owner: one screen): a domain's possible duplicates, data problems and shared values as one network replace the map of every domain. Since 2026-12-22 (§10): a record with a data problem is drawn inside its own group, in its colour, with the problem named.| J11, ADR-0023 | Ontology track | M4 | 🟨 |
| 32 | Workflows | Workflows list | J7 | M7 | M7 | ⬜ |
| 33 | Workflows | Workflow designer: step cards, field mapper, code editor, validate, version, publish, BPMN export; OR-Tools routing and SLA suggestions | ADR-0002, ADR-0019 | M7 · M8 (Script) · M9 (Write-back) | M7 | ⬜ |
| 34 | Analytics | Reports list, report page, report studio | ARCHITECTURE §2.8 | M10 (proposed) | M10 | ⬜ |
| 35 | Analytics | Broadcasts: schedules, recipients, PDF / PPTX / XLSX exports in the Node worker | ADR-0003 | M10 (proposed) | M10 | ⬜ |
| 36 | Admin | User management: org tree, employees, users, sync from Entra ID / SuccessFactors, **Excel import**, roles direct and inherited, effective access, access reviews, lock, last-admin guard | ADR-0009, ADR-0026 | M1 (local users, Excel import) · M5 (sync, Entra ID) | M4 | 🟨 prototype page on the API: users, import checked and committed by the API, roles, password reset; org tree from teams; sync, unit roles and access reviews with M5; lock and unlock through the API (system-settings); validity dates, sync, org-unit roles and reviews open |
| 37 | Admin | Roles & access: roles, permissions, domain grants, assigned users and org units (template author on users or teams), preview access | ADR-0009 | M1 (roles) · M5 | M4 | ⬜ |
| 38 | Admin | System configuration: authentication, email, regional defaults, custom properties, data retention | J18 | M5 | M4 | 🟨 sessions and backup on the API (openspec/changes/system-settings); email, regional defaults, custom properties and retention open |
| 39 | Admin | Announcements: draft → audience → window → publish, pin, retire, history | ui-pages §7 | M4 | M4 | ⬜ |
| 40 | Admin | Audit log: filters, before / after, open object, CSV export | J18 | M1 (append-only tables) · M5 (hash chain, WORM) | M4 | 🟨 `GET /api/v1/audit` (sign-ins, requests, steward decisions) in the prototype page; hash chain and WORM with M5 |
| 41 | Integration | Connections: C4C, ERP / HANA, SQL Server, CSV / Excel, custom REST API; token in the secret store, health, used by | ADR-0016 | M9 | M9 | ⬜ |
| 42 | Integration | API management: catalog, access tokens (Admin only), webhooks, MCP exposure, usage & limits; API reference (Swagger UI) | J16 | M1 (OpenAPI) · M5 | M4 | ⬜ |
| 43 | Integration | Data sync: configurations, schedules, field mappings | ADR-0007, ADR-0008 | M2 · M9 | M4 | 🟨 flows map source fields to model attributes and deploy through the API; sources kept as they are (uploads, C4C pull paged, resumable); schedules stay in Airflow |
| 44 | Integration | Data jobs: runs and streams, run page, consumer lag, replay | J10 | M2 · M3 · M6 | M4 | 🟨 uploads and C4C pulls as runs; every Airflow run of Repo.io's DAGs, failed ones with their reason (openspec/changes/raw-before-repository); Run now; upload from Connections › CSV / Excel uploads; stream status open |

## Cross-cutting

| # | Feature | Contract | Milestone | Status |
|---|---------|----------|-----------|--------|
| 45 | Masking of sensitive values unless the user or team has access to the repository; restricted reveal with a reason, audited; masked values not searchable | ADR-0022 amendment | M1 annotates · M5 enforces | 🟨 annotations in every domain schema; golden reads mask by classification and role (repository access in M5) |
| 46 | `prompt_shield` on every MCP response | ADR-0025 | M5 | ⬜ |
| 47 | Latin digits in both languages, Arabic RTL and English LTR on every screen | ui-pages, CLAUDE.md | M4 | ⬜ |
| 48 | Compact filter bar first on list pages, visual filters one click away | ui-pages §Layout | M4 | ⬜ |
| 49 | Record rating (stars, factors, rule version) | prototype golden records | M3 | ⬜ |
| 50 | Request numbers `CR-<year>-<number>`, one sequence for all domains | M1 spec | M1 | 🟨 |
