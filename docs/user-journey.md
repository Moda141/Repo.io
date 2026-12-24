# Repo.io — User Journeys (platform-wide)

> Companion to ARCHITECTURE.md (the architecture source of truth).
> This file adds what ARCHITECTURE.md deliberately does not hold: the
> persona-level, step-by-step experience of using the Repo.io console.
> On any conflict, ARCHITECTURE.md wins — report the conflict, then fix this
> file.

**Scope:** human users of the OpenUI5 console (Discover · Workbench ·
Admin). AI-agent interaction via MCP is a machine interface, not a user
journey — it is owned by M5 and the `repoio-mcp-identity` skill.

---

## 1. Personas

| Persona | Who (Nahdet Misr context) | What they do in Repo.io |
|---------|---------------------------|--------------------------|
| **Requester** | Business user in a domain team — Sales Ops, Procurement, Publishing (product/author), HR, Retail | Creates change requests from templates; tracks their progress |
| **Approver** | Line manager or domain owner | Acts on ChangeRequests from the Inbox; approves / rejects with comment |
| **Data Steward** | Master data steward | Reviews potential matches, curates golden records, authors request templates, builds governed relationships |
| **Data Engineer** | Data / platform engineer | Monitors pipelines and DQ, develops governed Python tasks |
| **Admin** | Platform administrator | Manages connections, roles/domain grants, platform health |
| **Consumer** | Apps, BI, external platforms | Reads golden records via API / Trino / Iceberg federation — mostly outside the console; listed to keep serving paths honest |

One human may hold several personas (a steward is often also an
approver). Visibility always follows the roles in their token — never
the persona label in this file.

## 2. Cross-cutting UX rules (apply to every journey)

1. **Authorization is server-side, everywhere.** The UI renders what
   the API returns for the caller's roles — hiding rows client-side is
   presentation, not authorization.
2. **RTL is first-class.** Arabic RTL and English LTR must both work on
   every screen in every journey; a journey passes only in both
   directions.
3. **No hardcoded strings** — i18n resource bundles only.
4. **Every state change is audited** (who, what, when, which version) —
   the UI never claims an action that the audit trail cannot confirm.
5. **The UI owns nothing**: entity definitions, domains, reference
   lists, workflow rules all come from APIs.
