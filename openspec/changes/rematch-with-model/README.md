# Change: rematch-with-model

Author: Mohamed · Status: **proposed 2026-12-13** · Follows: `match-rules-in-model` · Milestone: M3

## Why

The stream matches a source record once: when it is staged, against the golden records of that moment. A record
already linked keeps its golden record when a new model version is published (the reprocess re-stages it, the link is
kept). So new match rules reach only new and changed records; the 880,710 customers of the trial keep the clusters of
the old configuration. The product owner wants to try the rules on all of them (2026-12-13) — without deleting tables
by hand and without losing what stewards decided.

## What changes

### 1. Preview — nothing in the live tables changes
- **Re-match preview** on a model version (draft or published), from Models & rules → the model → Match tab.
- The stream masters every staged record of the domain, in its usual batches and with its guards, into **shadow
  tables** (`lake.rematch.<d>_xref`, `lake.rematch.<d>_pairs`), using that version's rules. It starts from the staged
  records as they are when the preview starts.
- **Steward decisions are constraints, not suggestions:** records a steward linked (xref `method = 'steward'`, change
  request links) stay together; a pair a steward rejected is never merged; both are carried into the shadow run.
- Result, on the page, per segment and in total:
  - golden records before → after;
  - records that would **join** another golden record, records that would **leave** theirs, golden records that would
    be **retired** (all their records moved);
  - pairs for review (between the review and the auto-merge thresholds);
  - a sample of each, opened side by side like a match pair, so the owner sees *why* (the comparison levels);
  - the time the run took and the guards that left keys out.
- A preview can be cancelled; one preview per domain at a time; the shadow tables are kept until applied, a new
  preview starts, or 7 days pass.

### 2. Apply — the owner decides
- **Apply** is offered only when the previewed version is the domain's published version and staged has not changed
  since the preview except by records the live stream already mastered with that version.
- Master IDs are kept: each new cluster keeps the master ID held by most of its records (ties: the oldest); a part
  split off without one gets a new ID; a golden record left with no records is set Inactive, its change log naming the
  golden record its records moved to.
- Written as one change per golden record through the existing survivorship (`survive_masters`), so the change log,
  `changes.<entity>`, search projection and feeds see ordinary updates; open review pairs of the old configuration are
  closed as `superseded` and the preview's pairs become the open ones.
- Recorded in the audit trail: who applied, the version, the counts; until system approval workflows ship (M7,
  `system-approval-workflows`) Apply needs the model-owner role; after, it is a 1-level approval.

### 3. Who and where
- Model owners of the repository (the role that publishes its model) run previews and apply; stewards see the result.
- Write-back is not triggered by a re-match (CLAUDE.md §6 rule 13): golden records written back to C4C/ERP change only
  through workflows.

## Out of scope
- Automatic re-match on every publish (always an explicit preview, then apply).
- Re-estimating the match weights from data and steward decisions (a later change).

## Acceptance
- Preview on the trial data: live golden, xref and pairs tables unchanged (snapshot ids compared before and after).
- A steward-confirmed link stays together and a steward-rejected pair stays apart in the shadow run, even when the
  rules would decide otherwise.
- Apply keeps the master ID of the majority, gives split parts new IDs, sets emptied golden records Inactive with the
  survivor in the change log; the counts after apply equal the preview's.
- e2e: publish rules, preview, apply on the trial fixture; then the 1M customers on the VM: run time and counts
  reported.
- Screens in RTL and LTR.

## Decisions to confirm
1. Apply by the model owner now, a 1-level approval once system approval workflows exist (proposed).
2. Shadow results kept 7 days (proposed).
