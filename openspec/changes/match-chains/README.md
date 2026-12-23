# Change · A chain of possible duplicates is split, not merged

Status: **approved** — ADR-0013 §4 (accepted 2026-11-22), asked for again by Mohamed, 2026-12-23 19:45. Target: M4, row 28 (J5).

## Why

Records are joined through each other: A matches B, B matches C, so A, B and C become one golden record, also when A and C
are clearly two people (a phone two teachers share). The check a pair gets (must agree, a steward's rejection) is never
made between A and C.

## Rules

1. After matching, every group about to be joined with **three or more** records is checked: the pairs that did not match
   are compared too. A golden record counts as one of them.
2. What counts against a pair: different values of a must-agree attribute, or a steward's earlier rejection (never
   together); otherwise what the comparisons say. Two records that simply have nothing to compare count for nothing.
3. With nothing against, the group is joined as before.
4. Otherwise the best split is solved: the records kept together are those with the most evidence for being one (correlation
   clustering, Google OR-Tools CP-SAT; proved best up to 40 records, a heuristic up to 500). If keeping all together is
   still best, they are joined.
5. If not, **nothing in the group is merged alone**. Its pairs go to the stewards with the suggested split. To keep the work
   small: the pairs that hold each suggested record together, and the strongest pair between each two of them. Over 500
   records there is no suggestion; the pairs that hold the group together are sent.
6. A steward sees the group in Match detection, **Chains**: the records, what speaks for and against, the split. **Accept**
   records the ordinary decision of each pair (same / different). Each pair can also be decided on its own.
7. A re-match preview and its apply follow the same rules, so what is previewed is what is applied.
8. For models with match roles; a model from before them is joined as before.

## Shape

- Stream: `chains.py` (the split, no Spark), OR-Tools 9.15.6755 pinned; one worker and a fixed seed, bounded in
  deterministic time, so a batch run again gives the same answer. New table `matched.<d>_chains (chain_id, pair_ids, detail, created_at)`; `detail`
  holds IDs, weights and the split, no attribute values: it is the trace ADR-0013 asks for.
- `GET /api/v1/stewardship/{domain}/chains` — the chains with a pair still open, newest first, at most 50.
- No new way to write: decisions go through the pairs' own endpoint.

## Acceptance

- Stream tests: a shared-phone chain is split, a consistent group is joined, an empty value splits nothing, a must-agree
  difference and a rejection always split, the solver and the heuristic agree on small groups, same input same answer.
- Service contract test. End to end: three records chained by a shared phone stay three golden records, the chain is
  listed with its split, accepting it leaves two.
