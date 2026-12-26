# ADR-0036 — The engineering workflow, a gate before every deployment, and three standing checks

- Status: **accepted** (2026-12-26, Mohamed: "fix all of it, start now", and "work on a workflow exactly like software
  engineers")

## Context

Measured on 2026-12-26: strong on decisions and specs, weak on what protects a change after it is written. A push to
`main` was deployed even when its tests failed. No pull request had a review. No backup had ever been restored. Nothing
looked for vulnerable libraries. Several documents disagreed on what was finished.

## Decision

1. **One process**, `CONTRIBUTING.md`, for people and AI agents: short branches, a pull request per change, a definition
   of ready and of done, a changelog.
2. **A reviewer who did not write the change.** For an AI author that is a separate agent without the author's reasoning,
   using `repoio-code-review`. The product owner accepts the result; he is not asked to read code. *(Mohamed has not yet
   said yes to a separate reviewing agent on every change; until then the author reviews with the same checklist and the
   pull request says so.)*
3. **The deploy gate**: `deploy.yml` builds nothing before `scripts/require-green-ci.sh` finds a successful full CI run on
   the same commit. So `main` moves by fast-forward to the tested commit, and a merge commit made by GitHub is not used:
   it would be a commit nobody tested.
4. **The restore drill** in CI on every push: production's own backup scripts, everything deleted, `repoio-restore.sh`,
   the same records again.
5. **The library scan**, OSV-Scanner (Apache 2.0, by Google, pinned), weekly and when a dependency file changes. It fails
   on a vulnerability of CVSS 7.0 or more, with a fixed version, in a library that runs on the server; those of build and
   test tools are listed. An accepted one is written in `osv-scanner.toml` with
   its reason and an end date.
6. **Test coverage** (JaCoCo, pytest-cov) is printed, not enforced: a number to watch, not to chase.
7. **The speed budget** is unchanged, but a screen over it is measured up to three more times before it fails the build,
   because a shared runner stalls now and then.

## Consequences

- A deployment needs a green run of about an hour; the gate itself takes seconds when the branch was tested.
- GitHub can also refuse other pushes to `main` (branch protection). It is a setting of the owner's account, recommended.
- A single person still accepts everything: the second human is an open point, not solved by this decision.

## Alternatives

- *Merge queue or merge commits*: safe too, but every merge would wait for another full run.
- *Trivy*: scans images as well; one tool is enough to start, images can follow with M6.