6. **Empty / loading / error states are part of the journey** — each
   screen must handle all three gracefully (e.g. "no templates match
   your grants" is a valid, friendly state, not a blank page).
7. **The console shell is locked:** a Tool Page Layout —
   `sap.tnt.ToolPage` + `sap.tnt.SideNavigation` with its built-in
   search — on the **Morning Horizon** theme (`sap_horizon`, ADR-0035). Navigation
   items render from the same server-filtered APIs as page content;
   the shell is presentation and owns no authority.
8. **People are avatars with a quick view, never a name in text.** An
   owner, approver, requester or "run as" is rendered as an avatar;
   hovering or focusing opens a quick view (name, role, team, contact).
   The name lives in the tooltip and the quick view, not in the cell.
   A non-person owner (an app registration) is a square app avatar with
   its name as the tooltip.

### Page names

Journeys use task language; the console page names are fixed in
`docs/ui-pages.md`. Mapping: Dashboard = **Home** · Discover =
**Explore** · Inbox = **Awaiting my approval** (+ the top-bar inbox
badge) · Pipeline runs = **Data jobs** · review queue = **Match
detection** · Connections hub = **Connections**.

## 3. Journey map → milestones

| # | Journey | Persona(s) | Lands with |
|---|---------|------------|------------|
| J1 | Sign in & land on the Dashboard | all | M4 (UI), M5 (Entra ID auth) |
| J2 | Discover & inspect a golden record | Requester, Approver, Consumer | M4 |
| J3 | Create a change request from a template | Requester | M1 (APIs), M4 (UI) |
| J4 | Approve or reject a request | Approver | M1 (state flow), M4 (UI), M7 (workflow execution) |
| J5 | Review a potential match | Data Steward | M3 (match data), M4+ (queue UI) |
| J6 | Author & publish a request template | Data Steward | M1 (registry), M4 (UI) |
| J7 | Design & publish a workflow | Data Steward, Admin | M7 |
| J8 | *Retired — no Python Workspace screen (ADR-0004)* | — | — |
| J9 | Administer connections & write-back | Admin | M9 |
| J10 | Monitor pipelines & data quality | Data Engineer | M2/M3 (jobs), M4 (runs UI) |
| J11 | Browse the ontology | Data Steward, Approver | Ontology track |
| J12 | Build & govern entity relationships | Data Steward | M1 (type catalog + CR path), M4 (builder + list UI), Ontology track (RDF materialization) |
| J13 | Stay informed: feeds & announcements | all | M4 (feeds page, Home strip, authoring UI) |
| J14 | Analyse & broadcast reports | Data Analyst, Data Steward, Manager | M4 (reports, studio, broadcasts UI); reports API + governed views (M5 grants) |
| J15 | Configure a data sync (replication flow) | Data Engineer | M2 (pull / push ingest, raw layer), M4 (UI) |
| J16 | Manage API access (tokens, webhooks, MCP) | Admin, Data Engineer, Consumer | M5 (identity, tokens, MCP), M4 (UI) |
| J17 | Manage users, org units & roles | Admin | M5 (Entra ID, directory sync, RBAC), M4 (UI) |
| J18 | Configure the platform & read the audit log | Admin, Auditor | M5 (settings, audit API), M4 (UI) |

A journey is "available" only when its milestone's acceptance criteria
in `docs/milestone-plan.md` pass — never before.

---

## J1 — Sign in & land on the Dashboard

1. User signs in (SSO / Entra ID in M5; local auth in earlier dev
   milestones) and lands on the Dashboard.
2. Dashboard shows: golden-record counts per domain, open requests
   assigned to them, recent approvals, pipeline health summary.
3. The Inbox badge counts requests awaiting their action (as
   requester or approver).
4. Primary entry points: **New request** (→ J3), **Discover** (→ J2),
   **Inbox** (→ J4).
5. Language switch (Arabic ↔ English) flips RTL/LTR live; choice is
   remembered per user.

*Edge cases:* no grants at all → the dashboard explains who to contact,
not an error. Session expiry mid-action → the draft is preserved where
the API supports it.

## J2 — Discover & inspect a golden record

1. User opens **Discover** and browses or searches entities (Customer,
   Vendor, Product, Author, Employee, Store) within their granted
   domains. **Golden records** has one page per entity in the
   navigation (Customers, Vendors, Products, …), shown only for the
   domains the user's role grants. Each page picks one of the domain's
   repositories (ADR-0001) and takes its columns, filters, saved views
   and KPIs from that repository's model: a vendor shows its tax number
   and bank accounts, a book its ISBN, grade and price. A domain with no
   repository yet, or a draft repository, says so instead of showing an
   empty table.
2. Results list shows canonical name/code, source count, last change
   timestamp.
3. Opening a record shows the **golden record view**: attributes,
   contributing source records, match confidence, lineage, and the
   field-level **change history** with provenance (source, timestamp,
   rule version).
4. The user sees *why* each field holds its value — survivorship
   decisions are visible, not magic.
5. If the record needs a correction, the path is explicit: **Request a
   change** (→ J3, pre-filled with this record). Golden records are
   never edited inline.
6. The record image works the same way: the header image opens *Add /
   change the image*, the user pastes an https link to an image (checked
   in the browser: secure link, it opens an image, at least 64 × 64 px)
   and a reason, and a change request on `image_url` goes for approval;
   a banner shows the pending request and the current image stays until
   it is approved. After approval the server downloads the image once
   (https only, PNG / JPEG / WebP up to 5 MB, no SVG, no internal
   addresses), removes its metadata and serves its own copy from the
   media store (spec: `type/recordImage.json`).
7. Every golden record carries a **rating** (0–5 stars, score 0–100)
   made when it is read from five checks of equal weight — quality 85% or more,
   sources agree on 80% or more of the values, held by two or more sources,
   changed in the last 90 days, no open request or possible duplicate. The list,
   the record and the repository page show the stars; *How the rating is
   calculated* lists the checks met and not met and the rule version.
   The console never computes or sets it (spec: `type/recordRating.json`).
8. From **Domain management** the user opens a **repository** (its
   model and match model, attributes with their matching role and
   survivorship rule, golden records, data sources and tables) and a
   **source table** (general details, columns with PII and their
   attribute definitions, associations, business purpose, data quality review, dependent
   repositories, and a data preview with the rows that failed a check).
   Both are read only, except a source table's links to other source tables: stewards and admins add them in its
   Associations or in the data model window, by hand or from a suggestion.

*Edge cases:* search with no results → suggestions (spellings, filters);
record under stewardship review → banner showing review state; a link
that is not https or does not open an image cannot be sent; a draft
repository shows no golden records and no connection details.

*Screens:* the list is a Fiori List Report (variant, filter bar with
Adapt Filters and Go, records table); the record is a Fiori Object Page
(header facets, anchor bar with sub-sections, every value linked to its
winning source and rule); **lineage** is column level — source tables
(C4C, S/4HANA, files) through ingest, standardise and match to the golden
table and its consumers (views, change topic, write-back, reports, MCP),
with this customer's values on the traced columns.

## J3 — Create a change request from a template

1. User opens **New request** (Dashboard / Inbox) and lands on the
   **Templates catalog**.
2. The catalog shows only the templates the user's role grants allow —
   filtered server-side, grouped by domain.
3. Selecting a template opens the request form, pre-filled from the
   template; fields validate against the `repoio-spec` entity schema,
   and reference-list fields are dropdowns served by the
   (domain, template's target system) reference-data API — governed
   values are never free-typed. The target system comes from the template,
   and so does the account type for a C4C template; the requester does not
   choose them. On an ERP template the account type is a field of the form
   (ADR-0015).
4. **Duplicate check** (required on creation and custom templates, ADR-0015 §1c):
   the form surfaces potential matches against existing golden records —
   similar names within the template's account type, and the same phone,
   tax number or national ID anywhere in the domain;
   the user confirms "not a duplicate" or links the request to the
   existing record. Submitting with an unresolved flagged match is
   rejected or routed to review.
5. The workflow is resolved from the template: the published workflow
   whose Template step names it (ADR-0015 §1e); the user does not choose.
6. Submit → ChangeRequest created; confirmation shows the request id,
   the workflow, and the expected approvers.
7. The request records template id+version and workflow id+version in
   its audit trail.

*Edge cases:* form validation errors inline per field; no published
workflow → the template explains the gap instead of
dead-ending (no published workflow uses the template); reference list
empty for the (domain, system) pair →
message to contact the steward, never a silent empty dropdown.

## J4 — Approve or reject a request

1. The approver opens their **Inbox** (or **Open change requests ›
   Waiting for me**) and sees requests awaiting them, with requester,
   domain, template, current step and the SLA of their task. A request
   they submitted themselves is flagged: another approver must act.
2. Opening a request shows the requested change as a **diff against
   the current golden values**, plus the requester's justification.
3. Approve, **Send back** to the requester, or **Reject** (a comment is
   mandatory to send back or reject). A request sent back returns to
   the requester, who corrects and resubmits it, or withdraws it.
4. The next step follows the request's workflow: next approver, or
   execution.
5. On final approval: the change flows through the governed MDM path
   into the golden record — and, **only when the workflow contains a
   Write-back Task** (§2.4), back to SAP C4C / SAP ERP. Write-back
   conflicts (source changed since Repo.io read it) route to review,
   never a silent overwrite: the reviewer sees three values per field
   (last read, now in the source, approved) and chooses write anyway
   (audited override), keep the source value, or send back (ADR-0021).
   A business error from the target system is not retried and becomes
   a task; a temporary outage waits as *Waiting for system* and resumes
   on its own.
6. The requester sees the outcome in their own Inbox view of the
   request; every transition is audited.

*Edge cases:* request modified since it landed in the Inbox → the
approver sees the new version and old approval is void.

*Delegation and SLA (ADR-0019):* a task delegated (out of office, or by
the owner) or assigned to someone else is handled by that person, shown
"on behalf of {owner}", but its SLA keeps counting against the **owner**
and the clock never restarts; escalation goes to the owner. The new
handler must hold the domain grant, must not be the requester or an
earlier approver of the same request, and must not be out of office.
For a team step, the team lead owns unassigned tasks and applies the
routing proposal (Auto-assign); the member a task is first assigned to
becomes its owner.

## J5 — Review a potential match

1. The Data Steward opens the **review queue** of potential matches
   (scored pairs from Splink, ordered by score).
2. Opening a pair shows the two records side by side with field-level
   comparison and the match score breakdown.
3. Decision: **confirm match** (records merge under survivorship
   rules), or **reject** (records stay distinct). Either way a note may
   be added.
4. Decisions feed back into match-quality evaluation (M3 metric) —
   steward decisions are ground truth, not just clicks.
5. **Match detection screen:** the queue and the comparison side by side
   (Flexible Column Layout). Four views of the queue: consolidation
   pairs (Splink review band, including groups of three or more
   records), change requests the duplicate check stopped, decisions
   waiting for a second steward, and recent decisions. The comparison
   shows both records field by field with Splink's level and weight per
   comparison, a chart of how the prior and each comparison add up to
   the probability, the golden record after the merge (survivorship
   preview, with the record to keep), and what the decision changes.
6. **Batch and four-eyes:** pairs at 0.93 or more with no warning can be
   confirmed together, up to 50 at a time, each audited and labelled on
   its own. A second steward approves merges of groups, of records with
   different national IDs or with an open change request, and releases
   of requests stopped by matching numbers. Nobody releases their own
   request or approves their own first decision. Not a match and defer
   need no second steward. Shortcuts: J / K next and previous,
   Shift + M merge, Shift + N not a match.
5. Every decision is audited with the pair id and score.

*Edge cases:* records merged in error are recoverable via change
history (unmerge is a governed change, not an undo button). A pair or a
stopped request **reassigned** to another steward keeps its first
assignee as the SLA owner; the clock continues (ADR-0019). Stewards do
not delegate.

**Match model, consolidation, request check and survivorship (Models & rules).**

1. The Data Steward opens **Models & rules**. There is **one match model
   per repository**: *Create model* takes a name, the domain, then a
   repository of that domain that has no model yet, and a description.
   The rules use the columns of that repository's model (including the
   columns the standardise step derives), never free-typed fields. The
   one model decides which records are the same entity and is used in
   three places, so they never disagree: consolidating the repository
   into golden records, checking change requests, and survivorship.
2. **Match** (shared): a Splink model over several fields, not the name
   alone — the name with governorate and territories, all phone numbers
   as one list (a number matches whatever field it was typed in), and
   the fields of each customer type (grades and subject, parent name,
   national ID, linked school or charity). A missing value adds no
   weight, so a column only counts for the records that have it.
   Blocking rules decide which pairs are scored. Weights are trained on
   labelled pairs; a version is approved only when precision and recall
   on those pairs pass the gate for the whole model and every segment.
3. **Segments:** customer types (teacher or supervisor, bookstore, call
   center, student, charity student — from the current C4C new-customer
   checks) are segments of a code column (`account_type`) inside the
   model. They share comparisons and training; each can have its own
   thresholds, whether it matches only its own segment or every
   segment, and exceptions (siblings: same parent name is not a
   duplicate). A value belongs to one segment only.
4. **Consolidation** (repository → golden records, in the M3 pipeline):
   three bands — auto-merge at or above the upper threshold (can be
   turned off), steward review in Match detection between the two,
   distinct below. Steward confirm / reject decisions become labelled
   pairs for the next training. Unmerge is a governed change request.
5. **Request check** (change request → golden records, and optionally
   source records not consolidated yet): the request's account type
   picks its segment. Similarity at or above the stop threshold stops
   the request ("Stopped: possible duplicate"); between the flag and
   stop thresholds it continues with a flag the approver must review.
   Number checks (phone on a golden record or in another open request,
   national ID, tax number) are each set to stop or to flag. Phone
   numbers are standardised first (+20, 20 and a leading 0 removed).
   A workflow's duplicate check step (J7) picks the model it runs.
6. **Survivorship:** per column — source priority (ordered list of the
   repository's sources), most recent, most complete, most frequent, or
   all values combined (list columns). Field groups (address and
   territories, phone numbers) survive as one block from one source.
   Values that failed data quality never win; a steward-locked value
   wins until a steward unlocks it; a tie-break settles draws. Every
   field decision writes the source, rule and model version to
   change_log. A preview shows the result on one golden record.
7. **Re-match preview** (openspec/changes/rematch-with-model): the draft's rules applied to every staged record
   into shadow tables; the results dialog lists per segment the records that join, leave and retire, and a sample of
   records that move. Each sample row has a **Preview** link that opens a second popup
   (openspec/changes/rematch-move-compare): what the golden record the record leaves and the one it joins (or "a new
   golden record") have in common, side by side with the record's own values, attributes that differ marked; the
   records together after the move and where they are now; how many of From's records leave with it and whether From is
   left empty (Inactive); the preview's score for the record. Closing it returns to the results; the preview is applied
   whole or not at all.
8. **Impact test:** the draft next to the active version — sample change
   requests (stopped / flagged / continues), pairs per consolidation
   band, and golden records whose values would change. Applying new
   survivorship to existing golden records is an optional governed
   backfill job after approval.
9. Edits are a draft version of the whole model; the active version
   keeps running until the draft is approved. Submit is blocked when a
   model has no comparison or blocking rule, or its thresholds overlap.
   A stopped request is released (with a reason, audited) or rejected
   by a steward in Match detection, never by the requester.

## J6 — Author & publish a request template

1. The Data Steward (holding the template-authoring role the Admin
   granted) opens template authoring in the Workbench.
2. Draft in the **template studio** (ADR-0015): choose the domain (the
   closed enum from ARCHITECTURE.md §3, the entity type, from the steward's
   granted domains only) and the **request type** (create · change
   selected fields · change status · change sensitive data · link
   records), which gives a starter layout; then the **source system**
   (C4C or ERP — also the system the request writes back to). The Fields
   pane lists that system's tables and columns (mapped to the model) and
   the request-only fields; a coded column becomes a reference list from
   Reference data management, seeded from the column's distinct values; for **C4C**, the **account type** the template is
   for is set on the account-type field once it is on the form (a teacher template carries only what a teacher needs; a C4C create
   template must have one). An ERP template leaves the account type as a
   field on the form — ERP validates it in its application layer.
   - Add fields from the `repoio-spec` schema to sections on the canvas;
     nothing outside the schema can be added.
   - Choose how each field is presented, from what its schema type allows:
     text, formatted phone / email / national ID, a reference list as a
     dropdown, searchable dropdown, radio buttons or value-help dialog, a
     **table** for an array (for example one row per sales area: sales
     org, distribution channel, division, with per-row terms), a record
     picker, an upload.
   - Tighten, never loosen: required, read-only, pre-fill, default, min /
     max rows, unique rows. Simple conditions only: show or require a
     field when another field equals, does not equal, is one of, or is
     filled.
   - **Custom fields** (ADR-0015 §1c): the author can start a custom
     template or add custom fields to a source one — names, type, a list
     bound to an existing reference list, *use in duplicate check*. They
     stay with the request, are never written back; a field needed as
     master data is proposed as a model attribute.
   - Settings: `match_check` (required on create and custom templates)
     and the fields it compares, required
     attachments. No workflow is chosen here: a workflow names the
     template in its Template step and must write back to the
     template's target system, or not at all (ADR-0015 §1e).
   - **Preview** the form in Arabic and English with the template's
     target system's lists, and **test submit** it: the same
     validation and duplicate check as a real request, without creating
     one.
3. **Author → Approve → Publish are separate RBAC actions**; a second
   steward approves before publish.
4. Publishing freezes the version; edits create version N+1 while
   version N remains retrievable for existing requests.
5. Archiving hides a template from new requests without breaking
   requests already created from it.
6. Visibility check before publish: preview which roles will see the
   template in their catalog (server-side rules, shown read-only).
7. **Reference-list maintenance rides the same authoring duty:** the
   steward maintains governed code lists per (domain, source/target
   system) in Reference data management — add, version, activate — so
   request forms (J3) always render governed values. Lists form
   **hierarchies** (ADR-0017): parent lists (territories under
   governorates) and levels inside a list (category → group); the
   steward sees each list as a tree and keeps a code per system. Values
   come from the list's origin only (ADR-0017 §1a): a sync from the
   source system, or an Excel upload whose template also carries the
   hierarchy (parent code, level) and system codes; the upload is checked
   row by row and its accepted rows become proposals a second steward
   approves. Values found only in a source column stay proposals and are
   never offered.

*Edge cases:* cross-domain or multi-domain template → rejected by the
API, and the UI explains why; pre-fill field invalid against the
current entity schema → blocked at save with the schema rule cited;
a schema-required field removed, made optional or hidden by a condition
→ the studio flags it and publish is blocked; a condition on a field not
on the form → flagged; a cascade (division under sales org) without its
parent on the form → flagged; removing an existing sales-area row in a
change request → submitted as a block of that sales area, never a
delete.

## J7 — Design & publish a workflow

1. The designer opens the **Workflow Designer** — the Repo.io flow
   designer (ADR-0002): step cards on a canvas, "+" on any path to add a
   step, properties in a panel beside it, a minimap for large flows. It
   starts with the **Trigger** and **Template**: exactly one request
   template, chosen from the published templates the user can see; the
   workflow's domain is that template's. The Trigger card sets which
   request types start the workflow (create, change, merge, deactivate)
   and which channels may submit them (console, API, AI agent via MCP,
   where the agent only drafts and the user submits); at least one of
   each is required, the server rejects a request from an unticked
   channel or type, and the caller's own grants apply on every channel. **New** starts from a blank canvas or as a
   **copy** of an existing workflow (a new draft v1; the original is
   unchanged).
2. The workflow is **pinned to a template version**. When a newer
   template version is published, the Template step says so; **Review
   upgrade** lists what changed (renamed / removed / added fields) and
   the steps that use them. Upgrading migrates renamed fields in
   mappings, scripts, conditions and validations; removed fields are
   flagged by validation, never dropped silently.
3. Compose with steps:
   - **Approval** — named people (one or more) or a team, any one or
     all; or **parallel groups** (every group decides at the same time;
     all must approve; one rejection rejects). SLA with reminder and
     escalation to a person or team. Controls: **return for rework**
     (the requester edits and resubmits to the same step, up to a
     maximum), **segregation of duties** (the requester is never an
     approver of their own request), **out-of-office delegation** (the
     approver's delegate gets the task). Branches *approved* /
     *rejected*.
   - **Validation** — a data quality rule (Great Expectations) on the
     template's fields, or a duplicate check (Splink) that runs a match
     model of the template's domain from Models & rules (its rules, stop
     and flag thresholds, segment by account type) against the chosen source (the domain's golden
     records or a source connection); branches *passed* / *failed*.
   - **Script** — choose the language (Python, or read-only SQL) and
     write the code in the step, with the template's field names offered;
     runs in the isolated workers as the requester (M8).
   - **Write-back** — source system, then map template fields to the
     target system's allowlisted fields in the side panel's **Mapping**
     section, with optional **transformations** per target field
     (constant, combine two fields, truncate, upper case, trim, default
     if empty) previewed on a sample request; code lists translated by
     reference data; conflict → review (execution M9).
   - **Notification** — in-app alert and/or email to the requester,
     earlier approvers, teams or people; subject and message in
     **Arabic and English** (each recipient gets their language; both
     are required). Awareness only.
   - **Condition** — branch on a template field or on an **output of an
     earlier step** (validation result / score, approval decision /
     approver / returns, script status, write-back status); **End**
     (completed / rejected / cancelled).
4. Every branch ends in an End by construction; removing a step removes
   its side branch after a confirmation.
5. **Test run** — pick a sample request, the requester and each
   approval's decision; the canvas highlights the path the request
   takes, and the panel lists every step's outcome (rules that fail,
   who approves after segregation of duties and delegation, escalation,
   the notifications in both languages) and the **write-back payload
   preview** (values after transformations and code translation, length
   warnings). Nothing is written, sent or approved. In the product the
   test run calls the workflow service; scripts run in the workers.
6. **Validate** runs definition checks (no template, no approver,
   fewer than two parallel groups, a missing message in either
   language, missing rule or comparison source, unmapped key fields,
   fields or step outputs that do not exist).
7. **Compare** the draft with another saved version: added and changed
   steps are marked on the canvas, with what changed per step.
8. **Submit for publishing**: the version is read-only and goes to the
   **domain owner** for approval, or to the **data governance board**
   when the owner designed the workflow. Approval publishes it (the
   previous published version is retired); sending it back makes it a
   draft again. Published workflows are immutable; running instances
   keep their version. The flow compiles to BPMN 2.0 for Flowable on
   publish; "Export BPMN" shows the result.
9. **Runs** shows the published version on the canvas with per-step
   numbers from the engine history (started, failed, waiting, average
   time, SLA breaches) and the requests waiting at a selected approval,
   each with its **owner** (accountable for the SLA) and who handles it
   (ADR-0019). For an approval step: **Auto-assign** proposes a team
   member for each unassigned task and a delegate for tasks whose owner
   is away without one (the lead applies it), and **Suggest SLA** shows,
   for each SLA option, the share of past tasks that would have been on
   time against a target, and applies the shortest option that meets it
   to the draft version.
10. Tag the workflow with entity/domain so request forms (J3) can offer
    it as applicable.

*Edge cases:* deleting a node running instances rely on → blocked on
the published version, allowed in a new draft; unpublish stops *new*
selections, never running instances; a parallel group or approver
left with nobody after segregation of duties escalates; a test run of
a script other than the known sample is not simulated in the browser.

## J8 — Retired (ADR-0004)

There is no Python Workspace screen. Custom Python is written and
test-run in the **Script** step of the flow designer (J7) and runs in
`repoio-python-runtime` isolated workers as the requesting user, with
packages from the approved pinned image (no run-time `pip install`).
Exploration belongs in the data platform; bulk fixes go through
bulk-upload change requests.

## J9 — Administer connections & write-back

1. The Admin (holding `administer connections`) opens the
   **Connections hub** in the Admin area.
2. Register a connection: name, type (`sap_c4c`, `sap_erp`,
   `sqlserver`, file upload, or **REST API (custom)** for a system with
   only a REST API — ADR-0016; systems Repo.io calls, ADR-0006), endpoint
   URL, auth method. For a REST API the admin also lists its resources
   (path, records path, key, entity, paging, *updated since*) and, if
   needed, write-back per resource; Test connection samples each resource
   and shows its columns like a source table.
3. The token is **entered once and stored in the secret store** (Vault
   / Azure Key Vault); the registry keeps only a reference and a masked
   hint. Token material never appears in the UI again, in Postgres, or
   in logs.
4. **Test connection** verifies live health; periodic health checks
   surface failures in the console and alerting.
5. Source connections feed ingestion connectors and write-back
   adapters from the same record — one credential config per system.
6. Data platforms (Databricks, Snowflake) are **not** registered here
   for reading golden records (ADR-0006): they read the golden tables in
   place through the Iceberg REST catalog using the repository's
   **Connection details** (J16 step 7) and a token from API management —
   zero-copy, no export pipeline.
7. Every connection change lands in the audit trail (who, what, when).

*Edge cases:* secret store unreachable → connection save fails safely
(no plaintext fallback anywhere); connection in use by a running
workflow → deletion blocked, deprecate instead.

## J10 — Monitor pipelines & data quality

1. The Data Engineer opens **Pipeline runs**: ingestion batches,
   streaming jobs, checkpoints, consumer lag.
2. A failing run shows its stage (standardise / DQ / match /
   survivorship), the error, and the affected records.
3. **DQ failures route to a review / dead-letter path** — never
   dropped silently, never blocking the whole stream.
4. DQ suites and results are inspectable per run (Great Expectations
   results surfaced, not summarized away).
   **Test cases** lists every test with its last pass rate against its
   threshold and its last 14 runs, failing tests first. A repository test
   that holds or flags is applied to every arriving record before
   matching; every test is measured over its whole table each night, and
   on "Run now". A Data Steward makes a test in the visual builder — drags
   a check (not empty, unique, in a reference list, matches a pattern,
   length, range, required when …) onto a column, sets its threshold and
   what a failure does, tries it on sample records with the stream's own
   engine (sensitive values masked). Flag and warn-only tests at the
   platform's threshold go live at once; a test that holds records, or
   asks for less, waits in the tray of the other Data Stewards, and any
   of them approves it or sends it back. A changed test keeps running
   as it was until its new version is approved. Python tests arrive with
   M8 in the same editor, always reviewed.
   **Alerts** holds the operational alert rules (when · where · who ·
   how) and the alerts they fired; an alert links to its cause and is
   acknowledged, then resolved with a note.
5. A Folders panel groups jobs as domain → repository → kind (sync,
   stream, dq) and platform → kind, the same tree as the Airflow
   Folders panel (ADR-0005); choosing a folder filters the runs.
   The runs list filters by job, type, run-as user, time range, status,
   run ID and error code, and shows finished runs over time and the top
   error types. The page uses the same analytical list layout as the
   reports (J14): saved variants, visual filters (runs by type, status
   and error code) or compact filters, a main chart with "view by", and
   the runs table. A run opens a monitor view: the job and its runs on one
   side, the run's tasks, objects, messages and metrics on the other.
6. Airflow-orchestrated runs (pull ingest, DQ runs, housekeeping) link
   to the DAG run and to each task in Airflow. The link base comes from
   the Airflow connection; Airflow applies its own access rules. DAGs sit
   in the same domain → repository folders as the console (ADR-0005).

*Edge cases:* DLQ growth alert leads here; replaying a batch is an
explicit governed action with an idempotency guarantee, not a button
that "runs it again".

**Quarantine** (Data Steward): the records the DQ step held, in the same
queue-and-detail layout as Match detection. Filter by rule (with
counts), repository, source, status and severity; each record shows the
failed Great Expectations checks (column, value, expected), the record
as received, its run (link to Data jobs) and its history. Actions:
reprocess (after a rule, a list or a test was fixed); correct and
reprocess (a recorded manual correction with a reason: it stands in for
the source's value until the source sends another one; sending it to the
source comes with write-back, M9); accept as an exception or discard (a
reason, never silent; a second steward comes with the approval workflows,
M7). A record fixed in its source leaves the queue by itself. Reprocess the
selected records, or everything held by one rule after the rule or its
reference list was fixed.

## J11 — Browse the ontology

1. The user opens the **ontology browser**: business concepts, their
   properties and relationships (Cytoscape.js graph embedded in
   OpenUI5).
2. A concept page shows its meaning, links to canonical Repo.io entity
   IDs, the model attributes that realize it with their definitions, KPIs
   and catalog assets.
3. SPARQL-backed search runs through the permission-filtered endpoint —
   never an unrestricted query interface.
4. Ontology changes are versioned, reviewed and audited like every
   other governed artifact.

## J12 — Build & govern entity relationships

Steward-only by design: creating, editing and retiring relationship
links are steward RBAC actions (relationship-authoring role granted by
Admin); every other role reads.

**Mode 1 — per record (Relationship builder):**

1. The Data Steward opens the **Relationship builder** (Business
   operation → Relationships; also reachable from any golden record's
   "Add relationship" action, pre-filled with that record).
2. Picks the relationship **type** — the dropdown offers only types
   valid for the chosen from→to domain pair, served by the type
   catalog managed in the Ontology Explorer (seed catalog: README
   §2.3). System-written types (`same_as`, match links) are never
   offered.
3. Picks the **from** and **to** golden records through search pickers
   scoped to granted domains — a user granted only `customer` cannot
   build a Product → Product link.
4. Fills the type's attributes (effective dates, share %, role,
   notes) — attributes are defined on the type, never free-typed.
5. The **validation strip** runs live: hierarchy cycle detection
   (A → B → C → A is refused with the path shown), duplicate active
   pair+type check, self-link block, cardinality limits.
6. Submit creates a **relationship change request** — the same state
   machine as any change request: selected workflow, diff-view
   approvals, audit trail. On final approval the edge is written to
   the records' relationship sets and, once the ontology track lands,
   materialized into the RDF graph (Ontology Explorer + record detail
   then show it).

**Mode 2 — bulk upload (Relationships list):**

7. For hierarchy loads and migrations the steward uploads a CSV/XLSX
   of rows (from_master_id, to_master_id, relationship_type, action =
   create|retire, attributes) from the Relationships list.
8. The platform returns a **per-row validation report** (row number,
   accepted / rejected, reason): type valid for the pair, both records
   exist and sit in granted domains, no cycles, no duplicates, no
   self-links. Rejected rows never enter the batch — the steward
   fixes the file and re-uploads (idempotent, no double rows).
9. Accepted rows submit as **one batch relationship change request**
   through a selected workflow; its detail shows per-row outcomes,
   and rows that fail at write-back are marked and re-runnable —
   never silently dropped.

**Editing & retiring:** from the Relationships list or the record's
relationship panel, editing a link (attributes, endpoints) or retiring
it opens the same builder pre-filled and still goes through a change
request — never a delete button.

*Edge cases:* a cross-domain link requires grants on both domains; a
pending request on the same pair+type blocks a second one; batch size
limits are configurable and enforced at the API, not just the UI.

## J13 — Stay informed: feeds & announcements

1. Any user opens **Feeds**: the **Activity** tab shows an event
   stream filtered to their granted domains — record created, merged
   or changed, request submitted / approved / rejected, match
   confirmed, relationship added or retired, workflow completed.
2. The stream is filterable by domain and event type; a user follows
   a domain or a record to keep its events on top. Events without a
   grant never render — server-side, not client-side.
3. The **Announcements** tab lists active and recent announcements;
   pinned ones also render as a strip on Home.
4. An Admin (or a steward granted the action) authors an announcement
   in **Administration → Announcements**: draft → audience (all
   users, a role, a domain) → publish window (from / until) →
   publish. Publishing is audited; retiring removes it from Feeds and
   Home without deleting the history.
5. Nothing here replaces the audit log (forensic) or the notification
   tray (personal, actionable) — Feeds is the awareness layer, backed
   by existing platform events, no new event pipeline.
6. A steward posts an update to a domain channel ("C4C phone fix rolled
   out — please re-check your territories"), or comments on an event
   ("why was this merged?") and @mentions a colleague; others like or
   reply (ADR-0012). Nothing posted changes data: to act, the card opens
   the record, pair, request or workflow.
7. The mentioned colleague sees a badge on the bell; the tray lists
   *Needs you* (approvals, assigned pairs) and *Conversations* (replies,
   mentions, reactions); an item opens the post with its thread, or the
   object; "Open Feeds" opens the stream.

*Edge cases:* a grant is revoked → events from that domain disappear
from the feed on the next load; an announcement past its window
auto-hides; an empty feed is a friendly state ("no activity yet in
your domains"), not a blank page.

## J14 — Analyse & broadcast reports

*Architecture: root ARCHITECTURE.md §2.8 (proposed) and ADR-0003 (export rendering, attachment size).*

1. A user opens **Analytics → Reports**: the same explorer layout as
   the workflows list (collections, facets for type / domain / status
   with counts, full-width table, Previous / Next paging). Only
   reports over domains the user is granted are listed — server-side.
2. An **analytical list** report opens as a Fiori ALP: visual filters
   in the header (selecting a bar, slice or point filters everything
   below; a compact filter bar is the alternative), a main chart with
   "view by" and chart type, chart / chart + table / table modes, and
   the record table. Variants (Standard, saved filter sets) are
   per report; a changed variant shows "*". Rows come from the
   report's governed view filtered by the viewer's grants.
3. A **story** opens in the **Analytics studio** (SAP Analytics Cloud
   pattern): page tabs, a grid canvas of chart tiles, and in Designer
   mode a **Builder** panel for the selected tile — data source,
   chart structure (column, bar, line, donut, stacked, numeric),
   measure and dimension, colour palette, filters. Measures come from
   the governed KPI catalog; the studio never defines formulas. Each
   tile has a "⋯" menu: sort, rank (top N), linked analysis, compare
   to previous period, show / hide labels and legend, duplicate,
   export data, full screen, pin to Home, remove.
4. Saving a published story creates a new draft version; the published
   version stays live until the draft is published.
5. **Analytics → Broadcasts** (SAP C4C broadcast flow): new broadcast
   = object type (report / story) → name → object → view or page →
   email subject and message → recipients → format (Excel, CSV, PDF;
   PDF or PowerPoint for stories) → ZIP → link (sign-in required) →
   schedule (none, daily, weekly, monthly; day, time, start date,
   Africa/Cairo). The list supports Start now, Pause, Resume, Edit and
   Delete, and shows last run (sent / sent with skipped recipients /
   failed) and next run.

*Edge cases:* a recipient without a grant on the report's domain is
skipped and reported (the dialog warns before saving) — a broadcast
never sends data the recipient cannot see in the console; stories are
rendered per recipient with their own grants; links in the email
require sign-in (no anonymous "view without logging in"); only Entra ID
users can be recipients; the attachment is generated per run and never
stored; a file over the relay limit is sent as a link-only email to the
live report (ADR-0003 Part B: 10 MB relay limit); retiring a
report pauses its broadcasts; a failed run is retried at the next
scheduled run or with Start now.

## J15 — Configure a data sync (replication flow)

*Pattern: SAP Datasphere replication flows. Connection = how to reach the
system (J9); sync = what to bring and when; job run = each execution (J10).*

1. The Data Engineer opens **Integration hub → Data sync**: the explorer
   list of replication flows (a Folders tree domain → repository → sync,
   the same as the Airflow Folders panel, ADR-0005; facets: source
   connection, status; last run; delta interval). Tables use SAP icons, never vendor
   logos.
2. **New replication flow** opens an empty canvas with a Source panel and
   a Target panel, following the Datasphere steps:
   - **Select Source Connection:** a compact picker over the connections
     registry, showing health. Credentials are never shown.
   - **Select Source Container:** a C4C OData service, an S/4HANA schema
     or CDS, a SQL Server schema, or an upload folder.
   - **Select Target:** a Repo.io repository. Its model version is the
     target container (in Datasphere this is the space).
   - **Add Source Objects:** browse the container, select objects, **Next**
     to review the target entity proposed for each, then **Add
     Selection**.
3. Each replication object is a row: source object → target entity.
   - The row's additional options (…) can map it to another entity of the
     domain.
   - **Rename is disabled**, since targets are model entities.
4. Selecting an object switches the properties panel to that object, as
   Datasphere does.
   - **General:** the source object and the target entity.
   - **Projections:** one projection per object, added with **Add**. The
     projection dialog has a name and two tabs:
     - **Filter:** pick source columns in the column list, then set their
       expressions.
     - **Mapping:** source columns → model fields in the field mapper,
       with auto-map. Unmapped required fields are listed.

     Apply needs a name and complete filters. Without a projection,
     columns map by name.
   - **Settings:**
     - **Load Type:** "Initial only" or "Initial and delta". Change
       detection comes from the source type: a watermark column, change
       data capture, or a full load per upload.
     - **Delete All Before Loading** reloads raw only. It never deletes
       golden records; rows missing from the source are flagged for
       stewards.
   - **Last run:** initial, delta and rejected record counts.
5. The properties panel shows:
   - **General:** business name, technical name, status, owner.
   - **Run settings:** delta load interval in hours and minutes, or "On
     each upload" for files.
   - The target settings icon shows the fixed target behaviour: delta
     capture in raw, and rejected rows go to Quarantine.
6. Saving a new flow asks for its business and technical name; the
   technical name is fixed after that.
7. **Validate** lists the errors and warnings. **Deploy** is blocked while
   errors remain; it creates the ingest job (an Airflow pull DAG in
   `dags/<domain>/<repository>/sync/`, ADR-0005, or an
   upload endpoint). **Run** starts a run, and the monitor button opens
   that job's runs in Job runs.
8. Editing a deployed flow marks it "Changes not deployed". The job keeps
   the deployed version until the next deploy.

*Edge cases:*
- Rows land in `raw.<entity>` exactly as delivered. Transformations and
  code-list translation belong to standardisation in `repoio-stream`, not
  the sync.
- Rows that fail model validation go to Quarantine.
- A flow can be deleted only if it was never deployed.

## J16 — Manage API access (tokens, webhooks, MCP)

*Pattern: the inbound side of the Integration hub. Connections (J9) is
how Repo.io reaches other systems; API management is how other systems
reach Repo.io.*

1. The Admin (holding `administer API access`) opens **Integration hub
   → API management**. The page is Admin-only; other users never see
   it in the navigation, and its APIs reject them server-side.
2. **API catalog:** the interfaces open to the caller — REST and
   GraphQL for golden records, the SQL endpoint through Trino, MCP —
   by domain and version, each with its status. Opening one renders
   its spec from `repoio-spec`.
   - **Try it** runs the call with the caller's own identity and
     grants.
   - **Download OpenAPI** gives the contract file.
   - **API reference** opens the full reference for every API family
     (Swagger UI over the OpenAPI 3.1 contract): operations, parameters,
     schemas, error responses (401 / 403 / 429) and the required grant
     per operation, with the milestone each one lands with.
3. **Access tokens — only the Admin generates tokens:**
   - A user who needs API access (e.g. a Data Engineer connecting
     Power BI or Databricks) asks the Admin; users have no
     token-generation screen anywhere in the console.
   - **New token:** owner (a named user or an app registration, never
     empty; found by typing a name in Arabic or English or an email, or
     an app name or Entra client ID, and set only by picking a
     suggestion), name, scopes (read golden records, query SQL, MCP),
     expiry (a maximum is set by deployment config). The value is
     shown **once** to the Admin, then only a masked hint; it is stored
     in the secret store, never in Postgres or logs. The token acts
     with its owner's identity and grants, not the Admin's.
   - The list shows scopes, created, expires, last used; **Revoke**
     takes effect immediately.
   - **App registrations** (Admin): an Entra ID service principal for a
     system consumer (Power BI, a Databricks job). It is approved by
     the Admin and receives roles and domain grants like any user.
   - A token never carries more than its owner's grants; when a grant
     is removed, the token loses it too.
4. **Webhooks:**
   - **New subscription:** destination URL, events
     (`golden.<entity>`, `changes.<entity>`), domain filter. A signing
     secret is generated and stored in the secret store; receivers
     verify each delivery with it.
   - **Send test** posts a sample event. The delivery log shows status,
     response code, attempts and next retry.
   - Payloads contain only what the subscription owner may read.
5. **MCP exposure** (Admin): the role→tool grant matrix (versioned
   configuration), agent policies, and active agent sessions with
   their initiating user. Disabling a tool for a role takes effect on
   the next call.
6. **Usage & limits:** calls, errors and latency per client over time;
   rate limits per client; a warning when a client nears its quota.
   The **call log** (a popup from a client row, or for all clients)
   lists each call's metadata — time,
   client, interface, operation, response (succeeded, denied, rate
   limited, server error, with the reason), duration, rows, token hint
   and request ID — filterable and exportable. It never shows request or
   response payloads.
7. **Connection details** of a repository (from its card in Domain
   management, ADR-0006) show ready-to-copy values and snippets per
   client — JDBC, ODBC and Python for its SQL endpoint, and Databricks
   (Spark catalog) and Snowflake (catalog integration) over the Iceberg
   REST catalog — with `${REPOIO_SQL_HOST}`-style values from deployment
   config. For the
   Admin its **Create token** link opens step 3; other users see
   "Ask your administrator for an access token" instead.
8. Every token, webhook, grant and MCP change lands in the audit trail.

*Edge cases:*
- An expired or revoked token is rejected with 401; an ungranted scope
  or domain is denied, never answered with partial data.
- A webhook endpoint that keeps failing is paused after the retry
  policy is exhausted; the owner sees it in the list. A webhook never
  writes to a source system; write-back goes only through a workflow
  with a Write-back Task (J9).
- Secret store unreachable → token or webhook creation fails safely,
  with no plaintext fallback.
- There is no anonymous or shared key, and no shared agent identity.
- The Admin cannot issue a token with more than its owner's grants;
  issuing, revoking and every handover-relevant event are audited with
  both the Admin and the owner.

---

## Out of scope (explicitly)

- **AI agents via MCP** — machine interface; see M5 and the
  `repoio-mcp-identity` skill. Agents follow the same governed paths
  (e.g. writes go through ChangeRequests), but their "journey" is a
  tool contract, not this file.
- **Source-system UIs** (SAP C4C, ERP screens) — Repo.io writes back
  through adapters; users of those systems never see Repo.io screens.

## Maintenance

When a screen's journey changes, update this file in the same change;
when an architecture decision conflicts with a journey, ARCHITECTURE.md wins
and the journey is rewritten. Add journeys for new console areas rather
than stretching an existing one past its milestone.

## J17 — Manage users, org units & roles

**Persona:** Admin. **Pages:** System & Administration → User
management, Roles & access. **Decision:** ADR-0009. Follows the SAP IBP
steps: employees → business users → identity → business roles.

1. **Directory.** User management opens on the org tree (Org › Business
   unit › Department › Team) and the **Employees** tab. The toolbar shows
   the sync source (Entra ID or SuccessFactors), the last sync and
   *Sync now*; **sync settings** pick the source and map its fields
   (business unit, department, team, job title, manager); credentials
   sit in the secret store.
2. **Manual fallback.** *Create* adds one employee; *Import* uploads a
   CSV built from *Download template*, with per-row validation. Both are
   labelled *Manual*; the next sync flags a manual record that the
   source also has.
3. **Business user.** The Admin selects employees without a user and
   chooses *Maintain business user*. The user is linked to Entra ID by
   email / UPN; the **Users** tab shows the link state (linked, not
   found in Entra ID, disabled) and validity dates. Repo.io never
   creates an identity or a password.
4. **Roles from the user.** A user opens on General, **Assigned roles**
   and History. Assigned roles lists every effective role with its
   source — *Direct*, *Team: …* or *Department: …*. *Add* assigns a
   direct role; only direct roles can be removed here.
5. **Roles on org units.** Selecting a department or team shows its
   **default roles**; *Add role* assigns one to everyone below.
   Sensitive roles (Admin, API access administration, template
   authoring) are not offered there — they are assigned to a named user.
6. **Roles from the role.** Roles & access lists the roles with their
   domain grants and counts. A role opens on General, **Domain grants**,
   **Assigned users** (*Add* one or more users) and **Assigned org
   units**.
7. **Create a role.** *Create role* starts blank or as a copy of
   another role: name (English and Arabic), technical ID, description,
   domain grants and permissions ticked from the server's permission
   catalog. Picking a sensitive permission (lock icon) shows that the
   role will be user-only — except template authoring, which keeps the
   role assignable to users and teams (never a department). Delivered roles are read-only — *Copy* makes
   an editable custom role; a custom role is deleted only when nobody
   holds it.
8. **Keep the directory clean.** *Review changes* previews what the
   sync brings (new, moved, left) before it applies; a leaver is blocked
   at once and loses direct roles. A flagged manual record is resolved by
   keeping the directory record (the user and direct roles move to it);
   manual records can be edited. With Entra ID, teams can come from
   group → team mappings in sync settings.
9. **Control access.** Each user shows a sign-in status (active, not in
   Entra ID, disabled, expired, locked, left). *Lock* blocks sign-in at
   once with a reason. Direct roles may end on a date. The Users tab
   assigns roles to several users at once, uploads assignments from CSV
   and exports users with their roles. The **Effective access** tab shows
   every permission with its domains and the roles granting it, and
   separation-of-duties warnings. Nothing can remove the last active
   administrator.
10. **Access reviews.** The Admin starts a review; each manager keeps or
    removes the direct roles of their people; the Admin closes it when
    every item is decided.
11. Every change is audited (who, what, when, before / after); a role's
    History tab lists the changes to that role. Effective
   roles take effect on the user's next token; nothing in the UI is
   authorization — the API filters every page by the same grants.

## J18 — Configure the platform & read the audit log

**Persona:** Admin (configuration); Admin or a granted auditor (audit
log). **Pages:** Administration → System configuration, Audit log.

1. **System configuration** lists its sections on the left —
   Authentication, Email, Regional defaults, Custom properties, Data
   retention. Editing marks the section *Unsaved* and opens a footer
   with *Save* and *Discard*.
2. **Authentication** shows the Entra ID tenant, client ID and redirect
   URI as deployment values and the client secret as a secret-store
   reference; MFA comes from Conditional Access. Each deployment value
   names the variable that sets it (`ENTRA_TENANT_ID`,
   `ENTRA_CLIENT_ID`, `REPOIO_CONSOLE_URL`, `ENTRA_CLIENT_SECRET_REF`);
   changing one is a deployment change with IT, not a console edit. The Admin sets the
   session lifetime, the idle sign-out and the allowed email domains.
3. **Email** shows the corporate SMTP relay (host and port are
   deployment values: `SMTP_RELAY_HOST`, `SMTP_RELAY_PORT`,
   `SMTP_RELAY_SECRET_REF`) and the sender; *Send test email* records the
   result. Attachments over 10 MB go as a link (ADR-0003).
4. **Custom properties** add fields to catalog objects (domains,
   repositories, sources, tables) with a technical name, labels in both
   languages, a type and whether they are required. Golden-record
   attributes stay in `repoio-spec`. A *Person* property is a reference
   to the users list — all active users, or only holders of chosen roles,
   with an option for more than one person; the dialog shows how many
   users are eligible now. Locked and leaver accounts are never offered,
   and the server re-checks the chosen person on save.
5. **Data retention** sets how long the audit log, feed, job runs and
   broadcast exports are kept; audit entries are never edited or deleted
   before then.
6. *Save* writes one audited change per section with before / after.
7. **Audit log** lists every entry newest first; filters narrow by
   text, period, area and actor; an entry opens with its before / after
   values and *Open* goes to the object; *Export* downloads the filtered
   entries as CSV. Nothing on the page edits or deletes an entry. A user
   or role opens its own entries with *Open in audit log*.
8. **Preview access** on a role, or on a user's Effective access tab,
   lists the console pages the permissions open (from the server's page
   → permission map). It is a preview; the API enforces access.

