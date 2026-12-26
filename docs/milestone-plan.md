# Repo.io Milestone Plan — Acceptance Criteria

This is the definition of done for every milestone. A milestone is
complete only when **every** item in its checklist is verifiably true.
Verify with real commands and real output — see the verification protocol
in `CLAUDE.md` §7.

Status legend: `[ ]` pending · `[x]` done. Update this file and the root
ARCHITECTURE.md milestone table together, in the same change.

Prerequisite for every milestone: an approved spec under
`openspec/changes/<milestone-id>/` **before** implementation begins.

Platform KPIs: `docs/architecture/kpis.md` sets the targets the platform
is measured against. Each milestone report records the KPIs of its area
that can already be measured (M2: S1 benchmark; M3: S2–S7, Q1–Q6; M5:
T1, T2, T5; M6: O1–O4, T3, T4; M7: P1–P4; M9: W1–W5). The acceptance
tests listed in ADR-0020 to ADR-0024 are part of the milestones they
name.

---

## Working order (agreed 2026-12-11, Mohamed)

The milestones below say what done means; this is the order the work goes in after the 1M-customer trial
(2026-12-10). Each step has its own spec under `openspec/changes/`.

1. **Close the 1M trial**: the new deploy script installed on the VM; `~/perf-1m.sh` results; why ~121k raw
   customers did not reach staged; the one staged record missing from golden; the console over HTTPS after a deploy.
2. **Match rules in the model** (`match-rules-in-model`, approved): engine ✅ · model and service (roles, stopword
   suggestions, cost preview) · Models & rules screen · wired into the stream, tried on the 1M customers, the pairs
   reviewed with a steward.
3. **Resilience, brought forward from M6** (the gaps the trial showed):
   1. Backup and replication: a daily backup of Postgres and the lake off the VM, and a tested restore.
   2. Health check (`platform-health`): one Admin → System health page, green / amber / red per part of the platform
      (disk, services, stream, each repository, backups), and a notification when something turns red (the full disk
      of 2026-12-10 was found by hand after 132 restarts); OpenTelemetry follows in M6.
   3. Rate limiting on the API tokens and MCP before they are opened beyond the team.
4. **Performance plan** (`performance-baseline`), in the order the `perf-1m` numbers give: fewer commits and golden
   sorted (step 2), summaries in the control plane (3), Trino resource groups and metadata cache (4), the OpenSearch
   projection (5), the record lookup ≤ 100 ms (6), one call per screen (7), UI skeletons and prefetch (8). Each
   screen is guarded in CI against getting slower than on `main` (`platform-health` §3), so performance is kept by
   the build, not by watching it. Data
   compression goes with step 2: measure per table (`$files`, `$snapshots`), zstd, sort order, snapshot retention,
   Kafka topic compression and retention.
5. **Milestones**: finish M4, then M5, M6 (horizontal scaling, load balancing, circuit breakers with M9), M7–M9.
   M7 includes the system approval workflows (`system-approval-workflows`, recorded 2026-12-12): one read-only
   default workflow per governed change (model, match rules, ontology, reference lists …), approval sent to the
   reviewer set on the object, in the Inbox and by e-mail.

**Where the order stands (2026-12-14):** in step 1 the deploy runs from CI and the console stays on HTTPS after a
deploy (`REPOIO_DEFAULT_SNI`); the ~121k raw customers not in staged are the ones left out by the filter on the C4C
sync (Mohamed, 2026-12-15), not a fault; the one staged record missing from golden is no longer there (checked on the VM 2026-12-21: no staged customer without a link in `golden.customer_xref`), so step 1 is closed. Step 2 is built through the stream (rules in the model,
Models & rules screen, re-match preview/apply, training from steward decisions); what is left of it is the trial on the
VM customers: train the customers draft, preview with the learned weights, review the sample pairs with a steward,
publish and apply. The order resumes on 2026-12-15 (Mohamed): the two open step 1 checks, then that trial, then step 3.1 and
onward.

**Working order M4 to M9 (2026-12-22, Mohamed: "start from M4 to M9"):** one slice at a time, each with its spec, tests
and deployment. The copy outside the server waits: he is still trying the tool out.

1. **M4** — reference data (`openspec/changes/reference-data`, built 2026-12-22) → template registry, studio and request
   form on it (`request-templates`, built 2026-12-22) → comments on requests and notifications
   (`request-comments-notifications`, built 2026-12-22) → announcements and
   feeds (`feeds-announcements`, built 2026-12-22) → test cases (`data-quality-tests-m3`, built 2026-12-22; Python tests in
   M8, alerts in M6) → global search (`global-search`, built 2026-12-22).
   **Closing M4 (2026-12-23, Mohamed: "close M4, nothing missing").** Done that day: which source wins per attribute
   (`survivorship-per-attribute`), who reviews which pair (`pair-assignment`), the decided pairs, the menu by role, the API reference, held records
   corrected and run again (`held-record-correction`), the streams page
   (`stream-status`), validity dates of a user (`user-validity`), a failed run explained on its page
   (`run-error-details`), tables in the request form (`request-tables`), personal data out of API addresses
   (`opaque-console-links` §3), the record rating (`record-rating`), suggested thresholds
   (`threshold-suggestion`: a wrong merge counts 10 times a missed duplicate until Mohamed changes it), chains split instead of merged
   (`match-chains`, OR-Tools). Left, in this order, each a slice of its own:
   first the parity checklist and the walk through J1 to J4 and J10 in both directions.
   Moved to the production work, M6 (Mohamed, 2026-12-23): request attachments (ADR-0034), and in System configuration the
   regional defaults, custom properties and retention.
   With another milestone, not M4: anything by domain grant (M5), alerts (M6), workflow choice, SLA, send back, delegation
   and auto-assign (M7), Python tests (M8), write-back and new source types (M9), reports (M10). Relationships stay
   deferred (2026-11-29).
