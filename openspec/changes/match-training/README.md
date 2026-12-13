# Change: match-training

Author: Mohamed · Status: **approved 2026-12-13** · Follows: `match-rules-in-model`, `rematch-with-model` · Milestone: M3

## Why

The owner's match rules (match-rules-in-model) score pairs with fixed starting weights written in the code (an
identifier shared by chance 1 time in 5,000, and so on). Splink is meant to learn them from the data: how often two
different records agree by chance (u) and how often the same customer is recorded alike (m). M3 also asks for match
quality measured on labelled pairs, not only a running pipeline. The domain configuration's training table was a
placeholder that never ran (2026-12-13).

## What changes

### 1. Training a model version (draft)
- **Train on the data** in Models & rules → Match tab, on a draft whose attributes have match roles. The stream runs it,
  like a re-match preview; nothing live changes.
- Records: up to `REPOIO_TRAIN_RECORDS` (300,000) staged records, sampled by a hash of the first phone (the name when
  there is none) so records sharing a phone are drawn together and true matches stay in the sample.
- Splink, on the model's roles (comparisons of the model, not of segments with their own roles):
  - the chance two records match, from the identifiers and phones (deterministic rules, assumed recall 0.8); the
    configured prior is kept if it cannot be estimated;
  - **u** from random pairs (up to 5 million);
  - **m** by expectation maximisation, blocked once on the phones and once on the whole normalised name, so each
    comparison is estimated in one of the two sessions; values over the block guard are left out.
- The learned weights are saved on the draft (`data_model.match_weights`): per comparison and level, m and u, and the
  prior. They are published with the draft and used by the stream, the re-match preview and the request check's later
  match. A comparison without learned weights keeps the starting ones. Changing the draft's roles or attributes clears
  them: the owner trains again.

### 2. Quality on the stewards' decisions
- Every pair a steward confirmed or rejected is scored with the trained weights: **precision** (of the pairs the model
  would merge or send to review, how many stewards confirmed) and **recall** (of the confirmed pairs, how many the
  model finds), at the auto-merge and at the review threshold. With no decisions yet: "not measured yet".
- Shown with the weights before publishing; not a gate yet (the system approval of model versions, M7, can make it one).

### 3. The screen
- Match tab, after the cost and before the re-match: **Training** — the button, progress, when it ran and on how many
  records; a table of each comparison's levels with its weight (log₂ m/u, how much it raises or lowers the score);
  precision and recall.

### 4. The domain configuration leaves the screen (decided 2026-12-13)
- The collapsed "Domain configuration: comparisons, blocking and training" part of the Match tab is removed: the match
  roles replace it, and its training table never ran.
- The stream keeps the domain configuration as the fallback for a published model without roles, until every
  repository's model has roles; then it is removed from the code by a later change.
- `docs/feature-coverage.md` row 30 records the removal.

## Acceptance
- Unit: weights saved by a training run are applied by the comparisons (a level with learned m and u scores with them);
  precision and recall computed on labelled pairs; editing roles clears the weights.
- e2e: training the trial's rules draft finishes, saves weights for each comparison, and reports precision and recall
  on the trial's steward decisions (or "not measured yet").
- On the VM: training on the customers' staged records, its time and weights reported.
- Screens in RTL and LTR.
