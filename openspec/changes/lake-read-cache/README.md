# Lake read cache: answers kept until a table changes

Status: implemented (service), verified in CI by the trial e2e (step 19) and the UI budget.

## Why

The performance baseline (`openspec/changes/performance-baseline`) showed the slow screens wait for Trino: the golden
list, golden stats, match pairs, quarantine and the source tables run 2 to 7 queries each, 300-650 ms per read in CI,
every time a screen opens or a loader refreshes, while the tables mostly have not changed since the last read.

## What changes

`GoldenStore.query` keeps the answer of a lake read in memory under its query, its parameters and the **current
snapshot of every table it reads**. An Iceberg table changes only by a new snapshot, so:

- while the tables are at the same snapshot, the same read is answered from memory (no data query in Trino);
- a commit (a stream batch, an upload, a steward decision applied by the stream, maintenance) gives the table a new
  snapshot, the key changes and the next read goes to Trino; the old answers age out of the LRU.

The snapshots of the tables a read needs are read together in one Trino query on the tables' `$refs` (main branch).
That lookup is reused for a short time (`REPOIO_LAKE_VERSION_TTL_MS`, default 1000 ms) and shared by the requests that
need it at the same moment, so an answer is at most that much older than the latest commit — well inside what the
stream's own batches add. `0` checks the snapshot on every read.

Not kept, ever:

- reads that depend on the clock (`current_date`, `now()`, …: the pairs' age card), since the answer changes without
  a commit;
- catalog or metadata reads (`information_schema`, `$` tables): a schema change makes no snapshot;
- anything other than a plain `SELECT`/`WITH` of the lake namespaces (raw, staged, matched, golden, quarantine).

If a snapshot lookup fails, the read goes to Trino as before. Answers are kept **before masking**: the resources still
mask per caller after the read (ADR-0022), so the cache never decides what a user sees. It lives in the service's
memory only (no new store, no disk) and is bounded by the rows of all kept answers together (`REPOIO_LAKE_CACHE_ROWS`,
default 50,000, the least recently used dropped first; an answer larger than the bound is not kept; `0` turns it off).
Callers get copies.

`Server-Timing` counts the reads answered from the cache: `cache;desc="n hits"`.

## Acceptance

- Unit tests: tables found in a query, clock and metadata reads never kept, a new snapshot or other parameters give
  another key, missing tables looked up together and reused within the TTL, a failed lookup reads without the cache,
  the cache keeps copies and stays within its row bound.
- Trial e2e step 19: the stats total equals `count(*)` of the golden table read directly in Trino, and the repeated
  read carries `cache;desc=` in Server-Timing. Every earlier e2e step (uploads, edits, replace, steward actions) runs
  with the cache on and checks the API answers after each change.
- The UI budget's slowest reads drop on the second open of a screen.

## Not in this change

A shared cache between service replicas (each replica keeps its own; a snapshot change invalidates all of them the
same way), and the catalog's REST API for the snapshot lookup instead of Trino (one fewer hop; needs the catalog's
credentials in the service).
