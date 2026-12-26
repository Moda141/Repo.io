# Developer guide

How to run and change Repo.io on your machine. How a change reaches `main`: [CONTRIBUTING.md](CONTRIBUTING.md).

## You need

Docker with Compose 2.23 or later and 8 GB of memory for it; for work outside containers also Java 17 with Maven 3.9,
Node 20 and Python 3.11. `pre-commit install` once after cloning.

## Run it

```bash
make dev        # builds and starts everything; the first time takes a while
```

Console on http://localhost:8585, first sign-in `admin` / `admin` (this machine only). `make logs`, `make stop`,
`make reset` (deletes the local data). It starts empty, on purpose: `./scripts/e2e-trial.sh` walks a small invented source
all the way to golden records.

## Where things are

| Change | In | Guide |
|---|---|---|
| A screen | `repoio-ui/console/` (OpenUI5) | its README |
| The API | the contract in `repoio-spec/`, then `repoio-service/` | their READMEs |
| Upload, C4C pull | `ingestion/fastapi/`, `ingestion/airflow/` | `ingestion/README.md` |
| Matching, survivorship | `repoio-stream/` | its README |
| A table of the control plane | a new file in `bootstrap/sql/migrations/flyway/` | `bootstrap/README.md` |
| The stack | `docker/compose/dev.yml`, then `python3 scripts/make-production.py` | `docker/README.md` |

`repoio-ui/src` is the earlier React console, kept to compare with; no new work goes there. Modules that say *planned* in
their README are empty.

## Work on one part

```bash
cd repoio-ui/console && npm ci && npm run build                        # console
mvn -B verify                                                          # Java, with a real Postgres in Docker
cd ingestion/fastapi && pip install -e ".[dev]" && python -m pytest -q tests
docker compose -f docker/compose/dev.yml up -d --build repoio-service  # put one changed service into the running stack
```
