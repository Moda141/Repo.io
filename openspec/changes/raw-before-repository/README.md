# Change · Raw before a repository, and every Airflow run in Data jobs

Author: Mohamed · Status: **approved 2026-12-01**. From the trial on v0.5.6:

- "في tasks علي airflow مش موجوه في ال run حتي لو failed المفروض تبان": the C4C pull failed every 15 minutes in Airflow,
  and Data jobs showed none of those runs.
- "المفروض الحاجه تبقي في ال raw و تبقي باينه as a table و ال user يستخدم منها اللي عايزه من خلال ال sync … لانه كده
  كده لو مفيش repo مش هيبقي فيه جولدن record": a source lands in raw with or without a repository.

Target: M2 (ingestion, Data jobs in J10). It amends `model-driven-mastering` §1 and §4. Those sections said raw is the
source as it is; they did not require a repository first. The gate came from the implementation.

## Problem

1. **Repository gate.** Both the ingest API (409 `no_repository`) and the C4C pull refuse to work until the domain has
   a repository. The stream job only starts reading `raw.<domain>` for domains that have one. So a source cannot be
   checked in Tables before somebody designs a repository and a model.
2. **Invisible runs.** Data jobs lists the rows of `ingest_batch`, which the pull writes only after its checks pass.
   A run that fails earlier (no connection settings, no repository, a worker that never started the task) exists only
   in Airflow.

## Behaviour

### Raw lands without a repository

1. Upload (ingest API) and pull (Airflow) publish to `raw.<domain>` whether or not the domain has a repository. The
   domain must still be one of the six, and the source name must be valid.
2. The stream job starts a domain's raw query once the domain has a repository **or** any ingest run. The records go
   to `lake.raw.<domain>` as they are.
3. **Tables** (Domain management) lists each domain's source tables, including domains without a repository: records,
   rows, runs, fields, how full each field is, and a sample. Who can see raw samples does not change: stewards and
   admins only. A field is masked once a deployed flow maps it to a restricted attribute.
4. **What does not change.** No repository means no golden records. Staged and golden records exist only for a source
   with a deployed flow into a repository whose model is published (`model-driven-mastering` §4). Publishing the
   model or deploying the flow merges everything already in raw.

### Every Airflow run in Data jobs

5. **The pull records its run as it starts.** Its first step writes the run to `ingest_batch` with its Airflow link.
   Then it checks the connection settings. If any step fails, the run is marked `failed` with the reason in a new
   `error` column (Flyway V9), and the reason shows in the run's messages.
   - One exception: without `REPOIO_DB_DSN` the pull cannot write anything. Point 6 covers that case.
6. **The service reads Airflow.** Stewards and admins only, through the address and API user of `console-run-now`.
   - `GET /api/v1/jobs`: Repo.io's DAGs (ADR-0005 ids), with on/off state, schedule and next run.
   - `GET /api/v1/jobs/{dagId}/runs?limit=n`: the latest runs (default 25, at most 100), with their state, times, how
     they started, `conf`, and the state of each task.
   - When Airflow is not configured or does not answer, both return 503 with the reason. Data jobs then shows the
     runs it knows from `ingest_batch`, as before.
7. **Data jobs merges the two.**
   - A pull job is listed as soon as its DAG exists in Airflow, even before its first run.
   - Each Airflow run appears once. A run that has an `ingest_batch` row adds its counts and errors. A run without
     one is shown with its Airflow state and the message "failed in Airflow before Repo.io recorded it; open its log".
   - Airflow's state wins when the two disagree, for example a run Airflow killed while its batch still said running.

## Acceptance

- Ingest API: an upload into a domain without a repository returns 200, and its records reach `lake.raw.<domain>`.
- CI trial on the real stack:
  - On an empty start the C4C fixture is uploaded before any repository exists, and lands in raw. Tables (the
    source-tables API) counts it, while staged and golden stay empty.
  - After the repository, model, flow and publish steps, the golden records are built from what was already in raw.
- CI trial, Run now step: the run started from the console fails in CI, because no C4C tenant is configured there.
  - It is in `GET /api/v1/jobs/{dagId}/runs` with state `failed`.
  - Its `ingest_batch` row has status `failed` and an error that names the missing settings.
  - `GET /api/v1/jobs` lists the DAG.
- A requester gets 403 on both new endpoints.
- Data jobs (console, Arabic and English) shows the failed runs, with their reasons.
