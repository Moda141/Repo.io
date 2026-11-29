# ADR-0022 — Security architecture: RBAC + ABAC, row and column security, masking, service identity, immutable audit, secret rotation

- Status: **accepted** (2026-11-26, Mohamed) — raised by the architecture
  review (point D). Components chosen in ADR-0024. **Amended** 2026-11-29
  (Mohamed): unmasking is granted per repository — see
  [Amendment 2026-11-29](#amendment-2026-11-29--sensitive-data-access-per-repository).
- Amends:
  - ARCHITECTURE.md (a security section; §2.5 federation access);
  - ADR-0006 (which tables data platforms may read directly);
  - ADR-0009 (grants gain attributes, not only roles);
  - `repoio-spec` (classification on every field);
  - `.claude/skills/repoio-mcp-identity/SKILL.md`.
- Does not change:
  - sign-in through Microsoft Entra ID; Repo.io never holds passwords;
  - role→domain grants enforced server-side (CLAUDE.md rule 14);
  - AI agents act with the user's own scopes (rule 9);
  - secrets live in the vault, connections keep references (rule 13);
  - only an Admin issues API tokens.

## Context

Repo.io holds Customer, Vendor and Employee master data: names, phone
numbers, national IDs, addresses, bank details of vendors, employee
records. The design already commits to per-user agent scopes, server-side
domain access, segregation of duties, a full audit trail and controlled
write-back. The review asked to turn these into an architecture: RBAC and
ABAC, row-level and column-level security, masking, service-to-service
authentication, immutable audit and secret rotation.

## Decision

### 1. One policy model, enforced in two places

Every access decision uses the same policy, evaluated by a **policy
module in `repoio-service`** (the policy decision point):

- **RBAC** — roles assigned on Department, Team or User (ADR-0009) grant
  **actions** (read, request, approve, steward, author templates,
  administer connections, issue tokens…) on **domains** and
  **repositories**.
- **ABAC** — attributes narrow a grant. Subject attributes: org unit,
  business line or company code, sales organisation, employment type.
  Resource attributes: domain, repository, business line, data
  classification of each field, record owner. Context: channel (console,
  API, MCP agent), and whether the action is a read, a request or an
  approval.
- Policies are **versioned configuration** reviewed like workflows, with
  deny by default. Role names are deployment configuration, never code.

Enforcement points (policy enforcement points):

| Path | Enforced by |
|------|-------------|
| Console, REST, GraphQL | `repoio-service` before every query and every response |
| MCP tools (agents) | the same `repoio-service` calls, with the user's token; never a direct store |
| SQL (BI, Trino) | Trino access control rules generated from the same policies (row filters, column masks) |
| Data platforms reading Iceberg in place | the REST catalog, at **table** level only (see §3) |
| Ontology / SPARQL | `repoio-ontology` through `repoio-service` authorization (ADR-0023) |
| Search (OpenSearch) | query-time filters from the same grants (ADR-0014) |

### 2. Row-level and column-level security

- **Row level:** a grant can be limited by attributes of the record
  (business line, company code, sales organisation, region, record
  owner). `repoio-service` adds the filter to every query; Trino applies
  the same filter as a row filter. A user never receives a row outside
  their grant, and counts never reveal hidden rows.
- **Column level:** every field in `repoio-spec` carries a
  **classification**: `public`, `internal`, `confidential` or
  `restricted` (for example: national ID, personal phone and address,
  vendor bank account, employee personal data). Grants state the highest
  classification a role may see per domain.
- A field above the user's level is either **masked** (see §4) or
  **omitted**, as the field's policy says. Exports, reports, broadcasts,
  search results and agent tool responses use the same rule.

### 3. Data platforms reading in place

Direct Iceberg access through the REST catalog hands out file access, and
files cannot hide rows or columns. Therefore:

- A data platform identity may read a golden table **directly** only if
  its grant covers the **whole table**: all rows and all columns. The
  catalog vends short-lived, table-scoped storage credentials.
- When the grant has row filters or excludes columns, the platform reads
  **through Trino** (JDBC/ODBC), where the filters and masks apply.
- Tables are designed for this: `restricted` fields of a domain live in a
  separate golden table (for example `golden_employee_restricted`, joined
  by `master_id`), so most consumers can read the main table directly.

### 4. Masking

- Masking rules are per field: partial (`••••••••1234` for a national ID,
  `010•••••567` for a phone), hashed (for joins without revealing the
  value), or full.
- Unmasking is an attribute of the grant, and for `restricted` fields it
  also needs a reason; each unmasked view is audited with the reason.
- Masking applies before data leaves `repoio-service` or Trino; the
  console never receives the clear value it then hides.
- Logs, traces and error messages never contain `confidential` or
  `restricted` values (structured logging with field redaction).

### 5. Segregation of duties

Enforced by the policy module as hard rules, not by the UI: nobody
approves their own request, releases their own stopped request, or
confirms their own first match decision; second-steward rules for
sensitive merges (J5); template authors cannot publish their own
template without review where the domain requires it. OR-Tools assignment
treats these as hard constraints (ADR-0013, ADR-0019).

### 6. Service-to-service authentication

- **Workload identity per service:** each service (`repoio-service`,
  `repoio-mcp`, `repoio-ontology`, Flowable, the dispatcher, Spark jobs,
  Airflow, the export and Python workers) runs with its own identity —
  Entra workload identity federation on AKS (no client secrets in pods)
  for calls to Entra-protected APIs and Azure resources.
- **mTLS inside the cluster** for service-to-service calls, with
  certificates issued and rotated automatically by Istio in ambient mode
  (ADR-0024).
- **Least privilege per service:** separate Postgres users per service
  and schema; Kafka ACLs per topic (only survivorship produces
  `golden.` and `changes.<entity>`); the Iceberg catalog grants each job
  only its tables; Flowable calls `repoio-service` with a service role
  that can only run workflow steps.
- **User context is propagated**, never replaced: a service acting for a
  user passes the user's token (or an on-behalf-of token), so agents,
  workflows and exports keep the user's grants. Service identities never
  read business data for a user without that context.

### 7. Immutable audit

- One **append-only audit** stream for every security-relevant event:
  sign-in, grant changes, reads of `restricted` data, unmasking, every
  request, approval, merge, unmerge, write-back attempt, token issue,
  connection change, policy change, agent tool call (allowed and denied).
- Written once by an audit writer to the Iceberg `audit` table; no
  service has update or delete rights on it.
- **Tamper evidence:** each entry carries the hash of the previous entry
  in its partition; daily, the chain head is anchored to **immutable
  storage** (Azure Blob immutability with a time-based retention policy,
  WORM). A verification job checks the chain and alerts on any break.
- Retention per event type, set with Legal; deletion only by retention
  expiry, never by an API.

### 8. Secrets and rotation

- Secrets live in Azure Key Vault (ADR-0024); connections reference them
  by name, services read
  them at use time with a short cache.
- **Rotation** without downtime: a secret has a current and a next
  version; adapters accept both during the overlap; after rotation,
  **Validate** runs automatically on every connection that uses it.
- Expiry dates are tracked; alerts fire 30 and 7 days before a secret or
  certificate expires.
- Prefer secretless options: certificates or federated credentials for
  Entra apps, workload identity for Azure, dynamic database credentials
  from Vault where available.
- API tokens issued to people and apps have an expiry, can be revoked,
  and are stored only as hashes.

### 9. Data protection

TLS 1.2+ everywhere; encryption at rest for object storage, Postgres,
Kafka and OpenSearch; backups encrypted; personal data in non-production
environments masked or synthetic; Employee data restricted to HR roles by
default.

## Consequences

- `repoio-spec` gains `x-classification` (and an optional masking rule)
  on every field; a schema without it fails validation.
- A policy module and its versioned policy files in `repoio-service`;
  a generator for Trino access-control rules from the same policies.
- Restricted fields move to separate golden tables where direct platform
  access is expected.
- New tests (M5/M6): a user without the attribute gets no rows (not empty
  values); a masked field is masked in the API, Trino, export, search and
  MCP; a direct Iceberg read is refused for a filtered grant; an audit
  entry altered in storage fails verification; a rotated secret keeps
  every connection healthy.

## Resolved points (2026-11-26)

- **Policy engine:** Open Policy Agent, shared by `repoio-service` and
  Trino (OPA access-control plugin for row filters and column masks).
  Lists and searches use partial evaluation (the policy becomes one query
  filter, not a call per row); single-record decisions are cached briefly.
- **Vault:** Azure Key Vault, read with Entra workload identity.
- **mTLS:** Istio in ambient mode (no sidecars, no code change).
- **Audit anchoring:** Azure Blob Storage immutability (WORM).

## Still to confirm

- The classification of every Phase 1 field, with the data owners and
  Legal, from the draft in `docs/architecture/review-2026-11-response.md`.
- Retention per audit event type, with Legal (proposed: about 7 years for
  change and approval events, 1–2 years for reads of restricted data;
  checked against Egypt's Personal Data Protection Law, No. 151 of 2020).

## Amendment 2026-11-29 — sensitive data access per repository

Context: customer data owners want sensitive customer values (phones,
tax numbers, national IDs, email) hidden from everyone except the people
who work with a given repository — a person granted the Customer domain
for one business line should not read another line's customer phones.

Decision:

1. **Who sees a sensitive value is part of the repository's access.**
   Each repository keeps a list of **named users and teams** with
   *sensitive data access* (never a department, as for template
   authoring in ADR-0009). The list lives in the control plane; a
   repository owner adds and removes entries; every change is audited.
2. **Confidential** fields are shown unmasked to people on the list and
   masked for everyone else. **Restricted** fields stay masked even for
   people on the list; they reveal one value with a reason, and each
   reveal is audited (§4 unchanged).
3. The rule applies everywhere a value leaves the platform: record pages,
   lists, comparisons, survivorship and source values, history, lineage,
   exports, reports, broadcasts, search and MCP tools. Masked values are
   **not searchable** — a search by phone or national ID finds a record
   only for people with access to its repository.
4. Masking still happens in `repoio-service` and Trino before data leaves
   them (OPA evaluates the repository list with the field's
   classification); the console never receives the clear value.
5. Derived attributes inherit the highest classification of their inputs
   (for example the list of all phone numbers is confidential).
6. Domain grants are unchanged: they still decide which repositories and
   records a person sees at all; repository access only decides whether
   sensitive values in them are masked.

Consequence: the repository page gains a **Sensitive data access** tab
(classified attributes, who has access, add or remove); the attributes
tab shows each attribute's classification and masking rule; the
prototype seeds the lists in `model/users.json` (`sensitiveAccess`).

