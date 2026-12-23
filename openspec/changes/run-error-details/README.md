# Change · A failed run explains itself on its own page

Status: **approved** — asked by Mohamed in chat, 2026-12-23 14:51: the error in detail on the ingestion's details page, "so the
user is not forced to go to Airflow". Target: M4, row 44 (J10 step 2).

## Rules

1. A failed run's page shows **why** first: the error in the words of what failed, never "open Airflow for the log".
2. Under it, the **technical details** of a pull: the error with where in the code it happened, and the task's log, read from
   Airflow by the service when the page opens. It can be copied. A run Airflow stopped before Repo.io recorded it has them too.
3. An upload shows the rows it **rejected**: line, field and reason, in the page's language.
4. A source system's refusal keeps the source's own words (C4C's error text), not only its number.
5. Stewards and admins only, as the runs are. Values that look like a password, a token or a secret are masked, and a log is
   cut to its last 1,000 lines. When Airflow does not answer, the page says so and keeps the reason it has.
6. "View details" of a failure or of rejected rows opens the same details in a dialog (Mohamed, 2026-12-23 15:03).
7. The link to Airflow stays for whoever wants it.

## Shape

`GET /api/v1/jobs/{dagId}/runs/{runId}/log?task=` — the failed task's last try unless one is named. The rejected rows come
from `GET /ingest/v1/batches/{id}/errors`, which existed and was shown nowhere.

## Acceptance

- Service test: Airflow's structured and plain logs read into lines, an error and its trace; secrets masked; the last lines kept.
- End to end: the trial's failed pull answers its error and its log from the real Airflow.
