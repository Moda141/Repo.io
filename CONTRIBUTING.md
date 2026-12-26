# How we work

The one description of how a change goes from an idea to the server. People and AI agents follow the same steps
(ADR-0036). `CLAUDE.md` holds the technical rules; this file holds the process. If they differ, tell the owner.

## Who does what

| Role | Who | Does |
|---|---|---|
| Product owner | Mohamed Kamal | decides what is built and in which order, accepts the result, says when to publish |
| Engineer | the author of the change: a person or an AI agent | spec, code, tests, documents, the pull request |
| Reviewer | another person when there is one; until then the author, after the code is finished, with the same checklist | the review of [REVIEW.md](REVIEW.md) |

## The path of a change

```
idea → ready → branch → code and tests → pull request → review + CI → owner accepts → main → deployed → checked
```

1. **Idea.** It goes to the deferred list of `docs/milestone-plan.md`, unless the owner says "now".
2. **Ready.** Work starts when the *definition of ready* below is met.
3. **Branch**, short-lived, from `main`: `feat/…`, `fix/…`, `docs/…`, `chore/…`. One purpose per branch; days, not weeks.
4. **Steps.** The work is cut into steps that can each be read and tested alone, written in the spec or the pull request.
5. **Code and tests** together, in small commits: `feat(repoio-service): …`, one module per commit, English.
6. **Pull request** into `main`, using the template. It is small enough to read in one sitting (about 400 changed lines;
   more only for generated or renamed files). A screen change carries screenshots in Arabic and English.
7. **Review and CI** run side by side. Every comment is answered; every *critical* and *important* finding is fixed.
8. **Accept.** The owner sees the result and says publish.
9. **Main.** The tested commit itself is pushed to `main` (fast-forward, no new merge commit), so what runs is exactly
   what was tested: `git push origin <tested sha>:main`. GitHub marks the pull request as merged. The branch is deleted.
10. **Deploy** is automatic, and starts only when the full CI passed on that commit ([RELEASE.md](RELEASE.md)).
11. **Checked.** The author confirms that every service is healthy and the change works, and adds it to `CHANGELOG.md`.

Nobody pushes to `main` in any other way.

## Definition of ready

- The problem and who has it are written in one or two sentences.
- A spec in `openspec/changes/<name>/README.md` says what changes and how it is accepted, and the owner approved it. A
  small fix needs only the fault report below.
- A new technology or a change of architecture has an accepted ADR in `docs/decisions/`.
- What it needs from outside is in `docs/external-needs.md`.

## Definition of done

- It does what the spec's acceptance says, shown by a test that fails without the change.
- The refused cases are tested too: the wrong role, bad input, an empty platform.
- The full CI is green: build, unit and integration tests, the end-to-end trial in Arabic and English, the restore drill,
  the speed budget.
- It was reviewed with the checklist, the pull request says by whom, and no critical or important finding is open.
- The documents say the same as the code: the spec's status, `docs/feature-coverage.md`, the module README, the plan.
- It is on the server and was checked there.

Not all of these? Then it is *in progress*, and that is what we call it.

## A fault

Report it before fixing it, in four lines: **what goes wrong**, **the cause and how it was shown**, **the proposed fix**,
**what the fix touches**. The owner approves; then it takes the same path as any change, with a test that shows the fault.
A fault inside the feature being built is fixed in the same branch and mentioned. A security hole is never described in a
commit, a pull request or an issue before it is fixed: this repository is public ([SECURITY.md](SECURITY.md)).

**Urgent** (users cannot work, data at risk): the same path on a `fix/…` branch, in front of everything else. No step is
skipped, the CI included; when waiting costs more than going back, go back to the previous version first
([RELEASE.md](RELEASE.md)).

## Checks before the pull request

| Changed | Run |
|---|---|
| Java | `make test` (needs Docker: a real Postgres) |
| Push ingest | `cd ingestion/fastapi && python -m pytest -q tests` |
| Stream | the tests in `repoio-stream/README.md` |
| Console | `cd repoio-ui/console && npm ci && npm run build` |
| The pipeline or the stack | `make dev`, then `./scripts/e2e-trial.sh` |
| A dependency | the `security` workflow |

## Never

Credentials, real hosts or personal data in the repository · a change to an applied migration · a dependency upgraded on
the side · a test switched off to get a green build · "done" without having run it.
