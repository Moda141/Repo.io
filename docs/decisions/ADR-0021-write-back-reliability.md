# ADR-0021 — Write-back reliability: asynchronous, outbox-driven, idempotent

- Status: **accepted** (2026-11-26, Mohamed) — raised by the architecture
  review (point C). Components chosen in ADR-0024.
- Amends:
  - ARCHITECTURE.md §2.4 (execution model, retries, failures, conflicts);
  - `.claude/skills/repoio-integrations/SKILL.md` (write-back flow);
  - ADR-0016 (REST write-back uses the same dispatcher).
- Does not change:
  - write-back happens **only** from a workflow's Write-back step; no
    automatic consumer of `changes.<entity>` writes to a source;
  - field allowlists per target system, conflict check before writing,
    idempotency keyed by change request and version, every attempt
    audited (§2.4);
  - secrets stay in the vault; connections keep references.

## Context

Writing approved changes back to SAP C4C and SAP S/4HANA is the riskiest
part of the platform: a duplicate write, a lost write or a silent
overwrite of a newer SAP value damages the system of record. §2.4 already
requires workflow-driven, idempotent, conflict-checked writes. The review
asked for the missing mechanics: synchronous or not, what happens when SAP
refuses, retries, idempotency keys, preventing duplicates, conflict
handling, and an outbox or equivalent.

## Decision

### 1. Asynchronous, through an outbox

```
Workflow reaches Write-back step (Flowable)
  → repoio-service, in ONE Postgres transaction:
      INSERT write_back_command (cr_id, cr_version, target, record_key,
                                 payload, idempotency_key, status='pending')
      INSERT outbox row
    and returns at once; the Flowable step waits for a message
  → write-back dispatcher claims the command
      (SELECT … FOR UPDATE SKIP LOCKED; one in flight per target record)
  → conflict check (read the current SAP value)
  → adapter call (C4C OData, S/4HANA OData/RFC, REST)
  → result stored on the command + audit
  → message correlated back to the Flowable instance
      (Succeeded · Conflict · Failed)
```

The workflow never holds an HTTP call to SAP open. Flowable's step is a
**receive task** completed by the dispatcher's result, so a slow or
offline SAP system delays only that request.

### 2. Idempotency and duplicate prevention

- **Idempotency key** = `(target connection, change request id, change
  request version, record key)`, unique in `write_back_command`. Retrying
  the workflow step finds the existing command instead of creating a new
  one.
- **One in flight per record.** The dispatcher serializes commands per
  `(target, record key)`; a second command for the same SAP record waits
  until the first one finishes.
- **Per target, the strongest guard the API offers:**
  - **ETag / If-Match** where the OData service supports it (many
    S/4HANA APIs such as Business Partner do): the write carries the ETag
    read during the conflict check, so SAP itself refuses a write over a
    newer version.
  - **Idempotency header** for REST APIs that support one (ADR-0016).
  - **Read-before-write** everywhere else: if SAP already holds the
    intended values (a previous attempt succeeded but its response was
    lost), the command is marked **Succeeded** without writing again.
- **Echo suppression.** The values Repo.io wrote come back through
  ingestion (C4C push, ODP delta). The incoming record carries the same
  values as the golden record, so survivorship records no change and
  nothing is written back again; the command id is kept on the audit
  entry to link the echo.

### 3. Retries

| Failure | Examples | Behaviour |
|---------|----------|-----------|
| Transient | timeout, connection error, HTTP 429, 502, 503, 504, SAP lock on the object | Retry with exponential backoff and jitter (default: 6 attempts over about one hour, set per connection). The ETag or read-before-write check runs again before each attempt. |
| Permanent | HTTP 400, 404, 409, 412 (ETag mismatch), SAP business error message (validation, missing mandatory field) | No retry. The command becomes **Failed** (or **Conflict** for 409/412). |
| Retries exhausted (transient) | | **Waiting for system**; resumes when the health check is green; **Failed** after the maximum wait. |

Retries and the circuit breaker use **Resilience4j** (ADR-0024), one
breaker per connection. When retries are exhausted on a **transient**
error, the command does not fail: it moves to **Waiting for system** and
resumes on its own when the connection's health check (Connections hub)
is green again. Only permanent errors, or a wait longer than the
connection's maximum (default 24 hours), end as **Failed**.

### 4. When SAP refuses, or conflicts