2. **M5** (`identity-and-access`, proposed 2026-12-23) — roles per domain, custom roles, Entra ID sign-in, API tokens and
   rate limits, MCP server with `prompt_shield`, OPA.
3. **M6** — health, metrics and alerts first (they serve the trial VM too); request attachments and the rest of System configuration; Helm on AKS when there is a cluster.
4. **M7** — Flowable behind its adapter, the designer saving and publishing, delegation and send back.
5. **M8** — isolated Python workers for Script steps.
6. **M9** — connections for ERP, SQL Server and REST; write-back to C4C with the ETag (ADR-0021 amendment).

**Built, not yet tried on a server (kept up to date; Mohamed tries them end to end):** backup on / off and its copies on
the VM; reference lists from a real Excel file; a template written, reviewed and published by two people; the duplicate
check and the tray on the VM's 882,000 customers (CI times them on 500,000 made-up records); two people editing the same
draft at once; a data quality test that holds records written and approved by two people, and the nightly measure on the
VM's customers (CI measures 500,000 made-up records); the search over the VM's
customers and what OpenSearch takes of its memory (1 GB heap within 2 GB); which source wins per attribute, pairs assigned to a steward, and held records corrected or run
again on the VM's customers (a rule that holds thousands runs in one go); the streams page
during a heavy upload; the stars on the VM's customers; suggested thresholds once stewards decided 50 pairs; how many chains the VM's customers have (a re-match preview says).

**The code first (Mohamed, 2026-12-23):** M5 to M9 are written without waiting for anyone outside; what they need is listed
in `docs/external-needs.md` and arranged together once the code is done.

**Deferred until after the working order (decided 2026-12-14, Mohamed):** work started out of order stays where it
is and resumes only after the last step above; new ideas that come up go to the end of this list, not into the order.
- ~~`console-read-path` steps 3–4~~ — brought forward and done 2026-12-15 (summary table, CI check on 500k records).
- `opaque-console-links` §3 (personal data out of API query strings).
- `scale-to-millions` (targets to confirm; block-key table, distributed bulk matching, per-domain benchmarks).
- The CI screen-timing check measured three times, taking the fastest (it failed on runner noise on 2026-12-14).
- A display-size setting in the console (100 / 90 / 80 %): app-side zoom misplaces popups and chart hover, so for now
  browser zoom is the way; building it means fixing each chart and drag control.
- ~~Keep or remove the per-segment thresholds panel ("not saved yet") on the Segments tab~~ — removed 2026-12-20
  (Mohamed), with the other parts of Models & rules the platform did not save: the Request check and Test tabs, the
  auto-merge switch and estimates of Consolidation, the field groups, rules, options and preview of Survivorship.
- The ontology capabilities (2026-12-18; seven to build, the matching vocabulary removed the same day): see the
  Ontology track — after the working order.
- The duplicate check engine in the request form (2026-12-20, Mohamed — it replaces the Request check tab): when the
  template turns the check on (Template Studio, ADR-0015), the form looks for possible duplicates among the golden
  records once the required fields are filled — names within the template's account type, phone / tax number /
  national ID across the domain — scored with the model's own Splink weights and its auto-merge / review thresholds
  (DuckDB, the same model JSON); the requester confirms "not a duplicate" or links to the record. Today an approved
  create request makes a new golden record without matching. See the M-item "Duplicate check in the request form".
- Helicopter view suggestions (2026-12-20, offered, not yet chosen by Mohamed): the full list of a group's records
  sharing a value from the server (today: among the page read); quick filters on the map (low quality only, shared
  only); a path back in the side panel (domain › group › sub-group); send a shared group to Match detection as a review;
  download a shared list to Excel.

Decided 2026-12-12 (Mohamed): the whole end-to-end cycle (ingest → match → golden → requests and workflows →
write-back to C4C) is built and tried on the current trial VM, customers first. Notifications go to the console only
for now; e-mail comes later. Production then takes **every domain** (the cycle having been tried end to end).

**Deployment options (M6, decided 2026-12-12):** Repo.io is a product, so its documentation guides any organisation
installing it, not one customer. Three setups ship ready, each with its configuration and install steps: **managed
Kubernetes (AKS)**, **on-prem**, and **hybrid**. A deployment guide compares them on the same criteria (cost,
operating effort, scaling under load, availability and recovery, data residency and regulation, nearness to the
source systems such as SAP, skills the team needs) and gives one general recommendation with its reasons: managed
Kubernetes by default (least operating effort, scaling and availability built in); on-prem when policy or law keeps
data inside, or there is no cloud; hybrid when data must stay inside but compute should scale in the cloud, or the
sources are on-prem and the platform runs in the cloud — the most complex in network and security, recommended only
with a clear reason.

Nothing waits on people outside the team (decided 2026-12-12): the code and production are finished first; what
needs a consultant, IT or a vendor is built against the documented interface, reported as not yet verified there, and
listed in [`docs/external-dependencies.md`](external-dependencies.md), which is handed over when the code is done.

Not needed at this scale (2026-12-11): sharding beyond Kafka and Iceberg partitions, consistent hashing, a CDN.

---

## Feature coverage — nothing is dropped

Every page and feature of the approved prototype is listed in
[`docs/feature-coverage.md`](feature-coverage.md) with the milestone
that builds its backend and its console screen. A milestone is not done
while one of its rows there is open, and a feature leaves that list
only by a written decision (2026-11-29, Mohamed). Deferred today:
Relationships list and builder, and the Favorites pages.

## M0 — Scaffold ✅ (context, already complete)

12 modules, the repository folder layout, `pom.xml`, `Makefile`, CI.
`make bootstrap` works. Do not re-do M0 work; extend it.

---

**How the boxes are ticked (2026-12-26):** only when a check in CI proves the whole item, with the check named next to it.
An open box can hold work that is partly built and in use; what each page does today is in `docs/feature-coverage.md`.
Going through the open boxes of M1 to M4 one by one is part of closing M4.

