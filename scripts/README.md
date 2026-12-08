# scripts
Part of the Repo.io repository layout. Content is added here as the project evolves.

| Script | What it does |
|--------|--------------|
| `ui-perf.mjs` | Opens every console screen three times against a running stack and fails when the better of two reopens blocks the page over the budget (`BUDGET_REOPEN_MS`, default 150) or a first open passes `BUDGET_FIRST_MS` (5000). Writes `ui-perf.json` with each screen's slowest read and its `Server-Timing`. Spec: `openspec/changes/performance-baseline`. |
| `synthetic-customers.py N` | Writes N made-up customer accounts in the C4C upload format (ids `SYN-…`, e-mails at `example.invalid`), with near duplicates and records the rules hold, for load tests. Never customer data. |
