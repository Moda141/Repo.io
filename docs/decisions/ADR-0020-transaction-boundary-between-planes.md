# ADR-0020 — Transactions, concurrency and rollback across the two planes

- Status: **accepted** (2026-11-26, Mohamed) — raised by the architecture
  review (point B). Components chosen in ADR-0024.
- Amends:
  - ARCHITECTURE.md §2.2 (who writes golden tables) and §2.4 (how an
    approved change reaches the golden record);
  - `.claude/skills/repoio-streaming-mdm/SKILL.md` and
    `.claude/skills/repoio-iceberg-catalog/SKILL.md` (single writer,
    commit rules).
- Does not change:
  - Postgres 15 is the control plane, Iceberg v3 the data plane; golden
    records never sit in Postgres;
  - Kafka topic names (`raw.`, `staged.`, `matched.`, `golden.`,
    `changes.<entity>`);
  - Splink owns matching, OR-Tools only suggests (ADR-0013);
  - write-back is workflow-driven (§2.4, ADR-0021).

## Context

Iceberg is a table format, not a transactional database. It commits one
table at a time with optimistic concurrency: a writer prepares new files,
then swaps the table's metadata pointer in the catalog; if another writer
committed first, the commit is validated again and may fail. There are no
row locks, no multi-statement transactions and no foreign keys.

Repo.io needs real transactions for requests, tasks and approvals, and
needs merges, unmerges and approved edits on golden records to be atomic,
ordered and free of lost updates. The review asked six questions: who
manages transactions, atomicity of merge and unmerge, concurrent updates,
the optimistic concurrency mechanism, lost updates, and rollback.

## Decision

### 1. Two planes, two kinds of transaction

| Plane | Store | Holds | Transaction model |
|-------|-------|-------|-------------------|
| Operational (control) | Postgres 15 (`repoio-service` schema; Flowable in its own schema on the same cluster) | change requests, workflow and task state, steward decisions (merge, not-a-match, unmerge, must-link, cannot-link), relationship requests, templates, reference data, connections, outbox | ACID, serializable where noted, row versions for optimistic locking |
| Data (lakehouse) | Iceberg v3 tables through the REST catalog | raw, staged, matched, golden, `change_log`, `audit` | One atomic snapshot commit per table, optimistic concurrency, idempotent micro-batches |

**`repoio-service` owns every business transaction.** A user action
(submit, approve, merge, unmerge, reject) is one Postgres transaction. It
never writes an Iceberg table directly.

### 2. The transaction boundary: a transactional outbox

The only bridge from the control plane to the data plane is an **outbox
table in Postgres**, written in the **same transaction** as the business
change:

```
BEGIN
  UPDATE change_request SET status = 'approved', version = version + 1
    WHERE id = :id AND version = :expected;          -- optimistic lock
  INSERT INTO outbox (event_id, aggregate, aggregate_id, type, payload, created_at)
    VALUES (...);                                     -- same transaction
COMMIT
```

The outbox is relayed to Kafka by **Debezium** (Postgres connector with
the Outbox Event Router, on Kafka Connect — ADR-0024): it reads committed
rows from the Postgres write-ahead log, in commit order, at least once,
with no polling of the table. Sent rows are removed by a housekeeping
job. Consumers are idempotent on
`event_id`. A crash between commit and publish only delays the event; it
never loses it or publishes an uncommitted change.

- Approved edits to a golden record are published to `raw.<entity>` as
  records of the internal source **`repoio`** (a steward-authored source
  record), carrying the change request id and version. They flow through
  standardise, DQ and survivorship like any source, so a steward edit is
  checked the same way as a source change.
- Steward decisions (merge, not-a-match, unmerge as cannot-link, must-link)
  are rows in the control plane. The match/cluster job reads decisions
  newer than its last processed decision sequence at the start of each
  micro-batch and re-clusters the touched components.

### 3. One writer per golden table

The **survivorship job of each entity is the only writer** of
`golden_<entity>` and of that entity's `change_log` rows. Request
approvals, merges and unmerges reach golden records only through it.
Maintenance (compaction, snapshot expiry, orphan cleanup) runs as
scheduled jobs that retry on commit conflict and never change row values.

Consequences:

- Writes to one golden record are **serialized** by the stream: Kafka
  partitions by `master_id` (or by source key before a master id exists),
  so two changes to the same record are applied in order, in the same job.
- Iceberg commit conflicts are limited to maintenance jobs, which retry.
- No user request waits on an Iceberg commit; the console shows the
  request as **Approved · applying**, then **Applied** when the
  survivorship job confirms (see §6).

### 4. Atomicity of merge and unmerge

A merge or unmerge is decided in one Postgres transaction (decision row +
outbox row) and applied in **one micro-batch** of the survivorship job:

- The batch computes the new golden rows (for a merge: one surviving
  `master_id`, the other marked `merged_into`; for an unmerge: the split
  records with restored or new master ids) and the field-level
  `change_log` rows.
