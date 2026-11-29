# Contributing to Repo.io

1. Read `CLAUDE.md` (the operating manual), `ARCHITECTURE.md` and `docs/milestone-plan.md`.
2. Every milestone starts with a spec under `openspec/changes/`; implementation follows the approved spec.
3. Work on a branch, one module boundary per commit, conventional messages
   (`feat(repoio-service): …`, `fix(repoio-stream): …`, `docs: …`).
4. Run the checks before you open a pull request:
   - `mvn -B verify` (Java, integration tests on a real Postgres through Testcontainers)
   - `pytest` in `ingestion/fastapi` and `repoio-stream` (see their READMEs)
   - `make dev` and `./scripts/e2e-trial.sh` for changes to the pipeline or the stack
5. Update the module README, `docs/feature-coverage.md` and the milestone table when status changes.
6. Never commit credentials, hosts or personal data; use environment variables and test fixtures.
