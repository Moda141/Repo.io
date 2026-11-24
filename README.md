<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo/logo-tagline-on-dark.svg">
    <img src="docs/brand/logo/logo-tagline.svg" alt="repo.io — Trusted Layer" width="300">
  </picture>

  <h3>The trusted layer for master data</h3>

  <p>One governed golden record for every customer, product, vendor, author, employee and store,<br>
  served to applications, BI and AI agents.</p>

  <p>
    <a href="https://moda141.github.io/Repo.io/"><img alt="Docs" src="https://img.shields.io/badge/docs-repo.io-7C3AED"></a>
    <a href="#project-status"><img alt="Status" src="https://img.shields.io/badge/status-design%20·%20M0%20done-2E5BFF"></a>
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-061235"></a>
    <img alt="Languages" src="https://img.shields.io/badge/UI-Arabic%20%2B%20English-A855F7">
  </p>

  <p>
    <a href="https://moda141.github.io/Repo.io/"><b>Documentation</b></a> ·
    <a href="#quickstart">Quickstart</a> ·
    <a href="ARCHITECTURE.md">Architecture</a> ·
    <a href="docs/decisions/">Decision records</a> ·
    <a href="CONTRIBUTING.md">Contributing</a> ·
    <a href="SECURITY.md">Security</a>
  </p>
</div>

---

## What is Repo.io

Repo.io is a **lakehouse-native master data management (MDM) platform**. It
unifies master data from SAP C4C, SAP S/4HANA, SQL Server, HR systems and
spreadsheets into governed **golden records**, keeps them in an open
Apache Iceberg lakehouse, and serves them through APIs, an MCP server for
AI agents, and in-place access for Databricks, Snowflake and Trino.
Approved changes flow back to the source systems through governed
workflows.

<p align="center">
  <img src="docs/site/assets/img/golden-record.webp" alt="A golden customer record in the Repo.io console, with each value's source" width="860">
  <br><sub>A golden record in the console prototype: every value shows the system it came from and why it won.</sub>
</p>

## Why Repo.io

| The gap | How Repo.io closes it |
|---|---|
| **No golden record.** The same customer has a different ID in CRM, ERP and the online store. | One golden record per entity, with its sources, lineage and history. |
| **Hidden duplicates.** Arabic name variants and shared phones defeat exact matching. | Probabilistic, Arabic-aware matching with Splink, steward review and correlation clustering. |
| **No cross-system quality.** Each system checks itself; nobody checks them against each other. | Great Expectations tests on every source, alerts, and a quarantine for failing records. |
| **No owner, no trail.** Master data is edited directly in source systems. | Domain owners, request templates, approval workflows and a full audit trail. |
| **Codes that drift.** Every system keeps its own lists. | Reference data with one master code, a code per system, and an owner who approves. |
| **No governed way to serve.** Every app and agent pulls its own extract. | APIs, per-user MCP tools for AI agents, and in-place lakehouse access. |

## Architecture

```mermaid
flowchart TB
  S["Sources<br/>SAP C4C · S/4HANA · SQL Server · REST APIs · HR · Excel"] --> I["Ingest<br/>FastAPI push · Airflow pulls · change capture"]
  I --> K["Kafka<br/>raw → staged → matched → golden → changes"]
  K --> M["Mastering · Spark Structured Streaming<br/>standardise · quality · match (Splink) · survivorship · optimise (OR-Tools)"]
  M --> L[("Apache Iceberg<br/>golden records · change log · audit")]
  L --> V["Serve<br/>REST · GraphQL · MCP · console · Trino · Databricks · Snowflake"]
  C{{"Control plane · Postgres<br/>models · templates · reference data · workflows (Flowable) · roles · connections · audit"}} -.governs.- M
  C -.-> V
```

- **Two planes.** Iceberg is the data plane (raw, staged, matched and golden
  records, change log, audit). Postgres is the control plane (models, rules,
  templates, reference data, workflow state, roles). Golden records never sit
  in Postgres.
- **Open by design.** Open table format and open APIs: any Iceberg engine can
  read the golden records, with or without Repo.io.
- **Governed write-back.** Changes reach C4C or S/4HANA only through an
  approved workflow with a Write-back step.