## M1 — Entity model + REST

**Scope:** Customer, Vendor, Product, GoldenRecord, ChangeRequest entity
models; Dropwizard REST service; OpenAPI generation; domain-scoped
request templates + reference data registry.
**Skills:** `repoio-entity-model`, `repoio-templates-refdata`

- [ ] JSON Schemas exist in `repoio-spec/.../json/schema/entity/` for all
      five API entities, validated by CI.
- [ ] OpenAPI 3.1 artifact generated from the spec and committed.
- [ ] `repoio-sdk` regenerated from the spec; generated code compiles and
      is separated from hand-written code.
- [x] Flyway migrations apply forward-only to Postgres (control plane
      only — no golden-record row tables).
- [ ] Dropwizard app boots locally against Postgres: health endpoint,
      auth wiring, CRUD round-trip per entity.
- [x] ChangeRequest API supports its full state flow (draft → review →
      approved/rejected), with transitions audited.
- [ ] Request-template schema and registry: domain-scoped (one template
      per domain, closed domain enum = Entity list in ARCHITECTURE.md §3 — the
      entity types; a domain holds one or more repositories —
      ADR-0001), versioned,
      author/approve/publish as separate RBAC actions; pre-fill fields
      validated against `repoio-spec` entity schemas.
- [ ] Template layout schema in `repoio-spec` (ADR-0015): request type,
      target system and, for C4C, account type (fixed by the author;
      required for C4C create templates; ERP keeps it as a form field), sections, fields, widget per schema type,
      tighten-only options
      (required, read-only, pre-fill, default, min/max rows, unique
      rows), simple conditions, table columns; the registry rejects a
      layout that loosens the entity schema, references a field outside
      it, or hides a required field; a test-submit endpoint runs
      request validation and the duplicate check without creating a
      request.
- [x] Customer schema models **`salesAreas` as an array** (sales org,
      distribution channel, division + per-area customer group, payment
      terms, price list; the combination unique per customer), mapped
      to C4C account sales data and ERP KNVV — not a single division
      field.
- [ ] Template custom fields (ADR-0015 §1c): stored on the template version,
      list fields bound to existing reference lists, values kept on the
      request and its audit (never written back); duplicate check required
      on create and custom templates, comparing author-chosen fields incl.
      custom ones against earlier requests' captured values.
- [ ] Template studio fields API (ADR-0015 §1b): for a (domain, source
      system), the source tables and columns mapped to model attributes,
      plus request-only fields; reference lists seeded from a column's
      distinct values, with unapproved values kept out of the list.
- [ ] Reference-data schema and registry: entries assigned to (domain,
      source/target system); the lists API filters by domain + system —
      full lists are never sent to the client.
- [ ] Reference-data hierarchies (ADR-0017): parent lists with
      multi-parent values, in-list levels (≤ 5, leaves-only option),
      codes per system, proposed → approved (second steward) → retired,
      values only from the list's origin — source sync or Excel upload
      with the hierarchy in the same template, validated per row
      (ADR-0017 §1a); validation rejects cycles, missing or unapproved
      parents and retiring values with active children.
- [ ] *(Deferred to a later phase — 2026-11-29)* Relationship type catalog schema + registry API: types defined
      per (from_domain → to_domain) pair with inverse, cardinality and
      attribute definitions — seeded from ARCHITECTURE.md §2.3 catalog;
      relationship instances follow the governed ChangeRequest path
      (instance data arrives with M3 golden records — until then the
      API is contract-complete, never fake data).
- [ ] Repository registry per domain: a domain holds one or more
      repositories, each with exactly one assigned model version;
      source→repository and field→model-attribute mappings are
      queryable (they drive the Domains, repository and data-source
      pages) — ADR-0001.
- [ ] Role→domain mapping table in the control plane (configuration, not
      code) — feeds server-side template visibility.
- [ ] ChangeRequest creation from a template records the template
      id+version and the user-selected workflow id+version in its audit
      trail.
- [x] *(501 until M2/M3)* GoldenRecord API serves reads from the Iceberg path (or a stub
      returning 501 with a tracking issue until M2 lands — never fake
      data).
- [x] *(API; the page is M4)* Sign-in page and local accounts (ADR-0026): Argon2id hashes,
      lockout after five failures, first start creates `admin` from
      `REPOIO_BOOTSTRAP_ADMIN_PASSWORD` (`admin` / `admin` on local
      Docker, change prompted at first sign-in), users imported from
      Excel by an Admin with per-row validation.
- [x] Integration tests run against real Postgres (testcontainers), not
      mocks; `mvn -q verify` green.
      *(CI, 2026-12-26: CI job `backend`)*
- [ ] Spec under `openspec/changes/` reviewed and approved.
- [ ] Module READMEs updated (see `docs/module-readme-template.md`).

**Exit gate:** the M1 deliverable from ARCHITECTURE.md — "Dropwizard app
runs locally against Postgres, OpenAPI generated" — demonstrated end to
end, plus the checklist above.

---

## M2 — Lakehouse ingestion path

**Scope:** Iceberg catalog + raw + staged tables · Kafka · FastAPI push
ingest for SAP C4C.
**Skills:** `repoio-ingestion` **and** `repoio-iceberg-catalog`

- [ ] Iceberg version pinned to **spec v3** for Repo.io-owned tables;
      engine support matrix verified (pinned Spark + Trino + REST catalog
      versions all support v3, deletion vectors especially) and recorded
      in the module README.
- [ ] Iceberg REST catalog service (`repoio-catalog/`) runs with versioned
      DDL for `raw_customer`, `staged_customer` (+ stubs for the other
      four tables).
- [ ] Kafka (Redpanda in dev) running via compose; topics `raw.customer`,
      `staged.customer` created with documented retention.
