# Platform KPIs

- Set: 2026-11-26 (Mohamed). Applies to every environment that serves
  users (staging measures them too, before go-live).
- Targets marked **(ADR-0011)** or **(CLAUDE.md §9)** were already agreed
  in those documents; the others are set here.
- Baselines: the current process (spreadsheets, C4C and S/4HANA directly)
  is measured once before go-live, so every KPI can be shown as
  before → after.
- Every KPI is computed by the platform itself from telemetry
  (OpenTelemetry), the control plane, the Iceberg tables or the audit
  trail, and shown in Analytics → Platform KPIs (planned). None is self-reported.

## 1. Speed

| # | KPI | Target | How it is measured |
|---|-----|--------|--------------------|
| S1 | Golden record lookup by `master_id` | ≤ 100 ms p95 **(CLAUDE.md §9)** | API traces, `GET /v1/<entities>/{id}` |
| S2 | Duplicate check in a request form | ≤ 1 s p95 **(ADR-0011)** | API traces |
| S3 | New source record → candidate pair visible to stewards | ≤ 2 min p95 **(ADR-0011)** | `raw` ingest time → pair creation time |
| S4 | Match micro-batch (up to 5 000 records) | ≤ 30 s p95 **(ADR-0011)** | Streaming job metrics |
| S5 | Source change → golden record updated (auto-applied changes) | ≤ 5 min p95 | `raw` ingest time → `changes.<entity>` event time |
| S6 | Approved change → **Applied** | ≤ 2 min p95 | Approval time → Applied time (ADR-0020 §6) |
| S7 | Full re-match, 1 M records | ≤ 1 h **(ADR-0011)** | Batch job duration |
| S8 | Global search | ≤ 500 ms p95 | API traces |
| S9 | A console screen opened again (main thread blocked) | ≤ 100 ms | UI budget in CI (`scripts/ui-perf.mjs`) |
| S10 | A console screen opened the first time in a session, until its data shows | ≤ 1 s p95 | UI budget, Server-Timing |
| S11 | An interaction on a screen (filter, page, select) | ≤ 100 ms main thread, ≤ 500 ms with its data | UI budget |
| S12 | An API read behind a screen | ≤ 300 ms p95 | `Server-Timing` on every service response |

## 2. Data quality and matching

| # | KPI | Target | How it is measured |
|---|-----|--------|--------------------|
| Q1 | Match precision on the labelled pair set | ≥ 95 % | M3 match quality report, re-run on every model version |
| Q2 | Match recall on the labelled pair set | ≥ 90 % | Same report |
| Q3 | Duplicate rate in golden records | < 1 % | Sampled review + duplicates found later (merges of golden records) |
| Q4 | Critical data quality rules passed | ≥ 98 % of records | Great Expectations results per domain |
| Q5 | Mandatory fields complete in golden records | ≥ 98 % | Completeness rule per domain |
| Q6 | Golden records with full lineage (source, rule version, decision) | 100 % | `change_log` provenance check |

## 3. Process

| # | KPI | Target | How it is measured |
|---|-----|--------|--------------------|
| P1 | Request lead time: submitted → applied in the target system | ≤ 1 working day median, ≤ 2 days p90 | Change request timestamps |
| P2 | Tasks completed within SLA | ≥ 95 % | Task SLA records (owner keeps the SLA, ADR-0019) |
| P3 | Requests right the first time (not sent back) | ≥ 85 % | Workflow transitions |
| P4 | Requests stopped by the duplicate check that were real duplicates | ≥ 80 % | Steward outcome of stopped requests |
| P5 | Master data changes made through Repo.io, per domain, 3 months after go-live | ≥ 90 % | Changes in sources with no Repo.io command / all changes |

## 4. Write-back reliability

| # | KPI | Target | How it is measured |
|---|-----|--------|--------------------|
| W1 | Write-backs completed with no manual action | ≥ 99 % | `write_back_command` outcomes |
| W2 | Duplicate writes to SAP | 0 | Idempotency key audit + reconciliation job |
| W3 | Silent overwrites (lost updates) in Repo.io or SAP | 0 | Conflict checks (ADR-0020 §5, ADR-0021 §4) and reconciliation |
| W4 | Golden record and SAP in agreement, for written-back fields | ≥ 99.5 % | Daily reconciliation sample |
| W5 | Oldest pending write-back command | ≤ 15 min (outside Waiting for system) | Dispatcher metrics |

## 5. Security and trust

| # | KPI | Target | How it is measured |
|---|-----|--------|--------------------|
| T1 | Data returned outside a user's grant | 0 | Permission test suite on every release + audit sampling |
| T2 | Restricted fields shown unmasked without a recorded reason | 0 | Audit of unmask events |
| T3 | Audit chain verified intact | 100 % of days | Daily verification job (ADR-0022 §7) |
| T4 | Secrets or certificates expired while in use | 0 | Key Vault expiry tracking |
| T5 | AI agent tool calls traced to a named user | 100 % | MCP audit |

## 6. Operations

| # | KPI | Target | How it is measured |
|---|-----|--------|--------------------|
| O1 | Console and API availability | ≥ 99.5 % per month | Synthetic checks |
| O2 | Recovery point objective (RPO) | ≤ 15 min | Restore test, every quarter |
| O3 | Recovery time objective (RTO) | ≤ 4 h | Restore test, every quarter |
| O4 | Outbox and streaming lag | ≤ 60 s p95 | Debezium slot lag, Kafka consumer lag |

## Reporting

- Analytics → Platform KPIs (a planned console screen) shows every KPI with its target, the current
  value, the trend and the baseline; a KPI out of target for two periods
  raises an announcement to the platform owner.
- Each milestone report lists the KPIs it can already measure; the M3,
  M6, M7 and M9 acceptance lists include the KPIs of their area.
- A target is changed only by the platform owner, with the reason
  recorded here.
