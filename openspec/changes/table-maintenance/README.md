# Iceberg table maintenance in the mastering stream

Status: approved by Mohamed in chat, 2026-12-08 ("تمام"). Stream internals only; no API change, no ADR.

## Why

The stream commits to its tables every micro-batch (10 s) in merge-on-read mode, and nothing ever compacted them. On
the trial VM after a few days (Trino, 2026-12-08):

| table | data + delete files | snapshots | `count` query |
|---|---|---|---|
| quarantine.customer | 10,420 | 2,648 | 5.3 s |
| staged.customer | 2,579 | 1,306 | |
| raw.customer | 701 | 847 | 1.2 s |
| golden.customer | 16 | 15 | 1.1 s |

(about 1 s of each time is the `trino` CLI starting.) Every read plans over all those manifests and applies the
delete files: the repository stats behind Domain management run four such queries one after another, the quarantine
page four on the slowest table, so screens waited seconds for their data.

## What

The stream maintains the tables it writes (it is their only writer, ADR-0020), holding its raw and golden locks so no
micro-batch commits meanwhile:

1. Every `REPOIO_MAINTENANCE_MINUTES` (default 60; the first run `REPOIO_MAINTENANCE_FIRST_MINUTES` after start,
   default 5), for each domain the stream runs: raw, raw absent, staged, quarantine, matched pairs, golden, xref and
   change log.
2. A table with more than `REPOIO_MAINTENANCE_MIN_FILES` files (default 20) is compacted: `rewrite_data_files` with
   `min-input-files=2` and `delete-file-threshold=1`, so small files are merged and delete files applied.
3. Snapshots older than `REPOIO_SNAPSHOT_RETAIN_HOURS` (default 24) are expired, keeping at least the last 5; the
   files only they referenced are removed. Time travel further back is not used (the change log is the history).
4. `rewrite_manifests` after a compaction.
5. One log line per table: files and snapshots before and after. A table that fails is logged and skipped; the next
   run tries again.

Out: `remove_orphan_files` (scans the whole bucket; the nightly lakehouse backup copies the bucket as is).

## Acceptance

- Unit: which tables run, the procedure calls and the retention timestamp.
- Trial e2e: after the first maintenance run the log shows staged and quarantine with fewer files than before, and
  the pipeline still masters (the steps after it pass).
- On the trial VM: quarantine.customer back to tens of files; the quarantine count query well under a second.