Read the full design in [ARCHITECTURE.md](ARCHITECTURE.md) and the
[architecture pages](https://moda141.github.io/Repo.io/architecture/overview/) of the docs.

## Core capabilities

| Capability | What it gives you |
|---|---|
| **Domains and repositories** | Six Phase 1 domains (Customer, Vendor, Product, Author, Employee, Store); each holds one or more repositories with its own model and golden records. |
| **Matching and survivorship** | Splink models per repository, segments with their own thresholds, survivorship per attribute, and a precision/recall gate for every model version. |
| **Data quality** | Great Expectations tests, trends, alerts and a quarantine with four-eyes decisions. |
| **Requests and templates** | Domain-scoped templates built in a no-code studio, with a duplicate check before submit. |
| **Reference data** | Lists from a source system or Excel, hierarchies, a crosswalk of codes per system, and an owner per list. |
| **Workflows** | Approvals, validations, scripts, notifications and write-back, designed in Repo.io and run by Flowable. |
| **Operations research** | Google OR-Tools suggests match thresholds, blocking rules, cluster splits, review assignment and approval routing. People decide. |
| **AI ready** | An MCP server where every agent acts with its user's own permissions, an RDF ontology, and Arabic-aware search. |
| **Arabic and English** | Every screen works right to left and left to right with the same features. |

## Quickstart

The platform services are being built (see [project status](#project-status)).
What runs today is the **console prototype**: every screen, with sample data,
in Arabic and English.

```bash
git clone https://github.com/Moda141/Repo.io.git
cd Repo.io/repoio-ui/design-reference/openui5-prototype
npm install
npm start          # opens http://localhost:8080/index.html
```

Requires Node.js 20+. Full steps and troubleshooting are in the
[Quick start guide](https://moda141.github.io/Repo.io/quick-start/).

## Project status

| | Status |
|---|---|
| Reference architecture, 19 decision records, persona journeys | ✅ done |
| Clickable console prototype (all screens, Arabic and English) | ✅ done |
| M0 · scaffold: modules, folder tree, Maven parent, CI outline | ✅ done |
| M1 · entity model and REST service, templates and reference data | ⏭ next |
| M2–M9 · ingestion, mastering pipeline, console, MCP and identity, hardening, workflows, Python runtime, connections and write-back | planned |

The milestone table with deliverables is in [ARCHITECTURE.md §4](ARCHITECTURE.md#4-milestones),
and the acceptance criteria are in [docs/milestone-plan.md](docs/milestone-plan.md).

## Technology

Dropwizard 4 (Java 17) · FastAPI · Apache Kafka · Apache Spark Structured Streaming ·
Apache Iceberg v3 · Trino · Splink · Great Expectations · Google OR-Tools ·
Flowable · Apache Jena · OpenSearch · Apache Airflow 3.4 · Postgres 15 ·
OpenUI5 (Morning Horizon) · MCP · Kubernetes and Helm.

## Repository layout

| Path | Contents |
|---|---|
| [`repoio-spec/`](repoio-spec/) | Entity JSON Schemas (OpenAPI 3.1) |
| [`repoio-service/`](repoio-service/) | Dropwizard service: REST, GraphQL, auth, workflow, templates |
| [`repoio-stream/`](repoio-stream/) | Spark jobs: standardise, quality, match, survivorship |
| [`repoio-catalog/`](repoio-catalog/) | Iceberg REST catalog and table DDL |
| [`ingestion/`](ingestion/) | Source connectors and FastAPI push ingest |
| [`repoio-mcp/`](repoio-mcp/) | MCP server for AI agents |
| [`repoio-ui/`](repoio-ui/) | Console; approved prototype in [`design-reference/`](repoio-ui/design-reference/) |
| [`docs/`](docs/) | Decision records, milestone plan, user journeys, brand, and the [docs site](docs/site/) |
| [`openspec/`](openspec/) | Reviewed specs, one per milestone |

## Documentation and community

- **Docs:** https://moda141.github.io/Repo.io/ (source in [`docs/site/`](docs/site/))
- **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Decisions:** [docs/decisions/](docs/decisions/)
- **User journeys:** [docs/user-journey.md](docs/user-journey.md)
- **Issues:** [GitHub issues](https://github.com/Moda141/Repo.io/issues)

## Contributing

Work is spec first: every milestone starts with a reviewed spec under
`openspec/changes/`, and every change to the architecture is a decision record.
See [CONTRIBUTING.md](CONTRIBUTING.md) and the
[developer guide](https://moda141.github.io/Repo.io/contribute/developers/).
AI coding agents start from [CLAUDE.md](CLAUDE.md).

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
Repo.io includes software derived from [OpenMetadata](https://github.com/open-metadata/OpenMetadata).
