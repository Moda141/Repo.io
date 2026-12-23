# Change · The streams page shows the real streams

Status: **approved** by Mohamed in chat, 2026-12-23 ("close M4, nothing missing"). Target: M4, rows 44 and J10 step 1.

## Rules

1. The mastering job reports itself, every 20 seconds, to the control plane: per domain and query (ingest, master) when it
   started, its last batch (when, how many records, how fast), and how many records wait in Kafka. No Docker or Spark UI
   access from the service (platform-health §2).
2. A stream is **running** while it reports; without a report for 90 seconds it is **stopped**; it is **failed** when the job
   ended on an error it recorded, until it runs again. The error's class is kept, never its text: it can hold record values.
3. Waiting records are counted per 5 minutes and kept one day, for the chart of the last hour.
4. The page shows one row per domain, its four stages from the two queries, waiting records, last batch, speed, and the
   records held in Quarantine (all, and in the last hour). It reads again by itself.
5. Alerts and their thresholds stay in M6 (platform-health).

## Shape

`stream_status` and `stream_waiting` (V34). `GET /api/v1/streams`, stewards and admins. Waiting records are as of the last
time the query looked at Kafka: a long batch shows when it last did.

## Acceptance

- Stream test: a Spark progress report read into a row.
- End to end: after an upload the customer stream is running with its last batch; after the job is stopped it shows stopped.
