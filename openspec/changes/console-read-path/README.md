# Change: console-read-path

Author: Mohamed · Status: **approved 2026-12-14** · Milestones: M2 (golden record read path, CLAUDE.md §9), M4

## Why

On the trial VM (880,710 customers) the console slows past about 100,000 records, with nothing heavy running. Trino's
query history (2026-12-14) shows why: every page asks questions that read a whole table.

| Read | Time | Page |
|------|------|------|
| list: newest 50 by change time, the total, the filter cards, records per source | 1.3 – 3.6 s each | Golden records |
| the source filter (unnests every record's sources) | 2.6 s | Golden records |
| one record by master ID | 0.46 – 0.75 s each, three one after the other | A golden record |
| staged records by source key | 0.54 s | A golden record's sources |

The point lookup is the open M2 item: sub-100 ms golden record reads.

## What changes

### 1. A record opens from one small part of each table
- Tables laid out for their lookups: golden, xref and change log sorted by master ID; staged by source key. Small data
  files (32 MB) and row groups (4 MB), Parquet bloom filters on the lookup columns, so Trino reads one row group
  instead of a whole file. Set once by the stream's table maintenance (a full sorted rewrite the first time, sorted
  compaction after), holding its locks.
- The record page's three reads (record, sources, changes) run side by side.
- Target: a record page's reads under 300 ms on the trial VM.

### 2. Trino keeps what it read
- Trino's file system cache on the VM's disk for the lake catalog: data files read once are read from local disk next
  time, not from object storage. Configuration only.

### 3. The lists and statistics without reading every record
- The stream keeps a small summary per domain (totals by status, source and quality band), updated with each batch it
  masters; the golden records page without filters and the statistics read it.
- The newest records come from the most recent changes, not a sort of every record.
- Filtered views still ask Trino, helped by 1 and 2.
- Target: the golden records page without filters under 500 ms.

### 4. Measured, so it does not come back
- A CI check builds a golden table of 500,000 synthetic records and times the record page, the list and the
  statistics; over target fails the build.

## Acceptance
- Trino's history on the VM after the change: the record page's reads under 300 ms, the default list under 500 ms.
- Same answers as before (the e2e and contract tests unchanged).

## As built — steps 3 and 4 (2026-12-15, brought forward by the product owner)

On the trial VM, opening the console left Golden records and the domain page empty for several seconds: Trino's
history showed the first reads at 3.3 – 6.4 s each (the list, its total and cards, the statistics), each reading the
whole golden table. One list request runs four reads side by side (rows, total, cards, sources), which is why one
search appears four times in the history; it is not sent twice.

- **The summary.** `golden.<d>_summary` (kind, k, n, v, at, built_at), rebuilt by the stream's own `summary` query
  (every 20 s, `REPOIO_SUMMARY_TRIGGER`) whenever golden, raw, quarantine or the matched pairs has a new snapshot:
  totals by status, quality band and source, average quality and last change, raw / quarantined / pairs / open pairs,
  and the 500 newest records with their change times. Counts only, never attribute values (the stream does not know
  which attributes are sensitive, so attribute cards are not summarised). Maintained (snapshots expired), not laid out.
- **The service.** The statistics come from the summary (`summaryAt` says when it was built), else from the tables.
  The list without any filter takes its total, tab total and quality and source cards from the summary, and its page
  from `changed_at >= <the 500th newest change>`: every record on a page within the newest 500 changed at or after that
  time, since a later change only moves a record up, so the rows are live and exact. Attribute cards and the open
  count still read the table; a page past the 500th, a search or any filter reads the table as before.
- **Freshness.** Totals and cards lag a change by at most a summary round (about 20 s plus the rebuild); the rows do not.
- **The console.** Golden records and the domain page show a loading indicator until their first data is in.
- **Measured (step 4).** `scripts/e2e-trial.sh` step 24 checks the summary gives the same answers as the tables;
  step 25 writes 500,000 synthetic golden records and fails over 500 ms for the unfiltered list or the statistics, or
  300 ms for a record, timed on the first read after the records arrive (a repeat would be a cache hit).
- **Measured on CI (2026-12-15).** With the 500,000 records written by Spark in the stream container, as the stream
  writes golden records (Trino could not follow the table's file and row-group sizes): unfiltered list 328 ms,
  statistics 8 ms, a record 336 ms, first reads. The product owner set the CI target for a record at 400 ms on the
  shared two-core runner (it caught the 911 ms of an unsorted file); the 300 ms target is measured on the VM.
- **Source tables (2026-12-16).** Domain management waited on `source-tables` for every domain, which counted distinct
  source keys and ordered the raw table by time to profile its latest records: two reads of all of raw on every open.
  The summary now carries per source system its records, rows and last received (`rawSource`); the catalog reads those
  and no profile. A table's own page asks `?system=…&profile=true`, which reads the counts and the profile live.
- **CI guard (2026-12-16).** The same first read of a record measured 336, 507 and 771 ms on three runs of the shared
  runner, so the product owner set CI to fail only on a clear slowdown: over 1000 ms on the median of five reads that
  each miss the service's cache. The 300 ms (record) and 500 ms (list, statistics) targets are measured on the VM.
- **Whole-tool review (2026-12-16), approved by the product owner ("performance, then performance").**
  - Every page shows a loading indicator while it waits for a shared model's first read (the console's model loader,
    37 pages that had none); pages that fetch on their own keep `loading()`.
  - The review pairs and the quarantine are laid out for their lists: sorted by status (then probability / received
    time), bloom filter on the row ID, so the open-rows lists and counts skip the decided rows' row groups. Their cards
    take the console's thresholds and the SLA as parameters, so they are not precomputed in the summary.
  - Still a full read, by design until OpenSearch serves it (ADR-0014, M5): searching golden records by text.
  - CLAUDE.md rules 17 (no page reads a whole table to open) and 18 (SOLID when a class is touched).
- **Pages stay still (2026-12-16).** Golden records moved twice while it loaded (301 → 225 → 188 px) and kept empty
  space under the table: strips bound to a value not known yet showed (UI5 shows a control whose `visible` is
  undefined), then went, and the grid kept the row count of its lower position. Now every `visible` binding is true or
  false only (`!!`, 123 plain and every expression binding in the views); a page being opened stays hidden under the
  loading indicator until its first data is in and drawn; the grid recounts its rows when its top moves. A full page of
  empty rows while loading was tried and dropped: it cost 300 ms on Golden records' first open; the hidden first open
  already hides the empty table. A hidden page shows once its layout stops changing (two checks 60 ms apart, at most
  0.8 s). `tests/e2e/console` fails when a list's table moves after it shows or a strip shows
  empty.
  **2026-12-23:** the trial caught Golden records moving 8 px in Arabic. The page asks for its first records twice
  (a background read and the opening), and the second call did not wait for the first, so the page showed about half a
  second before its data: it now returns the read already on its way. Match detection showed before its first page of
  pairs in the same way: its opening now waits for it. When a height changed, a font was still arriving or the content had not followed its title yet, the layout
  has to hold for five checks (240 ms) before the page shows, still at most 0.8 s.

2026-12-24: a list drawn while hidden (its record opened first, from a link or the search) started under its own title. The
title's room is measured in the frame the page shows (`util/titleRoom`); the browser test opens a record first.
