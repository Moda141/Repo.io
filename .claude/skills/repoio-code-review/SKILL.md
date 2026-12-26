---
name: repoio-code-review
description: Use when reviewing Repo.io code — a change before it is pushed, a commit, a branch against main, a module, or the whole codebase — for security, data correctness, architecture rules, performance and missing tests. Trigger on "code review", "review the code", "راجع الكود", "is this safe to publish", or before a change that touches sign-in, roles, masking, secrets, the stream or a migration goes to main. Reports findings; it does not fix them without approval.
---

# Repo.io Code Review

A review answers one question: **what in this code can hurt users, data or
the next change?** It reports; it does not fix. Mohamed approves every fix
first (a fault inside the feature being built in the same task is the one
exception: fix it and say so).

## 1. Fix the scope

| Asked for | Read |
|-----------|------|
| the change in hand | `git diff HEAD` plus untracked files |
| what is not published yet | `git diff origin/main...HEAD` |
| one commit | `git show <sha>` |
| a module or everything | the files themselves, in the order of §2 |

Fetch first (`git fetch -q origin main`). Read the whole file around a
change, its callers and its tests, not only the changed lines. Load the
domain skill of every module touched (CLAUDE.md §5) and the spec under
`openspec/changes/` the change implements.

## 2. What to look for, most dangerous first

**A. Security and access**
- Every Jersey method says who may call it. `AuthFilter` only proves the
  caller is signed in: a method with neither `@RolesAllowed` nor
  `@PermitAll` is open to **every signed-in user**. `@PermitAll` needs a
  reason.
- The role check is on the server. A hidden button is presentation.
- An object reached by its ID is checked for that caller, not only the list
  that led to it.
- Golden record values leave through `GoldenMasking`: lists, search,
  exports, history, data quality, feeds, error texts and logs too.
- Secrets go through `SecretStore`; the database, logs, API answers and
  audit rows hold references only.
- SQL uses bound parameters. A table or column name that must be put into
  the text comes from a closed list, never from the request.
- Text written by people is not rendered as HTML.
- Uploads: size, type and row limits. Outgoing calls: TLS verified, and no
  address the caller can point at an internal service.
- A security-relevant action (sign-in, roles, sensitive data, publishing)
  leaves an audit row.

**B. Data correctness**
- No record is dropped silently: a failed one is held, visible and can be
  run again.
- Running the same batch, upload or request twice gives one result.
- Survivorship is the only writer of `golden_<entity>`; `change_log` says
  where each value came from.
- No merge by transitive closure, and an optimiser only suggests
  (ADR-0013).
- Two people changing the same thing: the second is told, not overwritten.
- Migrations are forward-only. An applied file is never edited, and
  existing rows survive the new one.
- Arabic text, leading zeros, time zones and empty values survive every
  step.

**C. Architecture rules** (CLAUDE.md §4 and §6)
- Postgres is the control plane, Iceberg the data plane.
- No technology, dependency or version change without an ADR.
- Write-back only from a workflow's Write-back Task.
- The UI holds no business rule and no entity definition.
- The contract in `repoio-spec` changes with the API, without breaking it.

**D. Performance** (rule 17)
- Opening a page never reads a whole table; lists are paged on the server.
- No query inside a loop over rows. No row-by-row Python in the stream.
- Caches, state and queues have a limit.

**E. Design** (rule 18)
- One responsibility per class; SQL and mapping live outside resources.
- A file that is already large is split by the change that works in it.
  Measure, do not trust a list:
  `git ls-files '*.java' '*.py' '*.js' | grep -E '^(repoio-service/src/main|repoio-stream/python/repoio_stream|ingestion|repoio-ui/console/webapp)' | xargs wc -l | sort -rn | head -20`

**F. Console**
- Arabic RTL and English LTR both work; no text outside the i18n files.
- Loading, empty and error states exist. A button stays off until the page
  knows it may be pressed.
- Timers, listeners and popovers are cleaned up when the page goes away.

**G. Tests and documents**
- The new behaviour has a test that **fails without the change**, including
  the refused case (wrong role, bad input).
- No mock data in product code. `docs/feature-coverage.md`, the spec and
  the README match what the code does.

## 3. Prove it before reporting it

- Follow each suspicion to the line that causes it, and write the input or
  the steps that make it go wrong. Reproduce it when that is possible here.
- Look for what already prevents it: a filter, a constraint, a caller.
- Mark each finding **confirmed** (reproduced, or the path is complete in
  the code) or **likely** (say what is still unknown).
- Drop style remarks and guesses. Five real findings beat thirty remarks.
- Never test against the live server, real customer data or real source
  systems. Do not write a secret or a person's data into the report.
- The repository is public: a confirmed security hole that is still open
  is reported in the conversation only, never in a commit, issue or
  document.

## 4. Report

In plain Arabic, most dangerous first. Start with the verdict: publish,
publish after fixes, or do not publish. Then one entry per finding:

- **العطل** — what goes wrong, and for whom.
- **السبب والدليل** — file and line, how it was shown, confirmed or likely.
- **الحل المقترح** — the smallest change that fixes it.
- **الأثر** — what the fix touches, and what happens if it waits.

| Level | Meaning |
|-------|---------|
| حرج | data leak, data loss, or access without permission: stop publishing |
| مهم | wrong result or a broken function in real use: fix before publishing |
| متوسط | slow, fragile or untested: plan it |

End with **what was not reviewed** and why. "No findings" is a valid
result; say what was read to reach it. Then wait for the approval.

## 5. After approval

Fix one finding per commit, with its test. Then the normal path: push the
branch, wait for the full CI to be green, and publish only when Mohamed
says so (CONTRIBUTING.md). The deploy gate refuses a commit whose full CI
did not pass (ADR-0036).