- [ ] FastAPI push endpoint validates payloads against the entity JSON
      Schema and produces to `raw.customer` with provenance and
      idempotency keys.
- [ ] Outbox consumer pattern implemented for SAP C4C callbacks.
- [ ] Airflow DAG scaffolding for pull sources (ERP, SQL Server) —
      config-driven from `ingestion/pipelines/` YAML.
- [ ] **Change capture per pull source** (ADR-0007 for ERP):
      - SAP S/4HANA: delta-enabled CDS views through **ODP over OData**,
        Business Partner based, one delta token per view; Basis
        prerequisites (view list, ODP/OData enabled, read-only
        communication user) confirmed before the ERP DAG is built.
      - SQL Server: **Change Tracking** (ADR-0008), one stored version
        per table, deletes emitted, out-of-retention version stops the run
        for a governed re-initialisation; DBA prerequisites (Change
        Tracking enabled, retention, read-only login) confirmed before the
        SQL Server DAG is built. `rowversion` fallback only for listed
        tables. Debezium only through its own ADR.
- [ ] Airflow 3.4 patch pinned with its constraints file; providers and
      Python 3.11 verified against it (ADR-0005).
- [ ] DAG folder layout `dags/<domain>/<repository>/{sync,dq}/`,
      `analytics/`, `platform/` in place; DAG IDs and tags follow
      ADR-0005; the Airflow Folders panel shows the domain tree.
- [ ] DAG bundle mechanism for Deploy-generated flow DAGs decided and
      recorded (Git bundle or shared volume).
- [ ] **Benchmark harness exists for Iceberg Index point lookups** by
      `master_id` at realistic row counts, with measured latency recorded
      in the milestone report. If the sub-100 ms target is missed, a
      written fallback proposal (serving cache) accompanies the report.
      M4 must not be planned on an unmeasured read path.
- [x] End-to-end dev test: `docker compose up` → post a C4C event to the
      push endpoint → it lands in the `raw.customer` topic and the
      `raw_customer` table.
      *(CI, 2026-12-26: trial step 3)*
- [x] Replay of the same event creates no duplicate logical record.
      *(CI, 2026-12-26: trial step 7)*
- [x] No connector credentials committed; secrets via environment.
      *(CI, 2026-12-26: trial step 15: the C4C password is only in OpenBao; secret scanning is on)*
- [ ] **Search (ADR-0014):** OpenSearch pinned and in compose; metadata
      (domains, repositories, sources, tables, columns, tests, workflows,
      reports, ontology concepts and definitions, people) indexed from the control plane; the
      Arabic analyser (hamza, taa marbuta, alef maqsura, diacritics,
      tatweel, Arabic-Indic digits, edge n-grams) versioned as config.

**Exit gate:** "docker-compose up brings up Kafka+Iceberg; C4C events land
raw" — demonstrated, plus the benchmark harness output.

---

## M3 — MDM processing

**Scope:** Spark Structured Streaming — standardise, DQ (Great
Expectations), Splink match, survivorship.
**Skills:** `repoio-streaming-mdm`

- [ ] Four separate streaming jobs (standardise, DQ, match, survivorship)
      each with its own checkpoint location; state is bounded and sized.
- [x] `staged_customer` populated by standardise from `raw.customer`.
      *(CI, 2026-12-26: trial step 6)*
- [ ] Great Expectations suite runs between standardise and match;
      failures route to a review/dead-letter path — never dropped, never
      blocking.
- [x] Splink configured for Customer matching; `matched_pairs` stores
      scored candidates with `pair_id`.
      *(CI, 2026-12-26: trial steps 6 and 21; the table is `matched.customer_pairs`)*
- [x] Survivorship rules are versioned configuration, not code; per-field
      decisions write to `change_log` with provenance (source, timestamp,
      rule version).
      *(CI, 2026-12-26: trial steps 6 and 11b)*
- [x] `golden_customer` rows written to Iceberg; `changes.customer`
      emitted to Kafka as the outbox/audit contract.
      *(CI, 2026-12-26: trial steps 6 and 30: the search follows `changes.customer`)*
- [ ] **Match quality report on labelled pairs: precision/recall
      measured and recorded** — with the pair set and thresholds
      documented. Acceptance thresholds agreed with the business owner,
      not invented.
- [ ] **Matching performance (ADR-0011):** scoring is incremental
      (`foreachBatch`, new records against existing ones, never
      all-against-all); training runs offline as a batch job.
- [ ] Blocking rules are equality joins on keys computed by standardise;
      comparison counts measured on real volume and within the per-batch
      budget; a skewed key (e.g. a very common first name, empty phone)
      tested and handled (salting / no block on empty keys).
- [ ] Benchmark recorded against the ADR-0011 targets (pair visible
      ≤ 2 min, micro-batch ≤ 30 s p95, form duplicate check ≤ 1 s p95,
      full re-match of 1 M ≤ 1 h) — targets confirmed with the business
      owner; a missed target comes with a measured cause and a fix plan.
- [ ] **Re-match at production volume (Mohamed, 2026-12-13):** production
      must be fast on millions of customers, products and vendors. Measured
      on the trial VM (one VM shared with the console): 880,710 customers in
      8,936 s, then 6,594 s once block keys were kept in memory — over the
      1 h target. Next, in order: staged records read once per preview (not
      twice per batch), pairs per batch in the progress line; the heavy jobs
      (preview, training) on their own CPU and memory budget so the console
      stays fast; in production (M6) on workers apart from the service and
      console, scaled by volume, with the target measured per domain at
      several millions of records.
- [ ] **Decision optimisation (ADR-0013):** model scores calibrated on the
      labelled pairs; cost-based threshold suggestion per segment (costs
      and capacity from the business owner); blocking rule set chosen by
      budgeted coverage in the training job; cluster resolution per
      touched component (correlation clustering, must/cannot-links from
      steward decisions) — a shared-phone chain A≈B, B≈C, A≠C is split
      and flagged as a conflict, never auto-merged. Solver inputs, result
      and objective are audited.
