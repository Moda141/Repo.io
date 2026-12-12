# Change: ui-performance-tracking

Author: Mohamed · Status: **proposed 2026-12-12**, for review · Part of the performance plan (`performance-baseline`)

## Why

The console's speed is measured today only in CI: `scripts/ui-perf.mjs` opens every route of the manifest twice
against the trial stack and fails the build over the S9/S10 budgets. That says nothing about what users see on the
real data (1M customers on the VM), nothing about interactions (S11: filter, page, select), nothing about how a page
drifts from one release to the next, and nothing about the bundle or memory. The product owner wants the console's
performance followed like the server's (2026-12-12).

## Targets

The existing ones (docs/architecture/kpis.md §1): S9 reopen ≤ 100 ms, S10 first open ≤ 1 s p95, S11 interaction
≤ 100 ms main thread and ≤ 500 ms with its data. Added:

| # | What | Target |
|---|---|---|
| S13 | Layout shift on a screen while its data loads (CLS) | ≤ 0.1 |
| S14 | Console JavaScript and CSS loaded before the first screen (compressed) | ≤ 2.5 MB, no growth > 5 % per release without a note |
| S15 | Memory after opening 50 screens in one session | no growth > 20 % between the 10th and the 50th |

## What changes

### 1. In CI (lab): every screen, every interaction, every release

- `ui-perf.mjs` measures, besides first open and reopen, **one interaction per list screen** (a filter, the next
  page, a row selected: S11), **layout shift** (S13), the **bundle** loaded before the first screen (S14) and **memory**
  over a 50-screen walk (S15).
- Each run writes its numbers as a CI artifact (`ui-perf.json`) and compares them with the last run on `main`: a screen
  more than 20 % slower than its baseline fails the build, so a regression is caught in the change that made it, not
  weeks later.

### 2. On the real system (field): what users see

- The console measures, in each user's browser, each screen's first open, reopen and interactions, and the API time
  behind them (from Server-Timing), and sends them in the background (`navigator.sendBeacon`, batched, never blocking
  the screen) to `POST /api/v1/telemetry/ui`.
- **No personal data**: the screen's route (without record IDs), the timings, the browser family and the release —
  no user name, no record, no values. It can be turned off per deployment (`REPOIO_UI_TELEMETRY`).
- The service keeps them in the control plane (`ui_timing`, 30 days, then one row per screen per day) — awareness,
  not a second metrics pipeline; OpenTelemetry takes them over in M6.

### 3. A page to follow it: Admin → Performance

- Per screen: p50 / p95 of first open, reopen and interactions per day, against the targets (green / red), the
  slowest screens of the week, and the release each change came with.
- The same page shows the server side already measured (Server-Timing: Trino time, queries, cache hits), so a slow
  screen points at the UI or at its read.
- An alert (with the resilience step's alerts) when a screen's p95 stays over its target for a day.

## Out of scope

Fixing slow screens: skeletons, prefetch and optimistic actions are step 8 of the performance plan; this change makes
them measurable.

## Acceptance

- CI: the extended `ui-perf.mjs` reports S9–S15 per screen and fails on a > 20 % regression against `main`.
- Field: a screen opened in the console on the VM appears on Admin → Performance within a minute; the telemetry
  request carries no user, record or value (checked in a test); turning it off sends nothing.
- RTL and LTR both on the Performance page.

## Open questions

1. Field telemetry on by default on the trial VM (proposed: yes), and in production?
2. Keep 30 days of raw timings (proposed), or more?
