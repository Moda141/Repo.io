# Upload "Replace the previous batch from this source"

Status: approved by Mohamed in chat, 2026-12-07 ("شغّالة"). Small change; no ADR.

## Why

The CSV / Excel upload dialog has a checkbox *Replace the previous batch from this source*, with the hint
*"The previous batch stays in table history; it is superseded, not deleted."* The console never sent it, so it did
nothing. An upload only adds and changes records; a row removed from the file stayed a live golden record.

## What

When the box is ticked, the new file is the whole truth for that source:

1. **Ingest** publishes the records as before, then one control message on `raw.<entity>`:
   `{"type": "replace", "sourceSystem", "batchId", "presentIds": [...], "receivedAt"}`.
2. **Stream** (ingest query): the source keys of that source seen before (in raw) and not in `presentIds` are
   *absent from source*:
   - kept in a state table `lake.raw.<entity>_absent` (source_key, source_system, batch_id, marked_at);
   - their staged rows are removed, so they stop contributing to golden records;
   - a golden record left with no source becomes status **Absent** (kept, not deleted, version + 1, change log,
     `changes.<entity>` event). Raw keeps every record received: raw stays append-only.
3. A key that comes back in a later file or pull leaves the absent table, is staged again, and its golden record
   returns to **Active**. A record a steward deactivated stays Deactivated.
4. `reprocess()` (after a publish or deploy) skips absent keys.

Without the box nothing changes: uploads add and update, never remove.

## Acceptance (trial e2e)

- Upload the fixture again with *replace* and one account left out: that account's golden record is **Absent**, the
  others stay **Active**, raw still has the account's rows.
- Upload the full fixture again with *replace*: the golden record is **Active** again.
