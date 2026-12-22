# A golden record's lineage and journey, from real data

Status: implemented (2026-12-18). Asked by the product owner on 2026-12-18: the lineage on a golden record shows, and
it shows the customer's journey.

## Why

The lineage section of the golden record page and the full-screen lineage page were built on the prototype's sample
lineage. Since the console reads the APIs (no sample data), the repository's lineage is `null`, so neither ever shows.

## What

Built in the console from what the platform already serves — no new store, no sample data:

- **Journey** (the record page, Lineage section, first part): the record's events in time order, oldest first:
  - each source record: received from its source system (`receivedAt`), with its data quality failures, and how and
    when it was linked to this golden record (`method`: new, match, fixed, steward, rematch; `linkedAt`);
  - the golden record created (`createdAt`);
  - field changes from the change log, one line per moment and origin (the platform, or a change request), naming the
    fields changed;
  - merges (`merged_into` / `merged_from`), split moves (`records_moved_to`) and status changes, each its own line;
  - change requests on the record (submitted, with their status).
- **Column lineage** (the record page, second part, and the full-screen page): per source record, the source system's
  fields (the flow's mapping, attribute → source field) → standardise → the staged record (its own values) → match
  and survivorship → the golden record (its values, masked as on the rest of the page). The source cards show field
  names only: raw values are not served by the record API.
- **Service:** each source row of `GET /api/v1/goldenRecords/{domain}/{masterId}` also carries `linkedAt`
  (`golden.<d>_xref.linked_at`, read in the same query). Contract description updated.

## Play the journey (2026-12-21, Mohamed: "the record's journey from the moment it came into the repo until now, with its changes, on the lineage")

- **Where:** the full-screen lineage page, a bar under the column picker: play / pause, previous and next step, a
  slider over the steps, the step's card (time, what happened, details, "step n of m") and "Back to today".
- **Steps,** oldest first, from the record's answer the page already holds (no extra read, no new store):
  each source record coming in (its source card, standardise and its staged card light, dots flow along the links;
  its data-quality findings named); its link to the golden record (staged → match → golden, with how: new, match,
  steward, re-match); the golden record created; each field change by moment and origin (the platform from a source,
  or a change request); each golden record merged into it (its deactivated card appears then); change requests.
- **On the lineage:** the cards not yet in the journey fade; the step's cards light; the golden record's columns show
  the values of that moment — today's values with the later changes undone — and a changed column shows its old
  value struck through and its new one beside it. Values are masked as the page masks today's (the record API masks
  the change log too, ADR-0022). Motion stops for readers who ask for reduced motion.
- `util/journeyPlay.js` (the steps, the values at a moment), `control/lineagePlay.js` (drawn on the control's own DOM,
  so a step never lays the cards out again), `controller/GoldenLineage.controller.js`.

## Not in this change

- Downstream consumers (data platforms, write-back targets) on the column lineage: the record API does not say who
  read or received a record; shown when a write-back or read audit exists for it (M9).
- Raw values on the source cards (would need a raw read per record; console-read-path).

## Performance

No new read: the journey and the column lineage are built from the record answer the page already fetches, and the
flows the console already holds. `linked_at` comes from the xref row already joined.

## Merged golden records in the lineage (2026-12-20, Mohamed)

A golden record merged into this one (its change log line `merged_from`) shows as its own card beside the staged
records: `golden.<domain>`, its master ID, the badge "Deactivated · merged into this record", dashed, with a column
`merged_into` leading into the match step. Pressing its card menu opens that golden record. No extra read: the record
API already returns the change log.

## The lineage's cards (2026-12-22, the owner's reference)

One outlined card per table, left to right: the source with its logo (`util/sourceLogo.js`, the marks Connections already
uses; what Repo.io keeps carries the Repo.io mark), a red count when data quality checks failed, the table, the record's
key, and its columns with their kind and value. The step between two cards (standardise, match) stands on
the lines, which go through it from column to column, or to the card's head when it is closed; the traced column's path stands out, and the
journey's dots flow along the same lines. What it reads and what it means are unchanged.
