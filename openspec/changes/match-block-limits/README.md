# Change: match-block-limits

Status: approved by the product owner 2026-12-10 — the guards only. Which attributes match records, and how, is the
repository owner's choice in its model (next change, openspec/changes/match-rules-in-model); these guards keep the
stream running whatever the model chooses.

## Why

On the trial VM with 1,001,904 customers the stream kept restarting and the golden table stopped at 299,972 of
880,710 staged records. The name blocking key (first four letters of the name, the state empty in this data) made
blocks of `محمد|` 66,107, `احمد|` 39,831, `ايما|` 20,536 records. Splink paired every record of a batch with every
other one and with every golden record in its block: the Python worker was killed at 8 GB (kernel OOM, 12:39), then
DuckDB filled 23 GB of spill and failed (12:52). Each restart replayed the same batch, so nothing moved.

## What changes

1. **Shared values are not blocks**: a blocking value shared by more than `REPOIO_MATCH_MAX_BLOCK` records (default
   500: golden records with it plus the batch's) is not used to pair records. Those records are still compared on
   their other blocking keys. Golden records are read only for the values that are used. This depends on the data,
   not on an attribute's name, so it holds for every domain and every model.
2. **A ceiling per batch**: the batch's possible pairs are estimated before Splink runs; above
   `REPOIO_MATCH_MAX_PAIRS` (default 2,000,000) the batch is mastered in halves, one after the other (each half sees
   the golden records the previous one wrote), so a large batch is slower, never killed.
3. Each batch logs one line: records, estimated pairs, values left out, golden records read, seconds.

## Trade-off

Two records whose only shared key is a common value are not paired on it until the model gives a finer key.

## Acceptance

- Tests: values over the limit are left out of blocking and of the golden read; a pair is still found on its phone
  when its name key is a left-out value; under the limit the name key still blocks.
- On the VM after deploy: the stream's restart count stays put while the load runs, golden grows to the staged count,
  and the log shows one line per batch.