- [ ] **Golden-record search projection (ADR-0014):** a consumer of
      `changes.<entity>` writes display fields only (name tokens, master
      ID and source keys, normalised phones, city, segment, domain; no
      clear national ID, address or email); a rebuild job from Iceberg
      reconciles by count and checksum; change-to-searchable lag measured
      against 10 s; role→domain grants applied inside the query.
- [x] Known-duplicate test pair merges; known-distinct pair does not.
      *(CI, 2026-12-26: trial step 6)*
- [x] Job restart from checkpoint produces no duplicate golden rows.
      *(CI, 2026-12-26: trial step 17)*
- [x] End-to-end dev run: event → raw → staged → matched → golden with
      visible `change_log` entries.
      *(CI, 2026-12-26: trial step 6)*

**Exit gate:** "Golden Customer records written to Iceberg, change_log
populated" — demonstrated, plus the match-quality report.

---

## M4 — OpenUI5 foundation

**Scope:** incremental migration from React to OpenUI5; Dashboard, Entity
pages, Golden Record, Change Requests, Pipeline runs, Templates catalog.
**Skills:** `repoio-ui5-frontend`, `repoio-templates-refdata`

- [ ] UI5 Tooling (`@ui5/cli`, `ui5-tooling-modules`) set up; production
      build works inside Docker.
- [ ] App shell, routing, theme, auth integration and **RTL/LTR both
      working** — Arabic and English each render correctly on every
      shipped screen.
- [ ] Console shell = Tool Page Layout: `sap.tnt.ToolPage` +
      `sap.tnt.ToolHeader` + `sap.tnt.SideNavigation` with its search
      field (per `docs/ui-pages.md` §Shell & theme), theme
      `sap_horizon` (Morning Horizon, ADR-0035) applied at bootstrap; the
      navigation tree is served by the same role-filtered APIs as
      page content; expanded and collapsed-rail modes both verified in
      RTL and LTR.
- [ ] Opaque console links (ADR-0032, `openspec/changes/opaque-console-links`):
      the page name readable, every parameter behind a server-side
      app-state key; navigation links expire after 90 days unused,
      links the platform sends live as long as their item; no personal
      data in any console or API URL, checked in CI.
- [ ] `repoio-ui5-components/` started with at least the shared Table and
      Form controls.
- [ ] Migration order documented screen-by-screen with parity
      checklists; first screens (Dashboard + one entity page) migrated
      and passing functional testing against the React baseline.
- [ ] Screens implement the journeys in `docs/user-journey.md` — at
      minimum J1 (dashboard), J2 (golden record), J3 (request from
      template) and J4 (approval), plus J10 pipeline-runs where shipped
      — each journey walkthrough passes in RTL and LTR both.
- [ ] Templates catalog page (entry: "New request" from Dashboard /
      Inbox): renders exactly what the server-filtered API returns — a
      user with one domain grant sees only that domain's templates,
      grouped by domain (verified via the API, not just the UI).
- [ ] Reference data management screen (ADR-0017): lists with filters,
      each list as a tree (parent-list or levels), codes per system,
      origin with sync / template download / Excel upload and the per-row
      result, proposals and approvals, where used — in RTL and LTR both.
