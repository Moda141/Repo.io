# ingestion

> Status: **in-progress** · Milestone: M2 · Owner domain: ingestion

| Folder | What it is |
|---|---|
| `fastapi/` | uploads and pushed records to Kafka, the C4C client, the search index worker ([README](fastapi/README.md)) |
| `airflow/` | the C4C pull (`dags/<domain>/<repository>/<kind>/`, ADR-0005) |
| `src/metadata/`, `pipelines/` | the first connector scaffold; it installs and compiles, nothing runs it today |

```bash
cd fastapi && pip install -e ".[dev]" && python -m pytest -q tests
```
