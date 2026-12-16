# SOLID refactor: one responsibility per class, same behaviour, same speed

Status: implemented (phases 2 and 3 on 2026-12-16; phase 1 on 2026-12-16 evening).

## Why

CLAUDE.md rule 18: a class does one thing. The largest files mixed HTTP, SQL, mapping and masking, so a change in one
place broke another. The product owner asked for this with one condition: keep the performance reached so far.

## What does not change

- Every endpoint, parameter, answer and status code (ContractTest checks the served operations against the OpenAPI file).
- Every SQL statement and its parameters, the result cache and the side-by-side reads (`async`).
- The console's behaviour, routes and texts.

## Phases

1. **Stream**: `job.py` (1229 lines) split by stage into `ingest_stage`, `master_stage`, `requests_stage`, `upkeep`,
   `apply_rematch`, `preview`, `train_job`, with `settings`, `state` (shared domains, setup and the two locks),
   `tables` and `control`; `job.py` keeps the supervisor and the timers (149 lines). The functions moved as they were.
   Training and the re-match preview run in a new container, `repoio-runs` (`run.py runs`, the stream's image), with
   their own Spark driver, CPU and memory: before, they ran in the mastering job's Python process and Spark scheduler,
   and an upload waited behind a running preview (reported 2026-12-16). The apply of a preview stays in the mastering
   job, the one writer of golden tables (ADR-0020). `REPOIO_HEAVY_RUNS=worker` in both compose files; `stream` (the
   code's default) runs them in the job as before. A restart of either side fails only its own runs.
   Production budget on the 48 GB / 16 vCPU VM: `repoio-runs` 3 CPUs at the stream's low CPU weight, 12 GB ceiling
   (Spark driver 5 GB, DuckDB 3 GB), its own volume for spill.
2. **Service** (this change):
   - `golden/Lake`: the read interface the readers depend on; `GoldenStore` is its Trino implementation.
   - `ModelingResource` (668 lines) → `SourceTableResource` (attributes, source fields, source tables),
     `ModelResource` (models, publish, match profile), `FlowResource` (Data sync flows) and `ModelingSupport` (shared
     JSON, audit and input checks).
   - `GoldenRecordResource` (515 lines) → the resource (HTTP and reads), `GoldenListQuery` (the list's filters as SQL)
     and `GoldenMasking` (masking and the record as answered). The resource keeps its static masking methods as
     delegates for earlier callers and tests.
3. **Console** (this change), same behaviour:
   - `util/live.js` (1050 → 865 lines): stateless formatting moved to `util/liveFormat.js`, Data jobs adapters to
     `util/liveRuns.js`. The loaders (`LOAD`) and the write actions stay; they share the model state and move when
     they are next worked on (rule 18: split in the change that next works in a file, not in one rewrite).
   - `ModelsRules.controller.js` (1347 → 891 lines): `ModelsRulesMatch` (match rules editor) and
     `ModelsRulesOptimise` (ADR-0013 suggestions, Splink settings) mixins, next to `ModelsRulesRuns`.

## Verification

- Phase 1: the stream's unit tests, and `test_runs_worker.py`: the worker cannot reach a stage that writes golden
  tables nor take the golden lock, and the preview writes only `lake.rematch.*`. The trial e2e runs a preview, an
  apply and a training against the two containers. On the VM: an upload during a preview reaches raw and staged while
  the preview goes on.

- CI: `mvn verify` (ContractTest, the resource tests), the console build and the trial e2e.
- Performance against the baseline in CI (`scripts/e2e-trial.sh`, `tests/e2e/console`): first open slowest under
  1000 ms (baseline 0.70–1.0 s), opened again under 100 ms (baseline 0.05–0.08 s), 500k median list 0.18–0.26 s,
  stats under 0.01 s, record 0.28–0.50 s. A clear regression is not shipped.
