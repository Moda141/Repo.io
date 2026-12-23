# Change · Held records: correct, run again, and gone once fixed

Status: **approved** by Mohamed in chat, 2026-12-23 ("close M4, nothing missing"). Target: M4, row 29.

## Rules

1. **Correct and reprocess.** A steward gives a new value to one or more attributes of a held record, with a reason. The
   record then runs standardise, data quality and match again. It passes, or stays held for what still fails.
2. **A correction stands in for the source's value until the source changes it.** The value the source had is kept with the
   correction. While the source sends that same value, the correction is used, also after a publish or a deploy merges raw
   again. As soon as the source sends another value, the source is right again and the correction is no longer used.
   Raw is never changed.
3. **Reprocess** runs a held record, or everything a rule holds, again as it is: for a rule, a list or a test that was fixed.
4. **A record that passes leaves the queue.** Before this change a record fixed in its source was staged and mastered but
   stayed open in Quarantine for ever. It is closed as `fixed` now, by any run it passes in.
5. The best fix is still in the source system; the page says so. Sending a correction back to the source is M9.

## Shape

`held_correction` (V33): domain, source key, attribute, value, the source's value when it was corrected, reason, who, when.
`POST /api/v1/stewardship/{domain}/quarantine/{sourceKey}` takes `correct` (with `values`) and `reprocess` beside `release` and
`discard`; `POST …/quarantine/reprocess` takes a rule. The mastering job applies them, as every steward decision.

## Acceptance

- Stream tests: a correction is used while the source's value stays, and dropped when it changes.
- End to end: a held record corrected becomes a golden record with the corrected value; the same file uploaded again keeps
  it; a new value from the source replaces it; a record fixed in the source leaves the queue by itself.
