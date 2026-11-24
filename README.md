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
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-061235"></a>
    <img alt="Languages" src="https://img.shields.io/badge/UI-Arabic%20%2B%20English-A855F7">
  </p>

  <p>
    <a href="https://moda141.github.io/Repo.io/"><b>Documentation</b></a> ·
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
  <br><sub>A golden record: every value shows the system it came from and why it won.</sub>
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

<p align="center"><img src="docs/readme/architecture.webp" alt="Repo.io architecture: sources, ingest, Kafka event bus, mastering engine, Iceberg lakehouse and serve layers, with the governance control plane" width="100%"></p>

- **Two planes.** Iceberg is the data plane (raw, staged, matched and golden
  records, change log, audit). Postgres is the control plane (models, rules,
  templates, reference data, workflow state, roles). Golden records never sit
  in Postgres.
- **Open by design.** Open table format and open APIs: any Iceberg engine can
  read the golden records, with or without Repo.io.
- **Governed write-back.** Changes reach C4C or S/4HANA only through an
  approved workflow with a Write-back step.

### How a golden record is made

<p align="center"><img src="docs/readme/mastering.webp" alt="Mastering pipeline: standardise, check, match, review, survive" width="100%"></p>

### Every change follows one governed path

<p align="center"><img src="docs/readme/governed-change.webp" alt="Governed change: template, request, duplicate check, workflow, golden record, write-back" width="100%"></p>

