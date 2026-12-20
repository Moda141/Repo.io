# A merged golden record says so

Status: implemented (2026-12-17). Asked by the product owner on 2026-12-17: when two golden records merge, the one
that moved carries a mark, and its history shows it was merged with another customer.

## What

- **Data plane:** `golden.<d>` gains a system column `merged_into` (Iceberg schema evolution, added by the stream at
  start: `ALTER TABLE … ADD COLUMNS`). It holds the golden record this one was merged into; set when the record is
  deactivated by a merge, kept while it stays Deactivated.
- **Who merges:** a steward confirming a pair of two golden records (`requests_stage`), and a re-match apply whose
  retired golden record's records all went to one golden record (`apply_rematch`). A retired record whose records were
  spread over several golden records is a split, not a merge: its history keeps `records_moved_to` as before.
- **History (change log):** the merged record gets `merged_into` (old → new master ID); the one it joined gets
  `merged_from` (→ the merged master ID). Written in the same survivorship write as the status change
  (`master_stage.survive_masters`, `presence.merge_marks`).
- **Service:** the golden record API serves `mergedInto` (null when not merged); schema in `goldenRecord.json`.
- **Console:** the Golden records list shows "Merged into GR-…" as the record's status (icon combine); the record page
  shows a banner "This customer was merged into …" with a link to open it; the history lists "Merged into" / "Merged
  from" lines with their own reason.

## Notes

- Records merged before this change have no mark (their merge was not recorded on the record); their history keeps
  the status change to Deactivated.
- The column is read by the service as soon as the stream has added it; the stream adds it at start, so a deploy
  restarts both and the list reads it a moment later.

## Backfill (2026-12-20)

The owner found merged customers without the mark: they were merged before the mark existed (2026-12-17). At stream
start, `merge_backfill.py` marks each unmarked Deactivated golden record whose source keys (still listed on its row)
all belong to one other golden record now, and writes the merged_into / merged_from lines in both histories, dated
when it was retired (rule version `backfill`). A split (keys on several golden records) keeps no mark. Idempotent.

The record page keeps a merged record's lineage section: its journey (created, changes, "Merged into …" opening the
other record) and, in place of the column lineage, where its source records are now (openspec/changes/customer-journey-lineage).
