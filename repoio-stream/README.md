# repoio-stream

> Status: **in-progress** — the customer mastering job runs end to end in CI (upload → raw → staged → Splink match →
> survivorship → golden in Iceberg, read back through Trino). Open: OR-Tools suggestions, OpenSearch projection,
> ADR-0011 benchmark at 1 M records, precision/recall on the business owner's labelled pairs.
> Milestone: M2 (raw) · M3 (mastering)
> Owner domain: streaming

## Purpose

PySpark Structured Streaming (Spark 4.0.1, Iceberg 1.10, Lakekeeper REST catalog) that masters customers:
`raw.customer` topic → Iceberg `raw.customer` → standardise + Great Expectations gate → `staged.customer` (or
`quarantine.customer`) → Splink scoring → `matched.customer_pairs` → survivorship → `golden.customer`,
`golden.customer_xref`, `golden.customer_change_log`, topic `changes.customer`. Approved change requests (M1) are
applied as steward source records and moved to `Deployed`. It is the only writer of the golden tables (ADR-0020).

## Entry points

| Entry point | What it is |
|-------------|------------|
| `python/run.py` | starts the mastering job; `run.py runs` starts the heavy-runs worker (container `repoio-runs`) |
| `python/repoio_stream/job.py` | the mastering job: starts each domain's queries, the timers, and applies re-match previews |
| `python/repoio_stream/ingest_stage.py` | stage 1: raw topic → raw, standardise + DQ → staged or quarantine; re-merge after a publish |
| `python/repoio_stream/master_stage.py` | stage 2: staged topic → match → survivorship → golden, xref, change log, pairs |
| `python/repoio_stream/requests_stage.py` | approved change requests and steward decisions (highest priority) |
| `python/repoio_stream/upkeep.py` | table maintenance and the domain summary |
| `python/repoio_stream/runs.py` | the heavy-runs worker: training (`train_job.py`) and re-match previews (`preview.py`); never writes golden tables |
| `python/repoio_stream/settings.py`, `state.py`, `tables.py`, `control.py` | settings, shared state and locks, table DDL, the control plane |
| `python/repoio_stream/standardise.py` | Arabic name normalisation, Egyptian phones → E.164, blocking keys |
| `python/repoio_stream/dq.py` | the gate suite on Great Expectations: required attributes and stewards' tests, nothing built in (rules-by-users) |
| `python/repoio_stream/match.py` | Splink settings, incremental scoring, clustering (golden records never auto-merged) |
| `python/repoio_stream/survivorship.py` | versioned survivorship rules and the change list |
| `config/customer.yaml` | versioned rules: DQ expectations, Splink thresholds and m/u values, source priority |

## Build / run / test

```bash
docker build -f docker/stream.Dockerfile .          # image (jars resolved at build time, never at runtime)
make dev                                            # the whole stack; this job runs in repoio-stream, training and previews in repoio-runs
cd repoio-stream && PYTHONPATH=python pytest -q python/tests   # unit tests (needs requirements.lock)
./scripts/e2e-trial.sh                              # end to end against the running stack
```

## Configuration

| Variable | Purpose | Default |
|----------|---------|---------|
| `REPOIO_KAFKA_BOOTSTRAP` | Kafka | `kafka:9092` |
| `REPOIO_CATALOG_URI`, `REPOIO_WAREHOUSE` | Iceberg REST catalog | Lakekeeper, `repoio` |
| `REPOIO_S3_*` | object storage endpoint and keys (Key Vault / ADLS on AKS) | local SeaweedFS |
| `REPOIO_DB_DSN` | control plane, for approved change requests | — |
| `REPOIO_ICEBERG_FORMAT_VERSION` | table format | `3` |
| `REPOIO_SPARK_CORES`, `REPOIO_SPARK_MEMORY`, `REPOIO_MAX_OFFSETS`, `REPOIO_TRIGGER` | sizing | 2, 1536m, 20000, 10 s |
| `REPOIO_STREAM_CPUS` (production compose) | CPU limit of the container | 3 |
| `REPOIO_STREAM_CPU_SHARES` (production compose) | CPU priority when contended: the stream gives way to the console, service and Trino (1024) | 256 |
| `REPOIO_REMATCH_BATCH`, `REPOIO_REMATCH_IN_MEMORY` | re-match preview: records per batch; up to this many staged records are read once and kept in memory, beyond they are read per batch | 20000, 2000000 |
| `REPOIO_TRAIN_RECORDS` | training sample (drawn by phone, so true matches stay together) | 300000 |
| `REPOIO_STREAM_MEMORY` (production compose) | memory ceiling of the container, no swap; reaching it restarts the stream alone, which goes on from its checkpoints (openspec/changes/stream-memory-limit) | 14g |
| `REPOIO_MATCH_MAX_BLOCK`, `REPOIO_MATCH_MAX_PAIRS` | a blocking value shared by more records is not used to pair them; a batch with more possible pairs is mastered in halves (openspec/changes/match-block-limits) | 500, 2000000 |
| `REPOIO_MATCH_MEMORY`, `REPOIO_MATCH_THREADS`, `REPOIO_MATCH_TEMP_DIR`, `REPOIO_MATCH_MAX_SPILL` | Splink's DuckDB per batch: memory before it spills, threads, spill directory (cleared at start), most it may spill | 3GB, `REPOIO_SPARK_CORES`, `/var/lib/repoio-stream/duckdb-tmp`, 10GB |
| `REPOIO_MAINTENANCE_MINUTES`, `REPOIO_MAINTENANCE_FIRST_MINUTES`, `REPOIO_MAINTENANCE_MIN_FILES`, `REPOIO_SNAPSHOT_RETAIN_HOURS` | Iceberg table maintenance (`openspec/changes/table-maintenance`): compaction past the file count, snapshot expiry | 60, 5, 20, 24 |

After a model publish, a flow deploy or a restart, raw is merged again except the records already staged or held from
the same raw version with the same `stage_stamp` (model configuration + flow mapping): a restart with the same model
and flows stages nothing, and flow filters run in Spark first (`openspec/changes/stream-restart`).

## Related specs

`openspec/changes/lakehouse-foundation`, `openspec/changes/mdm-processing-m3`, `openspec/changes/stream-restart`, `openspec/changes/table-maintenance`, ADR-0011, ADR-0020, ADR-0027.

## Data quality tests (openspec/changes/data-quality-tests-m3)

`dq_tests.py` holds what a steward's test means, once, for the three places it runs: the gate (`dq.py`, every micro-batch),
the measure (`dq_run.py`, the whole table, in `python run.py runs`) and the preview (`dq_preview.py`, `POST /evaluate` on
`REPOIO_DQ_PREVIEW_PORT`, default 8090, inside the platform's network only). The night's measure starts at `REPOIO_DQ_HOUR`
(UTC, default 1). Results go to `dq_run` and `dq_result` in the control plane: counts and a few source keys, no values.
