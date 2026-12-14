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
