# Change · MDM processing (M3) — first trial

Author: Mohamed · Status: **approved 2026-11-29** (execute through M4 for a full trial) · Target: M3

## Summary

Spark Structured Streaming (Spark 4.0.1, PySpark, Iceberg 1.10) turns `raw.customer` into golden customers in
Iceberg, in four streaming queries with their own checkpoints, chained through Kafka topics:

| Query | Reads | Writes |
|-------|-------|--------|
| raw | `raw.customer` topic | Iceberg `raw.customer` (append) |
| standardise + DQ | `raw.customer` topic | Iceberg `staged.customer`; failing gate tests → `quarantine.customer`; topic `staged.customer` |
| match | `staged.customer` topic | Iceberg `matched.customer_pairs` (Splink scores, `pair_id`), topic `matched.customer` |
| survivorship | `matched.customer` topic | Iceberg `golden.customer` (MERGE), `golden.customer_change_log`, topic `changes.customer` |

- **Standardise:** trim, Arabic normalisation (hamza, taa marbuta, alef maqsura, diacritics, tatweel, Arabic-Indic
  digits) on names; phones to E.164 (+20); e-mail lower case; blocking keys computed here (normalised phone, name
  prefix + state).
- **DQ (Great Expectations 1.6.0):** a versioned customer gate suite (name present, account type present, at least one
  valid phone or e-mail, sales areas present). A failing record goes to quarantine with its failed expectations —
  never dropped, never blocking the batch.
- **Match (Splink 4.0.9, Spark backend):** incremental per micro-batch (new records against golden and against each
  other), blocked on equality keys only; comparisons on name (Jaro-Winkler on the normalised name), phone, e-mail,
  tax number, national ID, state. Model parameters are versioned configuration; thresholds: ≥ auto-merge → same
  cluster, between review and auto-merge → match review queue, below → distinct. Default thresholds are
  configuration to be agreed with the business owner (not invented as final); the trial uses the configured
  defaults and shows them.
- **Survivorship:** versioned rules per field (source priority C4C > upload, most recent non-empty, steward locks
  respected); one writer per golden table (ADR-0020); every field decision in the change log with source, time and
  rule version.
- **Approved change requests** (M1) of type Create/Change/Deactivate are applied by the survivorship job as a
  steward-sourced input with top priority; the request moves to `Deployed`.

## Golden reads (repoio-service)

`GET /api/v1/goldenRecords/customer` (list, filters, paging) and `/{masterId}` (record, sources, change log) read
Iceberg through Trino (JDBC), with masking by classification and repository access (ADR-0022, enforced from here).
The 501 answer of M1 is replaced.

## Verification

- CI end-to-end: upload a C4C export with known duplicates → golden rows appear in Trino; a known duplicate pair
  merges, a known distinct pair does not; a record failing the gate lands in quarantine.
- Match quality: precision/recall on a labelled pair file; the pair file comes from the business owner — until then
  the harness runs and reports on the CI fixture, labelled as such.
- Not in the first trial (remain open in the milestone plan): OR-Tools suggestions (ADR-0013), the OpenSearch
  projection (ADR-0014), benchmark against ADR-0011 targets at 1 M records.
