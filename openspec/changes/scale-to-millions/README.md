# Change: scale-to-millions

Author: Mohamed · Status: **proposed 2026-12-13** · Milestones: M3 (matching), M6 (production)

## Why

Production must handle millions of records in every domain — customers, products, vendors, employees — and the console
must stay fast while heavy work runs (Mohamed, 2026-12-13). The trial VM shows where one machine stops: a re-match of
880,710 customers took 8,936 s, then 6,594 s once block keys were kept in memory; the console slows while it runs,
because mastering, the console's queries and the lake share one CPU, one disk and one object store.

## What changes

### 1. Interactive work and heavy work apart
- **Trial VM (done with this change):** the stream and Airflow have a lower CPU priority (`cpu_shares` 256 and 512,
  the console, service and Trino keep 1024): idle, the stream uses its 3 cores; contended, it gives way. A re-match
  preview reads the staged records once and keeps them in memory (up to 2 million), instead of reading the lake twice
  per batch beside the console's queries. The progress line shows pairs compared and time spent reading candidates.
- **Production (M6, every deployment setup):** two pools of machines. *Interactive*: service, console, Trino
  coordinator, with guaranteed CPU and memory and a higher priority class. *Batch*: Spark executors for mastering,
  initial loads, re-match previews and training, scaled out with the volume and allowed to queue, never to take the
  interactive pool's resources. AKS node pools, on-prem node labels, hybrid the same split.

### 2. Bulk matching distributed, live matching incremental
- Live mastering keeps small batches (20,000) scored in DuckDB inside the stream: its cost per batch is bounded by the
  block guard, whatever the domain's size.
- Bulk work — initial load of a source, re-match preview and apply, training — runs as a Spark job with Splink's Spark
  backend, partitioned by segment and block key, instead of one Python process walking batches. The pairs a bulk job
  scores are the same the live stream would (same rules, keys and guards; tested on a sample both ways).

### 3. Block keys kept as data
- A block-key table per domain in Iceberg (`matched.<d>_keys`: master ID, key, value), written by survivorship as
  golden records change, so finding candidates is a join on a small table — never a scan that rebuilds every record's
  keys. It replaces the in-memory index of the preview and the Spark key computation of the live stream.

### 4. Measured, per domain
- Synthetic data generators per domain (names, phones, codes with realistic duplicates; no customer data in CI or
  in the repository) at 1, 5 and 10 million records; a perf environment sized like production runs them.
- Results in `docs/architecture/kpis.md` beside the targets; a missed target comes with its measured cause.

## Targets (to confirm)
| Work | Target on production sizing |
|------|-----------------------------|
| Live mastering, a 20,000-record batch | ≤ 60 s at any domain size |
| Re-match preview, 1 million records | ≤ 15 min |
| Re-match preview, 10 million records | ≤ 2 h |
| Training | ≤ 15 min |
| Console page while heavy work runs | p95 ≤ 1 s |

## Sizes (Mohamed, 2026-12-14)

Repo.io serves organisations of every size — some with thousands of records per domain, some with millions. One code
base; the deployment setup and its sizing grow with the volume, never a different product:

| Size | Records per domain | Setup (deployment guide, M6) |
|------|--------------------|------------------------------|
| Small | up to ~100,000 | one VM (Docker Compose), as the trial; heavy work on a lower CPU priority |
| Medium | up to ~2 million | one Kubernetes cluster: interactive pool + a small batch pool |
| Large | 2 million to tens of millions | interactive pool + an autoscaled batch pool, bulk matching distributed on Spark |

- The same features and the same match results at every size; only where the heavy work runs and how wide changes.
- The deployment guide asks the volume per domain first and recommends the size; moving up a size is a configuration
  change, with the data kept.
- Benchmarks at 100,000, 1 million and 10 million records per domain, the targets checked at each.

## Questions for the product owner
1. The targets above, or others.
