# ADR-0019 — Operations research in workflows, and who owns an SLA

- Status: **accepted** (2026-11-24, Mohamed).
- Amends:
  - ADR-0002 (approval step: team routing, SLA owner);
  - ADR-0013 (the same solver now also serves approval queues; reassign
    keeps the SLA owner);
  - ARCHITECTURE.md §1 and §7.3;
  - `docs/user-journey.md` J4, J5 and J7;
  - `docs/milestone-plan.md` M5 and M7.
- Does not change:
  - optimisation suggests, people decide (ADR-0013): no solver approves,
    rejects, assigns or publishes on its own;
  - role→domain grants and segregation of duties are hard constraints;
  - Flowable executes workflows; the console never runs a solver.

## Context

ADR-0013 applied operations research to matching: thresholds, blocking,
clusters and assigning review pairs to stewards. Workflow approvals have
the same open questions and are still answered by hand:

1. An approval step addressed to a **team** ("any one") lands in a shared
   queue. Members pick tasks themselves, so work piles up on a few people
   while other tasks pass their SLA.
2. When an approver is **out of office without a delegate**, or their
   delegate is overloaded, their tasks wait.
3. Each approval step's **SLA** (8 hours, 1, 2, 3 or 5 days) is set by
   feel when the workflow is designed and never checked against what the
   step actually achieves.

There is also no rule for **who an SLA breach counts against** once a task
moves: delegated, assigned to someone else, or reassigned between
stewards. Without one, delegating becomes a way to make a late task
disappear from your own numbers.

## Decision

### 1. SLA ownership: accountability stays with the owner

Every task (an approval task, a review pair, a stopped request) carries
two people:

- **Owner**: accountable for the SLA.
- **Handled by**: the person doing the work now.

| Event | Handled by | SLA counts against | Clock |
|---|---|---|---|
| First assignment of a task (named approver, team member chosen by a lead or by the optimiser, steward assign-to-me or auto-assign) | that person | that person (they become the owner) | starts when the task was created at that step |
| Approval task **delegated** (out of office, or the owner delegates one task) | the delegate | **the owner** | continues, never restarts |
| Approval task **assigned** to someone else by the owner or the lead | the new person | **the owner** | continues |
| Steward review pair or stopped request **reassigned** | the new steward | **the original owner** | continues |
| Team task not yet assigned to anyone | nobody | the team's **lead** | runs from creation |

Rules that follow:

- Stewards do not delegate; their only hand-over is a reassign, and it
  keeps the owner.
- A delegate or new handler must pass the same checks as the owner would:
  domain grant, not the requester, not an earlier approver of the same
  request, not out of office. Delegation is not a way around a grant.
- Escalation goes to the **owner** and the step's escalation contact, not
  only to the handler.
- The handler sees "on behalf of {owner}". Runs, Match detection and SLA
  reports show **Owner** and **Handled by** as separate columns, and SLA
  breach counts are grouped by owner.
- Every change of handler is audited with who made it and why.

### 2. Team routing for approval steps (CP-SAT)

For an approval step addressed to a team with "any one":

- **Variables:** `x[task, member] ∈ {0,1}`, solved with CP-SAT in
  `repoio-service` (Java), by the same assignment service as the steward
  queue (ADR-0013 §2), every 15 minutes and on demand.
- **Hard constraints:**
  - the member holds a grant on the request's domain;
  - segregation of duties: not the requester, and not an approver of an
    earlier step of the same request;
  - not out of office;
  - daily approval capacity;
  - tasks already assigned or in progress are fixed.
- **Objective:**
  - minimise SLA breaches, weighted by how close each task is to its due
    time;
  - then balance load;
  - then continuity: tasks on the same record or from the same requester
    go to the same member.
- **Output:** a proposal (task → member, with the reason), each member's
  load against capacity, and the number of tasks due soon before and
  after. The team lead applies it. Members can still take a task.

### 3. Delegate suggestion

When a task's owner is out of office and has no delegate (or the delegate
is over capacity), the same proposal suggests a delegate who passes every
check above. The suggestion is marked as a delegation: the task is handled
by the delegate, and the owner keeps the SLA (§1). Applying it is a lead
action, audited.

### 4. SLA suggestion per approval step (statistics, not a solver)

In **Runs**, an approval step can suggest its SLA from the engine history
of the published version:

- input: the time each completed task at this step took (last 90 days),
  and the on-time target the business owner sets (default 90%);
- output: for each SLA option, the share of tasks that would have been on
  time and the expected breaches per month; the suggestion is the shortest
  option that meets the target;
- this is a quantile on history, not an optimisation, and is labelled so;
- "Apply to draft" changes the step in the draft version only. Publishing
  goes through the normal workflow approval (J7 step 8).

## Considered and rejected

- **The SLA moves to whoever holds the task.** Delegating or reassigning
  would reset accountability and hide late work.
- **Restarting the clock on hand-over.** Same effect for the requester,
  who waits regardless of who holds the task.
- **Round-robin for team queues.** Ignores due times, capacity and
  segregation of duties.
- **Solving the SLA value with an optimiser.** There is no cost trade-off
  to optimise yet; a quantile on history is simpler and explainable.

## Open questions (business owner)

- Approval capacity per member and per day.
- The on-time target per workflow, if different from 90%.
- The lead of each team (who owns unassigned team tasks).