- Golden rows are written with one `MERGE INTO` commit (deletion vectors
  keep it cheap). `change_log` and `audit` are written in the same batch.
- Each commit carries the batch id in its snapshot summary
  (`repoio.batch-id`). On restart, the job checks the last committed batch
  id per table and skips what is already committed, so a batch is applied
  **exactly once in effect**, even though Iceberg commits table by table.
- If the pinned REST catalog supports multi-table commits
  (`/v1/transactions/commit`), golden, `change_log` and `audit` are
  committed together; this is verified in the M2 engine matrix. Until
  then, readers treat the golden snapshot as authoritative and
  `change_log` as complete up to the last committed batch id.
- Unmerge is never an undo of files: it is a governed change request
  that adds a cannot-link and lets the job recompute (journey J5).

### 5. Concurrency and lost updates

Three layers, from the user to the files:

1. **Control plane — optimistic locking.** Every mutable row (change
   request, task, template, list value, decision) has a `version`.
   Updates use `WHERE id = ? AND version = ?`; zero rows updated means
   someone else changed it first, and the API returns `409 Conflict`
   with the current version. Steward queues are claimed with
   `SELECT … FOR UPDATE SKIP LOCKED`, so two stewards never open the same
   pair as theirs.
2. **Business level — base version on every change request.** A change
   request records the golden record's version it was based on (the
   record's `version` column, advanced by every survivorship commit;
   Iceberg v3 row lineage `_last_updated_sequence_number` is kept as
   provenance). When the survivorship job applies the request:
   - same base version → apply;
   - record changed since, **on different fields** → apply (field-level
     merge), with the newer values kept;
   - record changed since, **on the same fields** → do not apply; the
     request goes back to the approver as **Conflict** with the three
     values (base, current, proposed). Nothing is overwritten silently.
3. **Data plane — single writer + Iceberg validation.** The single
   writer removes concurrent business writes; Iceberg's commit validation
   (serializable isolation on golden tables) catches anything else, and
   the job retries a failed commit by recomputing the batch.

### 6. Closing the loop

The survivorship job emits `changes.<entity>` with the change request id
for every applied (or refused) request. `repoio-service` consumes it,
idempotently, and moves the request to **Applied** or **Conflict** in a
Postgres transaction; the workflow continues (for example to its
Write-back step, ADR-0021). The request's audit shows both commits: the
approval (Postgres) and the application (Iceberg snapshot id).

### 7. Rollback

| Situation | What happens |
|-----------|--------------|
| A business transaction fails | Postgres rolls back; nothing reached the outbox. |
| An approved change must be undone | A new governed **revert** change request, built from `change_log`, approved like any change. History keeps both. |
| A wrong merge | An unmerge change request (cannot-link + recompute). |
| A faulty pipeline run (bad rule, bad model) | Operational runbook, admin-only and audited: roll the golden table back to the snapshot before the run (`rollback_to_snapshot`), mark the affected batches, fix the rule or model version, replay from `raw` (raw is append-only). Then rebuild the search projection (ADR-0014) and re-emit `changes.<entity>` for the touched records. |
| A workflow fails after approval | Flowable keeps the instance; the failed step is retried or handed to a person. No step tries to undo another system's transaction; compensation is an explicit step (saga). |

There is no distributed transaction (no XA, no two-phase commit) between
Postgres, Kafka, Iceberg and source systems. Each boundary is crossed by
the outbox, idempotent consumers and explicit compensation.

## Consequences

- Requests become **applied asynchronously**, usually within one
  micro-batch interval. The console shows the intermediate state.
- The internal source `repoio` gets a survivorship rule (steward edits win
  per field unless a rule says otherwise), versioned like the other rules.
- New control-plane tables: `outbox`, `steward_decision` (with a
  sequence), and a `version` column on every mutable table.
- Golden tables get a `version` column and the `repoio.batch-id` snapshot
  property; the M2 engine matrix records whether multi-table commits are
  available.
- Acceptance tests (M3/M7): kill the survivorship job between table
  commits and restart (no duplicate, no missing change log); two
  approvers change the same field (second gets Conflict); two stewards
  claim the same pair (one wins); outbox relay crash (event delivered
  once in effect); snapshot rollback runbook on a test table.

## Resolved points (2026-11-26)

- **REST catalog:** Apache Polaris first, Lakekeeper as the fallback,
  decided by the M2 engine matrix (Iceberg v3, Entra sign-in, vended
  credentials). Multi-table commits are used if available and are **not**
  a requirement: the batch id in §4 keeps batches exactly once in effect
  without them.
- **Steward edits:** a steward edit wins and **locks** the field. A later
  source value for a locked field does not overwrite it; survivorship
  raises a review task to the domain's stewards (keep the steward value,
  or take the source value and unlock). This reuses the Conflict path in
  §5. Domains may list fields that are never locked.