- [ ] Template studio (ADR-0015, J6): fields from the schema, sections
      canvas, Design and Preview (AR/EN, the template's target system),
      target system (and for C4C the account type) in the header, widget per schema type
      including tables for arrays and reference lists from the server,
      tighten-only properties, simple conditions, live checks, test
      submit, draft → approve → publish — in RTL and LTR both.
- [ ] Request form: user selects from the applicable published workflows
      (the template does not hard-bind one); reference lists are those
      of the template's target system, set by the author — the requester
      never chooses the target system, nor the account type on a C4C
      template (ADR-0015) — in
      RTL and LTR both.
- [ ] Duplicate check in the request form: when the template enables
      `match_check`, potential matches against existing golden records
      are surfaced — names within the template's account type, phone /
      tax number / national ID across the whole domain; the user confirms "not a duplicate" or links the
      request to the existing record — verified at the API level.
- [ ] *(Deferred to a later phase — 2026-11-29)* Relationships screens (Relationships list + Relationship builder
      per `docs/ui-pages.md`): type dropdown filtered by the from→to
      domain pair, record pickers scoped to granted domains, live
      validation (cycle / duplicate / self-link), submit creates a
      relationship change request visible in Open change requests —
      verified at the API level, RTL and LTR both.
- [ ] Steward bulk upload on the Relationships list: CSV/XLSX of
      (from, to, type, action, attributes) rows validated per row
      (pair validity, record existence, cycle / duplicate /
      self-link) with a per-row report; accepted rows submit as one
      batch relationship change request; rejected rows never enter
      it; re-upload is idempotent; steward RBAC enforced at the API
      (a non-steward upload is denied, not hidden).
- [ ] Feeds page (Activity + Announcements tabs), the Home
      announcements strip, and Administration → Announcements
      authoring (audience, publish window, pinned, retire) — served
      by permission-filtered APIs over a control-plane activity table
      fed from existing platform events; a user without a domain
      grant sees no events from it — verified at the API level.
- [ ] Editing an existing relationship (attributes, endpoints) or
      retiring it submits a change request — no direct write path and
      no delete button, verified by attempting both at the API.
- [ ] Models & rules: Suggest thresholds (costs, calibration, cost curve,
      expected wrong merges / missed duplicates / reviews per day) and
      Suggest blocking (recall ceiling vs comparison budget) change only
      the draft model version. Match detection: Auto-assign proposal
      (grants, segregation of duties, capacity, SLA as constraints)
      applied by a steward lead; Clusters tab lists conflicts with the
      suggested split, accepted through normal match decisions
      (ADR-0013).
- [ ] Workflow Runs (ADR-0019): waiting tasks show Owner and Handled
      by; Auto-assign proposes team members and delegates under grants,
      segregation of duties (requester and earlier approvers), out of
      office and capacity; Suggest SLA applies to the draft only. A
      reassign in Match detection keeps the SLA owner.
- [ ] Global search in the shell (ADR-0014): results panel under the
      top-bar field (type chips, best four per type, Show all, recent
      searches, browse by type, `/` and keyboard), on `GET /search`;
      opening a result reads the object from its own API, never from
      the index.
- [ ] Existing API contracts preserved — no endpoint changes required by
      the UI migration (any needed change goes through `repoio-spec`).
- [ ] No business rules or entity definitions introduced in the UI.
- [ ] No React islands inside OpenUI5 screens; no SAPUI5-only controls
      used without a documented exception decision.
- [x] OpenUI5 console served at `/` from the static-assets Nginx
      container.
      *(CI, 2026-12-26: trial: the console tests open it there)*

**Exit gate:** "SAPUI5 console at `/`" (now OpenUI5), existing features
and API contracts preserved — demonstrated via the parity checklist.

---

## M5 — MCP and identity

**Scope:** MCP server + Entra ID auth + role-based access.
**Skills:** `repoio-mcp-identity`, `repoio-templates-refdata`

- [ ] MCP server (`repoio-mcp/`) runs with a tool registry and agent
      policy layer.
- [ ] Entra ID token validation (issuer, audience, claims→roles mapping
      from deployment config).
- [ ] Per-user scopes enforced: an agent reads/writes golden records only
      within the initiating user's permissions.
- [ ] Role→tool grant matrix is versioned configuration.
- [ ] Negative tests: invalid/expired token rejected; ungranted tool →
      denial (not degraded data).
- [ ] Every allowed and denied action audited with initiating identity.
- [ ] No unrestricted endpoint (including SPARQL) reachable by agents.
- [ ] Agent writes follow the governed path (ChangeRequest flow) per the
      approved spec.
- [ ] `prompt_shield` sidecar in the `repoio-mcp` pod (ADR-0025): every
      tool response tokenized after OPA and masking, Arabic and English,
      structured fields and free text; tokens restored server-side only,
      within the session and for a user OPA allows; the session vault
      never persisted or logged; fail closed when the shield is down;
      added latency per call measured.
- [ ] Template visibility enforced server-side with real identities: a
      user without a domain grant receives no templates for it from the
      API — verified with a direct call, and the template-authoring role
      (granted by Admin, typically to master data stewards) rejects
      non-holders on author/publish.

- [ ] API management (J16): only an Admin can generate tokens (a
      non-Admin call to the token API is rejected); each token has a
      named owner and acts with that owner's grants; tokens are shown once,
      stored only in the secret store, scoped, expiring and revocable
      (revocation verified with a direct call); a token never exceeds
      its owner's grants.
- [ ] App registrations are Entra ID service principals approved by an
      Admin, with role and domain grants; no anonymous or shared key.
- [ ] Webhooks on `golden.<entity>` / `changes.<entity>` are signed,
      retried, logged, and filtered by the owner's grants; they have no
      write path to source systems.
- [ ] Rate limits per client are enforced and visible on the Usage tab.
- [ ] User directory (J17, ADR-0009): employees and the org hierarchy
      sync from the configured source (Entra ID or SuccessFactors) with a
      field mapping; manual create / CSV import labelled *Manual* and
      flagged by the next sync; source credentials in the secret store.
- [ ] Business users link to Entra ID by email / UPN; Repo.io creates no
      identities or passwords; link state and validity are enforced.
- [ ] Roles assigned on Department, Team or User only; effective roles =
      direct ∪ team ∪ department, verified with a direct API call after a
      team move; Admin and API access administration rejected on org
      units by the API, template authoring accepted on a team and
      rejected on a department (ADR-0009 amendment).
- [ ] Custom roles (Admin only): permissions only from the server's
      catalog; sensitivity derived from permissions; a change that makes
      a role sensitive is rejected while it sits on an org unit; delivered
      roles read-only; delete only when unheld — each verified by a
      direct API call.
- [ ] No change (role removal, lock, validity, leaver, permission edit)
      can leave zero active administrators — verified by direct API calls.
- [ ] Sign-in status enforced at token issue: left, locked, expired, not
      yet valid, disabled or missing in Entra ID → no access.
- [ ] Directory sync previewed and applied on confirmation; leavers
      blocked at once with direct roles removed; Entra ID group → team
      mapping supported; manual duplicates resolved onto the directory
      record.
- [ ] Time-bound direct roles expire server-side; bulk and CSV role
      assignment validate every row; users-and-roles export matches the
      effective access API.
- [ ] Access reviews: manager decisions applied and audited; one open
      review at a time.
- [ ] Separation-of-duties rules are configuration; warnings returned by
      the API, not computed only in the UI.
- [ ] Every user, org-unit and role assignment change is audited.
- [ ] System configuration (J18): settings API, Admin-only; secrets only
      as secret-store references; each saved section audited with
      before / after; custom properties limited to catalog objects.
- [ ] Audit log API (J18): append-only, filterable, exportable, filtered
      by the viewer's grants; retention enforced from configuration.

**Exit gate:** "AI agents can read/write golden records with per-user
scopes" — demonstrated with both the happy path and the denials.

---

## M6 — Production hardening

**Scope:** k8s operator, monitoring (OTel), backup, DR.
**Skills:** `repoio-platform-ops`

- [ ] `repoio-k8s-operator/` reconciles CRDs (`Repository`, `Pipeline`,
      `IcebergCatalog`) on a real cluster.
- [ ] Helm chart (`repoio-dist/`) parameterized for dev/staging/prod;
      internal service ports private; ingress only via the gateway.
- [ ] OTel traces + metrics on `repoio-service`, `repoio-mcp`,
      `ingestion-fastapi`, streaming jobs; dashboards + alerts (consumer
      lag, checkpoint failure, DLQ growth).
- [ ] Health/readiness probes on every container; resource limits set on
      streaming and worker containers.
- [ ] Backup jobs for Postgres, object storage/Iceberg, Kafka topic
      config, TDB2 (if ontology deployed) — **and a restore drill
      executed successfully on staging data**.
- [ ] Images pinned by digest, scanned in CI; no secrets in images or
      manifests.
- [ ] Helm chart deployed to staging on AKS.
- [ ] Kafka client 4 in the stream, with a Spark version that supports it
      (Mohamed, 2026-12-26).

**Exit gate:** "Helm chart deployed to staging on AKS" — with the restore
drill's evidence attached.

---

## M7 — Workflow capability

**Scope:** BPMN authoring, workflow definitions, validation, versioning,
service integration; execution delegated to the runtime.
**Skills:** `repoio-workflow-python` (Part 1)

- [ ] Repo.io flow designer (ADR-0002) as an OpenUI5 control: step
      cards, "+" insert, automatic layout, RTL; clean destroy.
- [ ] Flow model → BPMN 2.0 compiler in `repoio-service`, with tests
      (every node type, every branch ends, no `scriptTask`).
- [ ] Repo.io-specific property panels (approvers, conditions,
      ownership, validation) in OpenUI5 forms.
- [ ] Definitions persist through Repo.io APIs to the control plane with
      versions; published versions immutable.
- [ ] Flowable integrated **behind an adapter**; edition/license/
      deployment model confirmed and recorded as an ADR.
- [ ] A designed workflow executes end-to-end: approvals, task state,
      retries, audit history.
- [ ] Workflow events published to Kafka where async integration is
      configured.
- [ ] `repoio-service` remains the auth/governance façade — no business
      logic pushed into the engine.
- [ ] Write-back Task node type available in the designer palette
      (execution and adapters ship with M9 — see the `repoio-integrations`
      skill).
- [ ] Workflows tagged with applicable entity/domain so request forms
      can offer the right published workflows (see the
      `repoio-templates-refdata` skill).
- [ ] Journey J7 (design & publish a workflow) in `docs/user-journey.md`
      passes end to end, including the validate → version → publish
      separation.

**Exit gate:** "Users can design and publish governed workflows; execution
delegated to a workflow runtime" — demonstrated end to end.

---

## M8 — Python runtime for workflow Script steps

**Scope:** isolated execution of the Script steps of published workflows.
There is no Python Workspace screen (ADR-0004); scripts are authored and
test-run in the flow designer's Script step (ADR-0002).
**Skills:** `repoio-workflow-python` (Part 2)

- [ ] `repoio-python-runtime/` workers: disposable containers with CPU/
      memory/disk/time limits; no Docker socket or host mounts; default
      no outbound network (allowlist config).
- [ ] Script steps invoked from published workflows via the secured
      worker integration (never executed inside Flowable), as the
      requesting user.
- [ ] Script versions (with the workflow version), run metadata, logs and
      audit stored in the control plane.
- [ ] Dependency flow: pinned manifest → approval → build from approved
      registry → scan → immutable image. No run-time `pip install`.
- [ ] RBAC actions separated (author, approve, execute, publish,
      administer), enforced at API **and** worker boundaries.
- [ ] Test run from the Script step panel uses the same workers and
      limits.
- [ ] Negative tests: unpermitted execution denied; out-of-allowlist
      package rejected; worker kill mid-run leaves no orphaned state.
- [ ] Audit records initiating identity + script version for every run.

**Exit gate:** "Script steps of published workflows run in isolated
workers as the requesting user, never in API processes" — demonstrated,
including the negative tests.
---

## M9 — Connections hub & workflow-driven write-back

**Scope:** connections registry + admin UI, secret-store integration,
C4C/ERP write-back adapters, Write-back Task execution, data-platform
federation (Databricks, Snowflake, Data Fabric).
**Skills:** `repoio-integrations` (routing: after M7 — workflows must
exist first, since write-back is workflow-driven)

- [ ] A create written back returns the target's own ID (C4C account ID from C4C, ERP number from ERP): it is
      written to the golden record's xref at once, shown on the request and the golden record, and sent to the
      requester as a console notification; the next pull of that account joins the same master ID (ADR-0021 §4b).
- [ ] C4C's two identifiers are both kept: `ObjectID` as the source key in the xref, the account ID as the code people
      see (ADR-0021 §4b, Mohamed, 2026-12-25).
- [ ] The request page's write-back section shows the code each target system returned, with a copy button (today it
      only says the change was written).
