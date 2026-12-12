# Change: platform-health

Author: Mohamed · Status: **approved 2026-12-12** · Replaces the proposed `ui-performance-tracking`

## Why

The product owner does not want to follow performance on a metrics page or come back to it again and again
(2026-12-12). Two things instead:

1. **Performance kept by guards, not by watching.** The slow paths are fixed at their root by the performance plan,
   and a change that makes a screen slower fails in CI before it ships.
2. **One health check for the admin**: the general state of everything on one page, green / amber / red, and a
   notification when something turns red, so nobody has to look for it. On 2026-12-10 the VM's disk filled and the
   stream restarted 132 times before anyone knew; that must show up on its own.

## What changes

### 1. Admin → System health

One page, one row per part of the platform, each with its state, one line saying why, and since when:

| Part | Green | Amber | Red |
|---|---|---|---|
| Server disk (the volume the data lives on) | > 25 % free | 15–25 % free, or full within 3 days at the last 6 hours' rate | < 15 % free, or full within 24 hours at that rate |
| Server memory and load | normal | high for 10 min | at the limit |
| Console and API | answering | slow (API p95 > 300 ms over 15 min, S12) | not answering |
| Control plane (Postgres) | up | slow | down |
| Query engine (Trino) and lake catalog | up | slow | down |
| Object storage | up | — | down |
| Event bus (Kafka) | up, consumers keeping up | backlog growing | down |
| Stream (per domain) | running, batches flowing | restarted in the last hour, or a batch late | restarting in a loop, or no batch for 30 min with work waiting |
| Repositories (each) | golden up to date with staged | behind by > 15 min | behind by > 1 h, or the last pull / upload failed |
| Scheduler (Airflow) | up, DAG runs succeeding | a run failed | down |
| Search (OpenSearch), when deployed | up | — | down |
| Backups (with the resilience step) | last backup < 26 h ago | — | older, or the last one failed |

- The page is read-only, for the admin role; each red or amber row links to where to act (the repository, Data jobs,
  the quarantine), never to raw logs.
- **When a row turns red, every admin gets a notification** in the console's notification tray (e-mail through the
  corporate SMTP relay comes later, decided 2026-12-12); one notification per change of state, not one per minute.
- The thresholds in the table are the defaults; an admin can change them on the page later (each change audited).
- The home page's existing "pipeline health" summary reads the same states.

### 2. How the states are known (no Docker socket, no host access from the service)

- `repoio-service` checks what it reaches: Postgres, Trino, the lake catalog, object storage, Kafka, Airflow,
  OpenSearch; and the free space of the data volume it mounts.
- The **stream reports itself**: on start and after each batch it writes a heartbeat to the control plane (domain,
  started at, last batch at, records, seconds, waiting work). A start without a clean stop is a restart; restarts and
  late batches come from these rows, not from Docker.
- States are computed every minute by the service into `platform_health` (one row per part, current state and since
  when) and its changes are kept 30 days.

### 3. Performance guarded in CI

- `scripts/ui-perf.mjs` (already enforced for S9/S10 on every screen) also measures one interaction per list screen
  (S11), and compares every screen with the last run on `main`: more than 20 % slower fails the build.
- No telemetry from users' browsers and no performance page (decided 2026-12-12).

## Out of scope

Dashboards of metrics over time and tracing: OpenTelemetry in M6. Fixing slow screens: the performance plan's steps.

## Acceptance

- Each part's three states are produced in tests by making the condition true (a stopped container, a full test
  volume, a stream that stops sending heartbeats, a repository behind) and the page shows them, RTL and LTR.
- A red state notifies the admins once, and once again when it clears.
- CI fails a change that makes a screen more than 20 % slower than on `main`.

## Decisions (Mohamed, 2026-12-12)

1. Red states notify every admin in the notification tray; e-mail later (2026-12-12).
2. The thresholds above are the defaults, editable by an admin. The disk also turns amber or red on its growth rate
   (full within 3 days / 24 hours at the last 6 hours' rate): on 2026-12-10 the disk filled within hours, faster than
   a fixed percentage would have warned.