- **Failed** creates a **write-back task** for the request's owner and the
  domain's stewards, with SAP's message (text and code), the payload and
  the attempts. They can fix the data and **retry**, or **cancel** the
  write-back. The golden record is not rolled back automatically: it
  stays approved in Repo.io, and the task shows that SAP differs.
- **Conflict** (SAP changed since Repo.io read it) creates a review task
  with three values per field: what Repo.io last read, what SAP has now,
  and what was approved. The reviewer chooses:
  - **Write anyway** (a new attempt with the fresh ETag; audited as an
    override);
  - **Keep SAP's value** (the SAP change flows in as a source change and
    survivorship decides; the write-back is cancelled);
  - **Send back** to the requester.
- The workflow definition decides what happens next for each outcome
  (continue, stop, notify), as part of the versioned Write-back step.

### 4b. When the target creates the record (added 2026-12-12, Mohamed)

- Each target returns its own ID: a write to SAP C4C returns the C4C account ID, a write to SAP ERP returns the ERP
  customer (business partner) number. Repo.io never waits for one system to copy a record to the other.
- On **Succeeded**, the returned ID is written at once to the golden record's cross-reference (`<entity>_xref`, source
  = that system, source key = the returned ID), in the same transaction that closes the command. When the next pull
  brings the new account in, it lands on the same master ID through the xref, so the record Repo.io created never
  comes back as a new customer or a duplicate pair.
- The **requester is notified** in the console's notification tray (e-mail later) with the system and the ID, and the
  ID shows on the request and on the golden record. This is part of the Write-back step itself, not left to the
  workflow designer.
- **C4C has two identifiers, both kept** (added 2026-12-25, Mohamed): the `ObjectID`, which the pull already uses as
  the source key, goes to the cross-reference; the account ID people use in C4C is the one shown to the requester (the
  notification, the request, the golden record). The account ID is never used to join records.

### 5. Ordering and partial writes

- A change request that writes several SAP objects (for example a
  business partner and its sales areas) is sent in the order the adapter
  defines. Where the API supports a batch with change sets (OData
  `$batch`), the related writes go in one change set so SAP applies them
  all or none.
- Where it does not, each object is its own command; a partial failure
  leaves a Failed command with the objects already written listed, and
  the task above resolves it. Nothing is undone in SAP automatically.

### 6. Audit and observability

Every command keeps its attempts: time, adapter, request summary (no
secrets, no full bodies for personal data), SAP response code and
message, duration. Metrics per connection: pending, in flight, succeeded,
failed, conflicts, retry rate, age of the oldest pending command, with
alerts on the age and the failure rate.

## Consequences

- New control-plane tables: `write_back_command`, `write_back_attempt`;
  the shared `outbox` from ADR-0020.
- The Write-back step in the flow designer gets: target, field mapping,
  allowlist, retry policy (attempts, window), and the next step for
  Succeeded, Conflict and Failed.
- Adapters in `repoio-clients` implement: read current state (with ETag),
  write (with If-Match where available), and classify errors as transient
  or permanent.
- Acceptance tests (M9) add: kill the dispatcher after the SAP call and
  before saving the result (no double write on restart); SAP returns 503
  three times then 200 (one write); SAP returns a business error (task,
  no retry); SAP value changed (Conflict, nothing written); the echo of
  a write-back does not trigger another write-back; a create returns the target's ID, which lands in the xref and in
  the requester's notification, and the next pull of that account joins the same master ID.

## Resolved points (2026-11-26)

- **Guards:** ETag / If-Match is mandatory wherever the target service
  supports it; read-before-write everywhere else. The first adapter is
  S/4HANA Business Partner.
- **Retry defaults:** 6 attempts over about one hour, then Waiting for
  system, up to 24 hours; both set per connection.
- **Who receives Failed tasks:** business and validation errors go to the
  requester and the domain's stewards; technical errors (sign-in,
  endpoint, mapping) go to the integration team.

## Amendment — C4C writes carry the ETag (Mohamed, 2026-12-22)

Write-back to SAP C4C uses the ETag: the adapter reads the object with its ETag, checks the base values, and sends the
change with `If-Match: <etag>`, never `*`. HTTP 412 is a **Conflict** task, not a retry. *Write anyway* reads a fresh ETag
first. A create has no ETag: it is protected by the read-before-write and the idempotency key. Built in M9.

## Still to confirm

- With the SAP teams: on the tenant's own C4C services, that every object in scope returns an ETag; which S/4HANA services support ETags and
  `$batch` change sets for the objects in scope.