- [ ] `connections` registry in the Postgres control plane: name, type
      (`sap_c4c`, `sap_erp`, `sqlserver`, `rest_api`, file upload),
      endpoint URL, auth method, status, health. (Data platforms reading
      golden records are not connections — ADR-0006.)
- [ ] **REST API (custom)** connection type (ADR-0016): form with base URL,
      auth (OAuth 2.0 client credentials, API key, bearer, basic — secrets
      in the secret store), health path, resources (path, records
      JSONPath, key, entity, paging, *updated since*); Test connection
      checks auth + health + one sample page per resource and infers the
      columns; generic REST write-back adapter (allowlist, idempotency
      header, read before write); egress allowlist; no scripting.
- [ ] **Token storage verified by direct table inspection: no token
      material in Postgres anywhere** — secrets in Vault / Azure Key
      Vault; registry holds references (+ masked display hint only).
- [ ] Secret store choice confirmed (Vault vs Azure Key Vault) and auth
      schemes per connection type (PAT, OAuth2, service principal, key
      pair) documented.
- [ ] Connections admin UI (OpenUI5, Admin area): list with health,
      per-type CRUD forms, working **Test connection** action, audit
      trail of every connection change.
- [ ] RBAC: `administer connections` is a separate action — a user
      without it can neither modify connections nor see token material.
