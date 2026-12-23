# Change · Thresholds suggested from what stewards decided

Status: **approved** — ADR-0013 §1 (accepted 2026-11-22); the cost taken as a start by Mohamed's go-ahead, 2026-12-23 18:14.
Target: M4, rows 28 and 30 (J5).

## Rules

1. **Suggest thresholds** in Models & rules, Consolidation. It says at which likelihood to merge alone, to ask a steward,
   or to keep apart, next to what the draft has now.
2. The owner gives two numbers, both shown and editable: how many missed duplicates one wrong merge is worth (**10** to
   start) and how many reviews one missed duplicate is worth (**5** to start). One review costs 1.
3. The evidence is the pairs stewards decided, scored with the weights the draft's training saved. The suggestion is the
   pair of thresholds with the least total cost on them, tried one by one in steps of 0.01. Trying them all on the counts gives
   the same answer as calibrating first, because calibration keeps the order of the likelihoods.
4. No suggestion, and the reason said, when: the draft is not trained; fewer than **50** decided pairs, or fewer than 10
   confirmed or 10 rejected; or the likelihood is far from what stewards found (average gap over 0.25: train again).
5. Nothing is suggested beyond the evidence: only between the lowest and the highest likelihood of a decided pair. Where
   costs are equal, the thresholds nearest the current ones.
6. "Use in the draft" fills the two thresholds of the draft. The owner previews the re-match and publishes as always;
   nothing merges from a suggestion.

## What ADR-0013 §1 asks and this leaves out

- Volumes per day, review capacity and the wrong-merge ceiling: a re-match preview of the draft already counts the reviews and
  merges the thresholds would bring, on all records.
- Per segment: a model has one pair of thresholds.
- §3 (choosing blocking rules) has nothing left to choose: the blocks follow from the match roles (`match-rules-in-model`).
  The prototype's screen for it is removed.

## Shape

- Training's result gains `scored`: `[likelihood step, confirmed, rejected]` counts; no record values.
- `GET /api/v1/models/{id}/threshold-suggestion?wrongMerge=10&missed=5`, stewards and admins.

## Acceptance

- Service test: the least-cost pair, a dearer wrong merge raises the auto-merge threshold, ties stay near the current ones,
  each reason for no suggestion.
- Stream test: the counts of a training add up to the decided pairs.
- End to end: the trial's trained draft answers with its few decisions: not enough, and how many.
