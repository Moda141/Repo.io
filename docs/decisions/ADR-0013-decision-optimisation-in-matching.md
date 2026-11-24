# ADR-0013 — Decision optimisation in matching (operations research)

- Status: **accepted** (2026-11-22, Mohamed). The cost values, capacities
  and limits under "Open questions" are still to be set by the business
  owner.
- Amends:
  - ARCHITECTURE.md §1 (reference stack);
  - CLAUDE.md §4 (technology table);
  - `docs/milestone-plan.md` M3 and M4;
  - `.claude/skills/repoio-streaming-mdm/SKILL.md`;
  - ADR-0011 §2 (blocking rules are now chosen, not only checked).
- Does not change:
  - Splink owns matching and Great Expectations owns DQ;
  - a person decides: optimisation **suggests**, it never publishes a model
    version, merges a record or overrides a steward's decision on its own;
  - role→domain grants and segregation of duties are hard constraints, not
    preferences.

## Context

Splink answers "how likely are these two records the same person?". Four
decisions around it are still set by feel today:

1. **The thresholds of a segment.** The cut-offs for auto-merge and review
   (for example 0.95 and 0.80) decide how many wrong merges get through,
   how many real duplicates stay apart, and how many pairs land on a
   steward's desk.
2. **Who reviews which pair.** The queue is assigned by hand ("assign to
   me"), so work piles up on some stewards while SLAs run out on others.
3. **Which blocking rules run.** ADR-0011 checks that a rule set stays
   within the comparison budget, but nobody chooses the set that finds the
   most real duplicates within that budget.
4. **How a group of pairs becomes clusters.** Joining every pair above the
   threshold (transitive closure) chains records together: if A≈B and B≈C,
   then A and C end up merged even when A and C are clearly different
   people (for example two teachers sharing one school phone).

These are classic operations research problems: a cost trade-off, an
assignment, a budgeted coverage and a correlation clustering.

## Decision

The engine is **Google OR-Tools**, pinned (Apache 2.0). It provides the
CP-SAT solver and the linear and assignment solvers. Python is used in the
batch and streaming jobs, Java in `repoio-service`. No other solver is
introduced. Every solver run is bounded by a time limit and writes its
inputs, result and objective value to the audit trail (control plane), so
any suggestion can be explained afterwards.

### 1. Cost-based thresholds (per segment, in Models & rules)

- **Business inputs, per segment:**
  - the cost of one wrong merge (false merge);
  - the cost of one missed duplicate (false split);
  - the cost of one steward review;
  - the review capacity (pairs per day).
- **Data inputs:**
  - the labelled pairs (the same set as the M3 quality report);
  - the model's scores on those pairs;
  - the pair volume per score band, taken from the last full re-match.
- **Calibration first:** Splink probabilities are calibrated on the
  labelled pairs (isotonic regression) before costs are applied. The
  calibration curve is shown, and a badly calibrated model is flagged
  instead of optimised.
- **Choice:** the pair (review threshold, auto-merge threshold) that
  minimises the expected cost per day, subject to:
  - review volume within capacity;
  - false-merge rate no higher than a hard ceiling the owner sets.

  Pairs below the review threshold stay apart, pairs between the two
  thresholds go to review, and pairs above the auto-merge threshold merge.
  The search is exhaustive over a 0.005 grid (no solver needed).
- **Output:** the suggested thresholds, expected wrong merges, missed
  duplicates, reviews per day and cost, next to the current thresholds.
  "Apply to draft" changes the draft model version only. Publishing goes
  through the normal model approval, and the precision/recall gate still
  applies.

### 2. Steward assignment (Match detection → Auto-assign)

- **Variables:** `x[pair, steward] ∈ {0,1}`, solved with CP-SAT every 15
  minutes and on demand. The solver lives in `repoio-service` (Java), next
  to the queue.
- **Hard constraints:**
  - the steward holds a grant on the pair's domain (server-side);
  - segregation of duties: the requester never reviews their own request;
  - out of office: no assignment;
  - daily capacity;
  - pairs already assigned by hand or in progress are fixed.
- **Objective:**
  - minimise SLA breaches, weighted by how close each pair is to its due
    time;
  - then balance the load;
  - then keep continuity: pairs of the same cluster go to the same steward,
    and so do pairs on records a steward already handled.
- **Output:** a proposal (pair → steward, with the reason), each steward's
  load against capacity, and SLA breaches before and after. A steward lead
  applies it; stewards can still take or hand over pairs.
- Assignments notify through the tray ("Needs you", ADR-0012). The
  assignment is a work-routing action and changes no master data.

### 3. Blocking rule selection (Models & rules → Blocking → Suggest)

- **Candidate rules:** equality joins on the standardised keys (ADR-0011).
  Each candidate is measured in the batch training job on real data:
  - its comparison count (`count_comparisons_from_blocking_rules`);
  - which labelled true pairs it captures.
- **Choice:** budgeted maximum coverage, solved with CP-SAT: choose
  rules that maximise the number of captured true pairs (recall ceiling),
  subject to the sum of comparison counts staying within the comparison
  budget. The sum is an upper bound, because Splink deduplicates pairs
  across rules, so the result is safe. Ties go to fewer rules.
- **Output:** the chosen set, its recall ceiling, the comparison count
  against the budget, and the true pairs no rule can reach. Applying
  changes the draft model version; ADR-0011's publish check still runs.

### 4. Cluster resolution (match stage, `repoio-stream`)

- **When it runs:** after scoring, on each connected component of the pair
  graph that a micro-batch touches (never the whole graph).
- **Model:** correlation clustering, solved per component with CP-SAT.
  - Maximise the sum of match weights (log-odds) of pairs placed in the same
    cluster.
  - Transitivity is enforced.
  - A steward's confirmed `same_as` is a must-link, and a "distinct"
    decision is a cannot-link.
- **Size:**
  - Components of up to 40 records are solved exactly, with a time limit.
  - Larger components use a pivot heuristic plus local search and are
    flagged for review. A large component usually means a bad blocking
    key, so this also feeds the skew checks.
- **Output:** the cluster id per record in the match output. When the
  optimal clustering differs from simple transitive closure (a broken
  chain), the component is marked **conflict**. It never auto-merges; it
  shows in Match detection → Clusters with the suggested split. The
  steward accepts the split, which writes the normal match decisions
  (`same_as` / distinct) through the governed path, or decides pair by
  pair.

## Considered and rejected

- **Thresholds by feel, or tuned to maximise F1 only.** F1 treats a wrong
  merge and a missed duplicate as equally bad. For master data they rarely
  are: a wrong merge corrupts two customers.
- **Transitive closure only.** It is simple, but chaining is the most
  common cause of bad merges in shared-phone and shared-school data.
- **A commercial solver (Gurobi, CPLEX).** Licence cost, and the problem
  sizes here are well within CP-SAT.
- **Running the optimisers in the browser.** The UI never owns rules
  (CLAUDE.md §6.6). The console calls the API and shows the result.

## Consequences

- **New pinned dependency:** OR-Tools (Python in `repoio-stream` and the
  training DAG; Java in `repoio-service`).
- **M3:**
  - calibration;
  - the cost-based threshold suggestion;
  - the blocking selection in the training job;
  - cluster resolution with conflict flags;
  - a test where a shared-phone chain (A≈B, B≈C, A≠C) is split, not merged.
- **M4:**
  - the Models & rules screens (Suggest thresholds, Suggest blocking);
  - Match detection (Auto-assign, Clusters tab).
- **API (repoio-spec, M3/M4):**
  - `POST /models/{id}/segments/{seg}/threshold-suggestion`;
  - `POST /models/{id}/blocking-suggestion`;
  - `POST /stewardship/assignment-proposals` and `…/apply`;
  - `GET /stewardship/clusters?state=conflict`.

## Open questions (business owner)

1. The costs per segment: a wrong merge, a missed duplicate and a review
   (relative values are enough, for example 50 : 10 : 1), and the
   false-merge ceiling.
2. Stewards' daily review capacity, and the SLA per segment.
3. The exact-solve limit for clusters (40 records proposed) and the solver
   time limits.

Amended by ADR-0019: the §2 assignment service also routes approval tasks
of team steps and suggests delegates; a reassigned pair or stopped request
keeps its first assignee as the SLA owner.
