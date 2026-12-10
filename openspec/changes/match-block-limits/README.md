# Change: match-block-limits

Status: approved by the product owner 2026-12-10 (both parts: a finer name key and a limit on shared values).

## Why

On the trial VM with 1,001,904 customers the stream kept restarting and the golden table stopped at 299,972 of
880,710 staged records. The name blocking key was the first four letters of the name plus the block field
(`state_id`, empty in this data), so the largest blocks were `محمد|` 66,107, `احمد|` 39,831, `ايما|` 20,536 records.
Splink paired every record of a batch with every other one and with every golden record in its block: the Python
worker was killed at 8 GB (kernel OOM, 12:39) and then DuckDB filled 23 GB of spill and failed (12:52). Each restart
replayed the same batch, so nothing moved.

## What changes

1. **Name key**: `name_block` = first four letters of the first word | first four letters of the last word | block
   field (`محمد احمد علي` → `محمد|علي|`). One word: the last part is empty. Model versions go to `*-splink-0.2`.
   On start the stream rewrites the stored keys of staged and golden rows still in the old form (one `|`), once,
   from `name_norm`; no reload needed.
2. **Shared values are not blocks**: a blocking value shared by more than `REPOIO_MATCH_MAX_BLOCK` records (default
   500: golden records with it plus the batch's) is not used to pair records. Those records are still compared on
   their other keys (phone, email, tax number, national ID, name key). Golden records are read only for the values
   that are used.
3. **A ceiling per batch**: the batch's possible pairs are estimated before Splink runs; above
   `REPOIO_MATCH_MAX_PAIRS` (default 2,000,000) the batch is mastered in halves, one after the other (each half sees
   the golden records the previous one wrote), so a large batch is slower, never killed.
4. Each batch logs one line: records, estimated pairs, values left out, seconds.

## Trade-off

Two records whose only shared key is a common value (`محمد|علي|` held by more than 500 records, or a phone number
shared by 500 records) are not paired on it. Common values tell little about identity, and the steward still sees
pairs found on the other keys.

## Acceptance

- Tests: the name key; values over the limit are left out of blocking and of the golden read; a pair is still found
  on its phone when its name key is a left-out value; the estimate splits a batch over the ceiling.
- On the VM after deploy: the stream's restart count stays put while the load runs, golden grows to the staged count,
  and the log shows one line per batch.
