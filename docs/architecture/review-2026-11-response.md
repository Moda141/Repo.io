# Architecture review — response (points B to E)

- Date: 2026-11-26
- Answers: ADR-0020, ADR-0021, ADR-0022, ADR-0023, with components in
  ADR-0024 — all **accepted** on 2026-11-26, with the choices below.
- Their acceptance tests are part of M3 survivorship, M5 identity, M6,
  M7 workflow persistence and M9 write-back. The platform KPIs are in
  `docs/architecture/kpis.md`.

Each answer says whether the point was **already decided** in
ARCHITECTURE.md or an earlier ADR, was **accepted** in this review, or is still **open**
and needs confirmation.

---

## B. Iceberg is not a transactional database

The review recommends separating an operational database (workflow,
requests, tasks, metadata) from the lakehouse (source records, golden
records, history, analytics), with a clear transaction boundary.

**Already decided:** the two planes exist (Postgres 15 control plane,
Iceberg v3 data plane; golden records never in Postgres). **Accepted:**
the boundary and the mechanics, in ADR-0020.

| Question | Answer | Status |
|----------|--------|--------|
| Who manages transactions? | `repoio-service` on Postgres owns every business transaction (submit, approve, merge, unmerge). It never writes Iceberg directly. Iceberg commits are made only by the pipeline jobs, one atomic snapshot per table. | Accepted (ADR-0020 §1) |
| What is the boundary? | A **transactional outbox** in Postgres, written in the same transaction as the business change, relayed to Kafka at least once to idempotent consumers. | Accepted (§2) |
| Atomicity of merge and unmerge? | Decided in one Postgres transaction; applied in one survivorship micro-batch with one `MERGE INTO` on the golden table. Each commit carries the batch id, so a restart skips what is committed: exactly once in effect. Multi-table catalog commits used if the pinned REST catalog supports them. Unmerge is a governed request (cannot-link + recompute), never an undo of files. | Accepted (§4) |
| Concurrent updates? | **One writer per golden table** (the entity's survivorship job), Kafka partitioned by `master_id`, so changes to one record apply in order. Iceberg commit conflicts are left to maintenance jobs, which retry. | Accepted (§3) |
| Optimistic concurrency control? | Control plane: a `version` on every mutable row, `UPDATE … WHERE version = ?`, `409 Conflict` on mismatch; queues claimed with `FOR UPDATE SKIP LOCKED`. Data plane: Iceberg's optimistic commit with serializable validation on golden tables. | Accepted (§5) |
| Lost updates? | Every change request stores the golden record's **base version**. Changed since on other fields: applied field by field. Changed since **on the same field**: not applied, returned to the approver as Conflict with base, current and proposed values. | Accepted (§5) |
| Rollback? | Postgres rolls back failed business transactions. Business undo is a **revert** or **unmerge** change request built from `change_log`. A faulty pipeline run is fixed by an audited runbook: Iceberg snapshot rollback, replay from append-only `raw`, rebuild of search, re-emit of changes. No distributed transaction; saga with explicit compensation. | Accepted (§7) |

**Chosen:** Apache Polaris (Lakekeeper fallback), multi-table commit not
required; steward edits win and lock the field (see Choices made).

---

## C. Write-back architecture

**Already decided** (ARCHITECTURE.md §2.4): write-back only from a
workflow's Write-back step; field allowlists; conflict check before
writing; idempotency keyed by change request and version; every attempt
audited. **Accepted:** the execution model, in ADR-0021.

| Question | Answer | Status |
|----------|--------|--------|
| 1. Synchronous or asynchronous? | **Asynchronous.** The Write-back step stores a command and an outbox row in one transaction; a dispatcher sends it; the result completes the Flowable step (receive task). The workflow never holds a call to SAP open. | Accepted (ADR-0021 §1) |
| 2. SAP rejects the update? | Business or validation errors are **permanent**: no retry, the command is Failed and a task goes to the owner and stewards with SAP's message; they fix and retry, or cancel. The golden record is not rolled back automatically. | Accepted (§4) |
| 3. Retry mechanism? | Transient errors (timeouts, 429, 5xx, object locks): exponential backoff with jitter, default 6 attempts over about an hour, per connection; circuit breaker per connection. | Accepted (§3) |
| 4. Idempotency keys? | `(connection, change request id, version, record key)`, unique in `write_back_command`. | Decided in §2.4; mechanics accepted (§2) |
| 5. Preventing the same update twice? | Unique command key; one command in flight per SAP record; ETag/If-Match where the OData service supports it; idempotency header for REST; read-before-write otherwise (already applied → Succeeded without writing); echo suppression when the written values come back through ingestion. | Accepted (§2) |
| 6. Conflict between Repo.io and the source? | Read the current SAP value (and ETag) before writing. Changed since Repo.io read it → Conflict task with last-read, current and approved values: write anyway (audited override), keep SAP's value, or send back. | Decided in §2.4; options accepted (§4) |
| Outbox pattern? | Yes: the shared transactional outbox of ADR-0020 plus the `write_back_command` table. | Accepted |

**Chosen:** Resilience4j retries, Waiting for system, Failed tasks routed
by error type. **Still open:** ETag and `$batch` support per SAP service.

---

## D. Security and data access

**Already decided:** Entra ID sign-in; per-user agent scopes; role→domain
grants enforced server-side; segregation of duties in stewardship and
approvals; secrets in a vault by reference; full audit. **Accepted:** the
security architecture, in ADR-0022.

| Item | Answer | Status |
|------|--------|--------|
| RBAC + ABAC | One policy module in `repoio-service`: roles grant actions on domains and repositories (RBAC); subject, resource and context attributes narrow them (ABAC). Versioned policies, deny by default. | Accepted (ADR-0022 §1) |
| Row-level security | Grants limited by record attributes (business line, company code, sales organisation, region, owner); applied in every service query and as Trino row filters. | Accepted (§2) |
| Column-level security | Every `repoio-spec` field has a classification (public, internal, confidential, restricted); grants state the highest level per domain. | Accepted (§2) |
| Attribute masking | Per-field rules (partial, hashed, full), applied before data leaves the service or Trino; unmasking restricted fields needs a reason and is audited. | Accepted (§4) |
| Direct data-platform access | Files cannot hide rows or columns, so direct Iceberg reads are allowed only for grants covering a whole table; filtered grants read through Trino; restricted fields live in separate tables. | Accepted (§3); **amends ADR-0006** |
| Service-to-service authentication | Workload identity per service (Entra workload identity on AKS), mTLS inside the cluster, least privilege per service (Postgres users, Kafka ACLs, catalog grants), user context propagated, never replaced. | Accepted (§6) |
| Audit immutability | Append-only audit with no update or delete rights, hash-chained entries, daily anchor to immutable (WORM) storage, verification job. | Accepted (§7) |
| Secrets rotation | Current and next versions with overlap, automatic Validate after rotation, expiry alerts, secretless options preferred, API tokens stored as hashes. | Accepted (§8) |

**Chosen:** Open Policy Agent, Azure Key Vault, Istio ambient, WORM
anchor. **Still open:** field classifications and audit retention, with
Legal.

---

## E. Ontology engine

**Already decided** (§2.3): Apache Jena with a bounded reasoning profile;
the ontology links to canonical entity IDs, glossary terms, KPIs and
catalog assets and never duplicates the catalog; SPARQL only through
Repo.io authorization. **Accepted:** the ontology as the binding layer, in
ADR-0023.

| Relationship | Answer |
|--------------|--------|
| Ontology | Owns the formal meaning only: classes, properties, how concepts relate, SHACL constraints. Versioned and reviewed. |
| Business glossary | Terms and definitions stay in the Repo.io glossary (control plane); each term `rio:defines` an ontology class or property. |
| Master data model | Projected from `repoio-spec` on every publish; each class and property is `rio:realizedBy` a schema entity and attribute. Unbound attributes and unrealized properties are reported. |
| Reference data | Code lists projected as SKOS concept schemes with a notation per system and `skos:broader` hierarchies (ADR-0017). |
| Semantic relationships | Relationship types as object properties; approved instances as triples between golden record IRIs. |
| Physical data assets | Columns, API fields and topics linked by the catalog's own identifiers (`rio:storedIn`, `rio:exposedAs`), never copied. |
| Golden records | Referenced by IRI (`/id/<entity>/<master_id>`), class and relationships; values read through the API with the reader's grants. |

So the ontology is not a separate knowledge graph: every node is either
authored meaning or a projection of a system of record, and the graph can
be rebuilt from those sources. It is the layer that agents, search, impact
analysis and validation use to go from a business concept to the golden
records, APIs and data assets that implement it.

**Chosen:** the Repo.io glossary (amended 2026-11-29); coverage blocks publishing for
Customer and Vendor.

---

## Choices made (2026-11-26)

| Open point | Choice |
|------------|--------|
| Outbox relay | Debezium Outbox Event Router on Kafka Connect (polling relay kept as fallback) |
| REST catalog | Apache Polaris, Lakekeeper as fallback; multi-table commit not required |
| Steward edits | Win and lock the field; a later source value raises a review task |
| SAP guards | ETag / If-Match wherever supported, read-before-write elsewhere; first adapter S/4HANA Business Partner |
| Retries | Resilience4j; 6 attempts over about an hour, then Waiting for system up to 24 h |
| Failed tasks | Business errors to requester and stewards; technical errors to the integration team |
| Policy engine | Open Policy Agent, shared with Trino; partial evaluation for lists |
| Vault | Azure Key Vault with workload identity |
| mTLS | Istio ambient mode |
| Audit anchor | Azure Blob immutability (WORM) |
| Glossary | Repo.io glossary (control plane) |
| Ontology coverage | Blocks publishing for Customer and Vendor; warning elsewhere |

## Still to confirm

1. With the SAP teams: which C4C and S/4HANA services support ETags and
   `$batch` change sets for the objects in scope.
2. With the data owners and Legal: the classification of every Phase 1
   field (draft: national ID, vendor bank account and employee personal
   data `restricted`; personal phone and address `confidential`;
   institutional accounts `internal`).
3. With Legal: retention per audit event type (proposed: about 7 years
   for changes and approvals, 1–2 years for reads of restricted data).
