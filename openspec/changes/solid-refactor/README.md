# SOLID refactor: one responsibility per class, same behaviour, same speed

Status: in progress (phases 2 and 3 now; phase 1 next).

## Why

CLAUDE.md rule 18: a class does one thing. The largest files mixed HTTP, SQL, mapping and masking, so a change in one
place broke another. The product owner asked for this with one condition: keep the performance reached so far.

## What does not change

- Every endpoint, parameter, answer and status code (ContractTest checks the served operations against the OpenAPI file).
- Every SQL statement and its parameters, the result cache and the side-by-side reads (`async`).
- The console's behaviour, routes and texts.

## Phases

1. **Stream** (next): split `repoio-stream/python/repoio_stream/job.py` by stage, and run training and the re-match
   preview/apply in their own process (`/opt/repoio/spark-args.sh`) so an upload is not held up while they run.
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

- CI: `mvn verify` (ContractTest, the resource tests), the console build and the trial e2e.
- Performance against the baseline in CI (`scripts/e2e-trial.sh`, `tests/e2e/console`): first open slowest under
  1000 ms (baseline 0.70–1.0 s), opened again under 100 ms (baseline 0.05–0.08 s), 500k median list 0.18–0.26 s,
  stats under 0.01 s, record 0.28–0.50 s. A clear regression is not shipped.