Read the full design in [ARCHITECTURE.md](ARCHITECTURE.md) and the
[architecture pages](https://moda141.github.io/Repo.io/architecture/overview/) of the docs.

## Core capabilities

| Capability | What it gives you |
|---|---|
| **Domains and repositories** | Six domains (Customer, Vendor, Product, Author, Employee, Store); each holds one or more repositories with its own model, sources and golden records. |
| **Golden records and lineage** | Every value shows its source and the rule that chose it; lineage traces each record back to its source rows, column by column, with full history. |
| **Matching** | Splink models per repository, Arabic-aware comparisons, segments with their own thresholds and exceptions, and batch confirmation for clear pairs. |
| **Stewardship** | Match detection side by side, four-eyes decisions for risky merges, auto-assignment of the review queue, and governed unmerge. |
| **Survivorship** | Rules per attribute (source priority, most recent, most complete, most frequent, combined), field groups, steward locks and an impact test before approval. |
| **Model quality gate** | A model version is approved only when precision and recall on labelled pairs meet the target for every segment. |
| **Data quality** | Great Expectations tests per source and repository, trends, alerts, quality scores and a quarantine for failing records. |
| **Requests and templates** | Domain-scoped templates built in a no-code studio (fields from source tables, rules, conditions), with a duplicate check before submit. |
| **Reference data** | Lists from a source system or Excel, hierarchies, a crosswalk of codes per system, and an owner who approves every change. |
| **Workflows** | Approvals (single, team or parallel), validations, Python and SQL scripts, notifications in Arabic and English, test runs and versioning, executed by Flowable. |
| **SLAs and accountability** | Reminders and escalation; delegation and reassign never move the SLA owner; runs show owner and handler side by side. |
| **Connections and sync** | SAP C4C, SAP S/4HANA, SQL Server, custom REST APIs, HR systems and files; change capture brings only what changed; secrets stay in a vault. |
| **Write-back** | Approved changes return to C4C and S/4HANA through a workflow step, with field mapping, transformations and conflict review. |
| **Operations research** | Google OR-Tools suggests match thresholds from business costs, blocking rules, cluster splits, review assignment, approval routing and delegates. People decide. |
| **Relationships and ontology** | Governed relationships between records (steward-edited, never free-typed) and an RDF ontology with SPARQL and SHACL. |
| **Search** | Global, Arabic-aware search across records, tables, tests and templates; values are always read from the lakehouse. |
| **Analytics** | Analytical list reports, stories in a studio, and scheduled broadcasts to PDF, PowerPoint and Excel, rendered for each recipient's access. |
| **APIs and AI agents** | REST and GraphQL, tokens and webhooks, and an MCP server where every agent acts with its user's own permissions. |
| **Feeds and notifications** | Activity feeds, discussions and announcements, and a personal tray of what needs you. Awareness only; the audit trail stays the record. |
| **Security and audit** | Entra ID sign-in, roles by department, team or user, server-side domain filtering, segregation of duties and an audit of every change. |
| **Arabic and English** | Every screen works right to left and left to right with the same features. |

## See it in action

<table>
<tr>
<td width="50%"><img src="docs/site/assets/img/matches.webp" alt="Match detection"><br><b>Match detection</b>: two records field by field, the weight of each comparison, and the golden record after the merge.</td>
<td width="50%"><img src="docs/site/assets/img/lineage.webp" alt="Lineage"><br><b>Lineage</b>: from source rows through standardise, check and match to the golden record.</td>
</tr>
<tr>
<td><img src="docs/site/assets/img/or-cluster.webp" alt="Cluster resolution"><br><b>Cluster resolution</b>: a shared phone chains three people; the optimiser suggests the split.</td>
<td><img src="docs/site/assets/img/or-thresholds.webp" alt="Threshold suggestion"><br><b>Threshold suggestion</b>: expected wrong merges, missed duplicates and reviews per day, from business costs.</td>
</tr>
<tr>
<td><img src="docs/site/assets/img/dq-tests.webp" alt="Data quality tests"><br><b>Data quality</b>: tests, pass rates and trends, with charts that filter the list.</td>
<td><img src="docs/site/assets/img/quarantine.webp" alt="Quarantine"><br><b>Quarantine</b>: failed checks, the record as received, and four-eyes decisions.</td>
</tr>
<tr>
<td><img src="docs/site/assets/img/template-studio.webp" alt="Template studio"><br><b>Template studio</b>: drag fields from source tables, set rules and a duplicate check, preview in both languages.</td>
<td><img src="docs/site/assets/img/reflist.webp" alt="Reference list"><br><b>Reference data</b>: a master code, a code per system, hierarchy and owner approval.</td>
</tr>
<tr>
<td><img src="docs/site/assets/img/workflow-designer.webp" alt="Workflow designer"><br><b>Workflow designer</b>: approvals, validations, scripts, notifications and write-back on one canvas.</td>
<td><img src="docs/site/assets/img/wf-assign.webp" alt="Auto-assign"><br><b>Auto-assign</b>: route a team's approvals by deadline, load and access, with delegates for absent owners.</td>
</tr>
<tr>
<td><img src="docs/site/assets/img/connections.webp" alt="Connections hub"><br><b>Connections hub</b>: every system Repo.io reads from or writes to, with secrets in a vault.</td>
<td><img src="docs/site/assets/img/ontology.webp" alt="Ontology"><br><b>Ontology</b>: business concepts and relationships, shared by people and AI agents.</td>
</tr>
<tr>
<td><img src="docs/site/assets/img/reports.webp" alt="Analytical list report"><br><b>Analytics</b>: analytical list reports where charts filter the table.</td>
<td><img src="docs/site/assets/img/home-ar.webp" alt="Arabic interface"><br><b>Arabic first</b>: every screen right to left, with the same features as English.</td>
</tr>
</table>

## Technology

Dropwizard 4 (Java 17) · FastAPI · Apache Kafka · Apache Spark Structured Streaming ·
Apache Iceberg v3 · Trino · Splink · Great Expectations · Google OR-Tools ·
Flowable · Apache Jena · OpenSearch · Apache Airflow 3.4 · Postgres 15 ·
OpenUI5 (Morning Horizon) · MCP · Kubernetes and Helm.

## Documentation and community

- **Docs:** https://moda141.github.io/Repo.io/ (source in [`docs/site/`](docs/site/))
- **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Decisions:** [docs/decisions/](docs/decisions/)
- **Issues:** [GitHub issues](https://github.com/Moda141/Repo.io/issues)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
Repo.io includes software derived from [OpenMetadata](https://github.com/open-metadata/OpenMetadata).