- [ ] Periodic health checks run; failures surface in the admin console
      and alerting.
- [ ] Source connections (C4C, ERP, SQL Server) feed ingestion connectors
      and write-back adapters from the same connection record — no
      duplicated credential config.
- [ ] Write-back Task executes: an approved ChangeRequest whose workflow
      contains the node writes to the target via `repoio-clients` adapter
      (integration test against a stubbed C4C/ERP service recording
      calls).
- [ ] **Negative path:** a ChangeRequest approved through a workflow
      *without* the Write-back node produces zero source writes.
- [ ] Idempotency: workflow retry does not double-write (keyed by
      ChangeRequest id + version).
- [ ] Conflict path: source value changed since match → routed to review,
      no silent overwrite.
- [ ] Field allowlists per source system enforced — out-of-allowlist
      fields refused by the write-back API.
- [ ] Every write-back attempt audited (who, workflow version, fields,
      source response, timestamp).
- [ ] Federation: an external platform's granted identity reads golden
      tables through the Iceberg REST catalog; an ungranted identity
      cannot. Any non-federation export pipeline is justified in writing.
- [ ] Data-platform ingest mode: a Databricks/Snowflake/Fabric connection
      usable as a pull source (connector + Airflow DAG).
- [ ] Journey J9 (administer connections & write-back) in
      `docs/user-journey.md` passes end to end, including the masked-token
      behavior and the Test connection action.

**Exit gate:** admins manage connections (URL + token in the secret
store) from the admin UI; approved ChangeRequests write back to C4C/ERP
only via workflows containing a Write-back Task — demonstrated with the
happy path, the no-node negative path, and the conflict path.

---

## M10 — Analytics & broadcasts *(proposed 2026-11-29, needs confirmation)*

**Scope:** reports list, report page and report studio over golden data
and platform metrics (ARCHITECTURE.md §2.8); broadcasts with schedules
and recipients; the Node export worker (ECharts SSR, PDF, PPTX, XLSX —
ADR-0003). Rows 34–35 of `docs/feature-coverage.md`.

- [ ] Spec under `openspec/changes/` reviewed and approved.

---

## Ontology track (parallel-capable, post-M1)

**Scope:** `repoio-ontology/` V1 per the architecture section 2.3.
**Skills:** `repoio-ontology`

- [ ] Namespace strategy, ontology ownership and version approval
      process documented (the "remaining details" from ARCHITECTURE.md).
- [ ] Jena + Fuseki + TDB2 deployed via compose; secured SPARQL
      endpoint behind Repo.io authn/authz.
- [ ] Bounded RDFS/OWL profile documented; reasoner behind an adapter.
- [ ] SHACL shapes for agreed business constraints, versioned.
- [ ] Relationship types and instances materialized into the RDF graph:
      types as object properties, instances as triples over canonical
      entity IDs; the Ontology Explorer renders instance edges with
      their change-request provenance.
- [ ] Turtle/RDF-XML import/export round-trips.
- [ ] Links from concepts to canonical entity IDs / model attributes / KPIs /
      catalog assets.
- [ ] Benchmark: Jena/Fuseki/TDB2 against expected graph size, query
      patterns and concurrency before production sizing.
- [ ] MCP semantic tools are permission-filtered.

**Ontology capabilities (product owner, 2026-12-18: "سجل هنفذ كله" — all eight recorded, to be built on the V1
base above; each gets its own `openspec/changes/` spec before code; suggested first: 1):**

1. [ ] **Live knowledge map:** golden records as nodes and their governed relationships as edges (school ↔ teachers ↔
       the bookshop that supplies it ↔ governorate ↔ products), expand on click; a **time slider** shows the map as it
       was on a date (Iceberg time travel), who merged with whom and when. Permission-filtered, display fields only.
2. [ ] **Ask in Arabic:** a plain-language question ("primary schools in Giza that buy from Al-Nour bookshop") resolved
       through the ontology's concepts (stage, governorate, buys-from) into governed queries, answered with their
       source. Lives in the MCP server as tools for AI agents (the owner, 2026-12-18: not a console workspace),
       per-user scopes, personal data tokenised by `prompt_shield` (ADR-0025).
3. ~~**Arabic matching vocabulary (SKOS)**~~ — removed by the owner on 2026-12-18 ("نشيل موضوع القاموس"); matching
       keeps its own rules (first-word gate, stopwords) in the model.
4. [ ] **Business rules made visible (SHACL):** rules written in business terms ("every school has a governorate",
       "a teacher in at most 3 schools"), a violations board, violations routed to stewardship.
5. [ ] **Inference with "why":** derived facts (district → governorate → region, "main distributor" from its links),
       each with its chain of reasons; bounded profile, reasoner behind the adapter.
6. [ ] **Impact analysis before a change:** changing a concept or definition lists the models, templates, reports,
       workflows and agents it touches.
7. [ ] **One definition for all:** a concept ("active customer") defined once and used by the console, Power BI and
       agents alike.
8. [ ] **Unusual networks:** one phone on many customers, tight rings of linked records; suggestions to stewards only
       (ADR-0013: optimisation suggests, people decide), in Match detection.

Where they show (owner, 2026-12-20, on the one-screen network, openspec/changes/ontology-workspaces):
- (1) the knowledge map: relationship lines between golden records on the same network; its **time slider** in the
  dock at the bottom, beside the path.
- (7) definition: the side panel's first section when a domain or concept is opened.
- (4) business rules: a "Rules" section in the side panel, and a small red mark on a node with violations.
- (5) inferences with "why": a "What follows from it" section in the side panel.
- (6) impact: a "What uses it" section in the side panel.
- (8) unusual networks: in Match detection, not on this screen. (2) asking in Arabic: in the MCP server.

**Exit gate:** V1 scope delivered with the benchmark results recorded.
