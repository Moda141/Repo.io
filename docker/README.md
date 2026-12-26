# docker

> Status: **in-progress** · Milestone: enabler, no milestone · Owner domain: platform-ops

| File | What it is |
|---|---|
| `compose/dev.yml` | the whole platform on one machine, for development and CI (`make dev`) |
| `compose/production.yml` | the server's version, **generated**: `python3 scripts/make-production.py`; CI fails when it is out of date |
| `Dockerfile`, `*.Dockerfile` | the five images: service, console, ingest, stream, airflow |
| `backup/` | the nightly copies of the database and of the lake; the restore is `scripts/oci/repoio-restore.sh` |

The other folders came with the first scaffold and are not used.
