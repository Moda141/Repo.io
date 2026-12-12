# Performance baseline: targets, measurement and a budget in CI

Status: approved by Mohamed in chat, 2026-12-08 ("تمام نفذ يلا وشوف ال ui عشان ما يبقاش عشوائي"). No API contract
change (a response header only); no ADR.

## Why

Performance work so far answered one complaint at a time (a slow screen, the stream's CPU, Iceberg files). The aim is
the responsiveness of enterprise MDM tools; that needs written targets and numbers on every change, so each step is
measured before and after and a regression is caught by CI, not by a user.

## Targets (added to docs/architecture/kpis.md §1)

| # | What | Target |
|---|---|---|
| S9 | A console screen opened again (main thread blocked) | ≤ 100 ms |
| S10 | A console screen opened the first time in a session, until its data is shown | ≤ 1 s p95 |
| S11 | An interaction on a screen (filter, page, select) | ≤ 100 ms main thread, ≤ 500 ms with its data |
| S12 | An API read behind a screen | ≤ 300 ms p95 |

S1 (record lookup ≤ 100 ms), S2 (duplicate check ≤ 1 s) and S8 (search ≤ 500 ms) stay as they are.

## The plan this baseline serves (each step its own spec, measured against these targets)

1. Targets and measurement (this change).
2. Lakehouse health: table maintenance (done, `table-maintenance`), fewer commits, golden sorted by master ID.
3. Summaries the stream keeps in the control plane for counts and KPIs (Domain management, KPI tags).
4. Trino: resource groups (screens before background work), Iceberg metadata cache, connection reuse.
5. OpenSearch projection for lists, search and filters (ADR-0014).
6. Record lookup ≤ 100 ms: the Iceberg Index benchmark, or an ADR for a serving cache.
7. One API call per screen, short caches, heavy work as background jobs.
8. UI: skeletons, prefetch, optimistic actions.
9. Separate compute on AKS (M6).
10. Performance guarded in CI (every screen compared with `main`) and the platform's state on one Admin → System health
    page with notifications (`platform-health`).

## What this change adds

1. **Server-Timing** on every `repoio-service` response: `app` (the whole request), `trino` (time in Trino queries
   and their count), `airflow` (time in Airflow API calls). The browser's network panel and the UI budget read it; it
   carries durations and counts only, never a value or a query.
2. **UI budget in CI** (`scripts/ui-perf.mjs`, run at the end of the trial e2e against the real stack and the e2e's
   data, signed in as the local admin): every route without parameters is opened three times; for each, the time until its
   data is shown and idle, the main-thread blocking on the first open and the lower of two reopens (a background reload that lands during one reopen is not the screen's cost), and the slowest API read with its
   Server-Timing. A table goes to the job log and `ui-perf.json` is kept as an artifact. The job fails when a screen
   opened again blocks more than 150 ms (S9 plus CI noise) or a first open takes more than 5 s; the S10 and S12
   targets are reported, not enforced, until the steps above bring them within reach on the CI runner.
3. **A synthetic data generator** (`scripts/synthetic-customers.py`): N customer accounts in the C4C upload format,
   made up, labelled as synthetic, with a share of near duplicates and of records the default rules hold, for measuring
   at volume (1 M on the trial VM). It never runs in CI at that size and never uses customer data.

4. **Reads side by side** (step 3, first part, from the first baseline: the slow screens waited for 4 to 7 Trino
   queries one after the other, e.g. pairs 636 ms in 4 queries, the golden list 487 ms in 7). A screen's page, its total
   and its filter-card counts are independent reads, so the golden list, golden stats, the match pairs, quarantine and
   the source tables start them together on a bounded pool (`REPOIO_TRINO_PARALLEL`, default 32 threads for the whole
   service, so a burst of requests queues in the service instead of flooding Trino) and the request waits for the
   slowest. The results and their errors are the same as before. Server-Timing's `trino` is then the sum of the
   queries' durations, which can be longer than `app`.

5. **One read for a screen's counts** (step 3, second part). The totals and every filter card of a screen come from one
   read of its table (`golden.Counts`): each filter that some card leaves out becomes a true/false column of one scan,
   the filters all of them apply stay in the WHERE, and each card is a grouping set counting the rows that pass every
   filter but its own, at most its limit of keys, largest first, no key without rows. The golden list goes from 7
   queries to 3 (page, total, counts + the per-source card, which unnests the sources), quarantine from 4 to 2, match
   pairs from 4 + 2 to 2 + 2. The pairs' age card compares with today's date given as a parameter instead of
   `current_date`, so its read is cached for the day by the lake read cache (`openspec/changes/lake-read-cache`).

## Acceptance

- A service response shows `Server-Timing: app;dur=…, trino;dur=…;desc="n queries"` (unit test of the header).
- The trial e2e job prints the screen table and passes within the budget; `ui-perf.json` is uploaded.
- `python3 scripts/synthetic-customers.py 1000` writes a CSV the upload dialog takes.
- Step 3: the golden list, stats, pairs and quarantine reads in the CI table take about the slowest of their queries,
  not their sum (`app` well under `trino` in Server-Timing); the e2e still passes.
- Step 3, second part: unit tests of the one-read counts (SQL shape and parameter order, the answer split per card with
  its limit); the trial e2e's quarantine, pairs and golden list answers unchanged; the UI budget passes.
