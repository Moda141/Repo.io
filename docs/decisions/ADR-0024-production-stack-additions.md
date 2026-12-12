# ADR-0024 — Production stack additions: Debezium, Resilience4j, OPA, Azure Key Vault, Istio ambient, Polaris

- Status: **accepted** (2026-11-26, Mohamed).
- Implements: ADR-0020, ADR-0021, ADR-0022 (the components they need).
- Amends:
  - CLAUDE.md §4 and ARCHITECTURE.md §1 (reference stack);
  - `docs/milestone-plan.md` M2, M5, M6 and M9 (pins and acceptance);
  - `.claude/skills/repoio-ingestion`, `repoio-iceberg-catalog`,
    `repoio-integrations`, `repoio-mcp-identity`, `repoio-platform-ops`.
- Does not change: the two planes, the Kafka topic names, Splink, Great
  Expectations, Flowable, Dropwizard, OpenUI5, or any API contract.

## Context

The architecture review (Nov 2026) was answered by ADR-0020 to ADR-0023.
Those decisions need a few components that are not yet in the stack. The
owner asked to start with the complete platform rather than add them
later, and to choose mature, widely used open-source components that
improve performance without changing what has been designed.

## Decision

| Need | Component | Why it was chosen | What it does not change |
|------|-----------|-------------------|-------------------------|
| Outbox to Kafka (ADR-0020 §2) | **Debezium** Postgres connector with the **Outbox Event Router**, on **Kafka Connect** | Reads the Postgres write-ahead log: commit order, no polling of the table, sub-second delivery | Services still only insert an outbox row in their transaction; topics and payloads unchanged |
| Retries and circuit breakers (ADR-0021 §3) | **Resilience4j** | Lightweight Java library, no extra service; works inside Dropwizard | Adapters in `repoio-clients` keep their interfaces |
| Policy engine (ADR-0022 §1) | **Open Policy Agent** (OPA), with the **Trino OPA access-control plugin** | One policy for the API and for SQL; partial evaluation turns a policy into one query filter; short decision cache | The policy module stays the single decision point in `repoio-service` |
| Secrets (ADR-0022 §8) | **Azure Key Vault** with Entra **workload identity** | No secrets in pods; native on AKS | Connections keep references only (CLAUDE.md rule 13) |
| Service-to-service mTLS (ADR-0022 §6) | **Istio, ambient mode** | No sidecars: one L4 proxy per node, automatic certificate rotation, low overhead | No code or image change in any service |
| Immutable audit anchor (ADR-0022 §7) | **Azure Blob Storage immutability** (WORM, time-based retention) | Managed, no extra service | The `audit` table stays in Iceberg |
| Iceberg REST catalog (ADR-0020) | **Apache Polaris**; **Lakekeeper** as the fallback | Standard Iceberg REST spec, vended credentials, Entra-compatible sign-in | Code uses only the REST spec, so the catalog can be swapped |
| Business definitions (ADR-0023, amended 2026-12-12) | **On model attributes and ontology concepts** (no separate glossary) | No external system | — |

Rules:

- Every component is pinned to an exact version in M2 (catalog,
  Debezium, Kafka Connect), M5 (OPA, Trino plugin) and M6 (Istio,
  Resilience4j is pinned with `repoio-clients`); upgrades follow
  CLAUDE.md rule 7.
- Polaris versus Lakekeeper is decided by the M2 engine matrix: Iceberg
  v3 support with the pinned Spark and Trino, Entra sign-in, vended
  credentials for Azure storage. Both are tested; the result is recorded.
- Debezium runs with one connector per Postgres database, the outbox
  table as its only captured table, and a replication slot monitored for
  lag (alert when it grows).

## Consequences

- Kafka Connect becomes a deployed component (Helm chart in
  `repoio-dist`, dev service in `docker/kafka`).
- OPA runs next to `repoio-service` and Trino; policy bundles are
  versioned in the repository and published like other configuration.
- Istio ambient is installed on the AKS cluster in M6; development
  compose stacks run without it.
- The platform KPIs in `docs/architecture/kpis.md` are measured on this
  stack.

## Alternatives considered

- **Polling relay inside `repoio-service`** instead of Debezium: fewer
  components, but polls the table and adds delay; kept as the fallback if
  Kafka Connect cannot be operated.
- **Policy library inside `repoio-service`**: no extra service, but the
  Trino rules would be a second copy of every policy.
- **HashiCorp Vault**: more features (dynamic database credentials), but
  another system to operate; Azure Key Vault is native to the target
  platform.
- **cert-manager without a mesh**: each service would handle certificates
  itself; **sidecar meshes** add a proxy per pod.
