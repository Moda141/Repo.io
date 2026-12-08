# Stream: a restart or a deploy does not merge every raw record again

Status: approved by Mohamed in chat, 2026-12-08 ("تمام يلا بينا"). Stream internals only; no API change, no ADR.

## Why

On the trial VM (8 cores), `repoio-stream` held 320–350% CPU for a long time after each deploy, with Spark warnings
`Stage N contains a task of very large size (3973 KiB)` and a repeated `Calculating Metrics: 100%`. The cause is in
`repoio_stream/job.py`:

- The applied model and flows (`SETUP`) live in memory only. After any restart the stamp differs, so `reprocess()`
  runs over the whole of raw: about 1 million records read into Python, each JSON record parsed to apply the flow
  filters, the 140,000 that pass run through the Great Expectations gate (`Calculating Metrics`), turned back into
  Spark from pandas (the 4 MB tasks), merged into staged again and their keys sent to matching again, so Splink and
  survivorship ran again for records that had not changed.
- The container had no CPU limit, so this ran at the expense of Trino and the service (and the deploy's SSH).

## What

1. **Unchanged records are not staged again.** Staged and quarantine rows carry `stage_stamp`: a hash of what decides
   a staged row (the model configuration and the flow's mapping for its source; the filters only decide whether a
   record is taken). `reprocess()` leaves out, in Spark, every record whose latest raw version is already staged or
   held with the same idempotency key and the same stamp. A record that is new, changed at the source, or newly
   taken by a filter is staged; a model publish or a mapping change stages every record again, as before.
   Rows written before this change have no stamp: the first reprocess after the deploy stages them once.
2. **Flow filters run in Spark first.** `eq` and `in` conditions on plain field names become a condition on the raw
   JSON in the reprocess query, so only the records that can pass reach Python. The Python check (`passes`) still
   decides; the Spark condition only lets through more, never less (values Spark and Python may print differently,
   such as booleans, numbers, objects, always go on to Python).
3. **Great Expectations progress bars are off** (log noise only; GX still owns DQ, CLAUDE.md §4).
4. **CPU limit in production**: `repoio-stream` gets `cpus` equal to `REPOIO_SPARK_CORES` (default 3 of the VM's 8)
   so Trino, the service and the console keep their share during a reprocess.

Out: persisting the applied stamp in the control plane. With 1 a restart's reprocess reads raw once in Spark and
stages nothing; a table is added later if that scan shows up.

## Acceptance

- Unit: the Spark filter condition never rejects a record `passes()` takes (tests over eq/in with strings, numbers,
  booleans, missing fields, nested values).
- Trial e2e: after the stream restarts with the same model and flows, the log says `0 raw records merged again` and
  no staged row is rewritten (staged snapshot count unchanged).
- Trial e2e: changing a flow filter stages only the newly taken records.
- `docker compose config` for the production file shows the CPU limit.
