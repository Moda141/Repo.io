# Change · Run a pull from the console

Author: Mohamed · Status: **approved 2026-12-01**. Asked for in the trial: "لو عايز أبدأ run للـ connection من الـ
console اعمل ايه". Target: M2, the Data jobs part of J10.

## Problem

**Run now** on a Data jobs page only shows a message. Starting a C4C pull still means going to Airflow and clicking
**Trigger**.

## Behaviour

1. **Run now** on a pull job opens a dialog with one optional field, **Number of records**. Empty means a full run.
   Run now starts the job's DAG in Airflow, and the run appears in Data jobs, where its link opens it in Airflow.
2. **Paused DAGs.** A paused DAG does not run, and pull DAGs are created paused. When the DAG is paused, the console
   says so and asks before turning it on, because turning it on also starts its schedule (every 15 minutes for the C4C
   pull).
3. **Who.** Stewards and admins can run a pull. The service checks this, and each run is written to the audit log
   (`config_event`, kind `job`): who started it, the DAG and the number of records.
4. **How.** `POST /api/v1/jobs/{dagId}/runs` with `{"maxRecords": n | null, "turnOn": bool}`. `repoio-service` calls the
   Airflow REST API (`/api/v2`), passing the cap as the run's `conf.max_records` (the DAG's `max_records` param).
   - Only Repo.io DAGs can be started: the DAG id is `<domain>__<repository>__<kind>__<name>` (ADR-0005), and the
     domain must be in the domain enum.
   - The Airflow address and API user come from the environment: `REPOIO_AIRFLOW_API_URL`, `REPOIO_AIRFLOW_USER` and
     `REPOIO_AIRFLOW_PASSWORD`. In production they come from Key Vault (rule 13). On local Docker, Airflow runs with
     every user as admin, so no user is set.
   - When Airflow is not configured or does not answer, the API returns 503 with the reason.
5. **Uploads.** An upload job has nothing to start; Run now on an upload job opens the upload dialog in Connections.

## Acceptance

- A requester gets 403. A DAG id that is not Repo.io's gets 400.
- On the trial stack, a paused DAG returns 409 `dag_paused`. With `turnOn`, the call returns the Airflow run id, and
  the run is in Airflow with `max_records` in its conf.
- The run is in the audit log. Both directions of the console work: the dialog in Arabic and English.
