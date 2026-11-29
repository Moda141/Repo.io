<div align="center">
  <img src="docs/readme/banner.webp" alt="repo.io — One trusted layer for master data. Connect, Master, Govern, Serve." width="100%">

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

<p align="center"><img src="docs/readme/architecture.webp" alt="Repo.io architecture: stewards, applications, AI agents and BI tools use the serving and governance layer (OpenUI5 console, repoio-service, MCP server, Flowable, OPA, ontology) and Trino; sources are ingested by scheduled pulls and a push API into Kafka, mastered by Spark (standardise, match with Splink, survive) into Apache Iceberg; Postgres is the control plane and OpenSearch the search projection; approved changes are written back to SAP" width="100%"></p>

- **Two planes.** Iceberg is the data plane (raw, staged, matched and golden
  records, change log, audit). Postgres is the control plane (models, rules,
  templates, reference data, workflow state, roles). Golden records never sit
  in Postgres.
- **Open by design.** Open table format and open APIs: any Iceberg engine can
  read the golden records, with or without Repo.io.
- **Governed write-back.** Changes reach C4C or S/4HANA only through an
  approved workflow with a Write-back step.

### How a golden record is made

<p align="center"><img src="docs/readme/mastering-funnel.webp" alt="Clean, matched, trusted: records from every source narrow through standardise, check, match, review and survive into one golden record; failures wait in quarantine and the OR-Tools optimiser suggests thresholds, blocking and reviewers" width="100%"></p>

### Every change follows one governed path

<p align="center"><img src="docs/readme/governed-path.webp" alt="Requested, approved, recorded: a road through template, request, duplicate check, approvals, golden record and write-back, with the workflow run by Flowable" width="100%"></p>

### People work together around the data

<p align="center"><img src="docs/readme/collaboration-orbit.webp" alt="Connected, accountable, aware: requesters, approvers, stewards, data owners and administrators meet in each domain channel; replies, mentions and what needs you reach the notification tray" width="100%"></p>

Read the full design in [ARCHITECTURE.md](ARCHITECTURE.md) and the
[architecture pages](https://moda141.github.io/Repo.io/architecture/overview/) of the docs.

## Built on Apache Iceberg v3

<p align="center"><img src="docs/readme/built-on-iceberg-v3.webp" alt="Built on Apache Iceberg v3: deletion vectors for faster merges, row lineage for incremental reads, variant for flexible source fields, and an open format any engine can read" width="100%"></p>

- **Deletion vectors: faster merges.** Survivorship updates golden records
  all the time. In v3 a MERGE marks replaced rows in one small bitmap per data
  file, instead of rewriting files or piling up delete files, so golden tables
  stay fast to read.
- **Row lineage: incremental by design.** Every row keeps an ID and the commit
  that last changed it, so the change log, search, feeds and data platforms
  read only what changed.
- **Variant: flexible source fields.** Semi-structured JSON, such as C4C
  extension fields or REST payloads, stays queryable in one column.
- **Open: no lock-in.** Spark, Trino, Databricks and Snowflake read the same
  tables in place.

<p align="center"><img src="docs/readme/iceberg-v3-speed.webp" alt="How Iceberg v3 speeds up mastering: in v2 each MERGE adds a delete file, changes are found per file and JSON is parsed as text; in v3 one bitmap per data file, only changed rows are read, and the variant type lets engines read the fields they need" width="100%"></p>

See [Built on Apache Iceberg v3](https://moda141.github.io/Repo.io/architecture/iceberg/) in the docs.

## Repo.io with SAP

<p align="center"><img src="docs/readme/sap-two-way.webp" alt="Governed, connected, two-way: SAP C4C, S/4HANA, SuccessFactors and non-SAP sources flow into Repo.io and become golden records served to Databricks, Snowflake, BI, APIs, AI agents and the console; approved changes go back to C4C and S/4HANA after a check" width="100%"></p>

- **Standard interfaces only.** C4C pushes its changes; S/4HANA is read through
  delta-enabled CDS views over ODP and OData, with a read-only user and no
  database access.
- **Requests shaped for SAP.** Each template has one target system, a C4C
  template has one account type, and reference lists hold the C4C and
  S/4HANA code of every value.
- **Checked write-back.** Approved changes return through a workflow step; if
  SAP changed in the meantime, the change goes to review instead of
  overwriting it.

See [Repo.io with SAP](https://moda141.github.io/Repo.io/architecture/sap/) in the docs.

## Connections

<p align="center"><img src="docs/readme/connections.webp" alt="Connect every system, the governed way: SAP C4C, SAP S/4HANA, SAP SuccessFactors, SQL Server, Orgarise, any REST API and Excel or CSV feed Repo.io; Databricks, Snowflake and Trino read golden records in place; Microsoft Entra ID, HashiCorp Vault, Azure Key Vault and AI agents over MCP" width="100%"></p>

| System | How Repo.io connects |
|--------|----------------------|
| SAP C4C | C4C pushes its changes; approved changes go back through OData |
| SAP S/4HANA | Delta-enabled CDS views over ODP and OData; write-back through OData or RFC |
| SAP SuccessFactors | Employee Central API, as the employee source |
| SQL Server | Change Tracking, pulled on a schedule |
| Orgarise and any REST API | Configured, not coded: OAuth 2.0, API key, bearer or basic |
| Excel · CSV | File upload, checked row by row |
| Databricks · Snowflake · Trino | Read the golden tables in place through the Iceberg REST catalog |
| Microsoft Entra ID | Sign-in, users and groups |
| HashiCorp Vault · Azure Key Vault | Tokens stay in your vault; connections keep a reference |

See [Connections](https://moda141.github.io/Repo.io/architecture/connections/) in the docs. Product names and logos belong to their owners.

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
| **APIs and AI agents** | REST and GraphQL, tokens and webhooks, and an MCP server where every agent acts with its user's own permissions and sees personal data only as tokens. |
| **Collaboration** | Domain channels with posts, comments and @mentions, a personal tray of what needs you, announcements, and assignments with clear SLA owners. Conversation never changes data; the audit trail stays the record. |
| **Security and audit** | Entra ID sign-in, roles by department, team or user, server-side domain filtering, segregation of duties and an audit of every change. |
| **Arabic and English** | Every screen works right to left and left to right with the same features. |

## AI agents without personal data

AI agents reach Repo.io through the MCP server with their user's own
permissions. Every tool response then passes through `prompt_shield`, an
Arabic-aware detector built by the team: phones, national IDs, tax
numbers, emails and names in free text become session tokens such as
`⟦PHONE_3⟧`, so the language model never sees a personal value. Tokens are
restored inside the pod only, for a user allowed the value, and if the
shield is down the call fails.

<p align="center"><img src="docs/readme/mcp-shield.webp" alt="An AI agent's tool call goes through prompt_shield and the MCP server's policy check to repoio-service; the response is masked, then prompt_shield replaces personal data with tokens before it reaches the agent" width="100%"></p>

See [AI agents and personal data](https://moda141.github.io/Repo.io/architecture/ai-agents/).

## Built for production

Every change lands once, in order, or not at all. Decisions are database
transactions whose events reach Kafka through Debezium; one job writes each
golden table; a request based on an old version comes back as a conflict
instead of overwriting; write-back to SAP is idempotent, retries through
outages and never writes over a newer SAP value. Access is decided by one
Open Policy Agent policy for the API and SQL, with row filters and masks;
secrets stay in Azure Key Vault and the audit trail is tamper-evident.
See [Built for production](https://moda141.github.io/Repo.io/architecture/production/).

## Measured against clear KPIs

| Area | Headline targets |
|------|------------------|
| Speed | Golden record lookup ≤ 100 ms p95 · approved change applied ≤ 2 min p95 |
| Quality | Match precision ≥ 95 % · recall ≥ 90 % · duplicates in golden records < 1 % |
| Process | Request lead time ≤ 1 working day (median) · ≥ 95 % of tasks within SLA |
| Write-back | ≥ 99 % with no manual action · 0 duplicate writes · 0 silent overwrites |
| Security | 0 data returned outside a grant · audit chain verified every day |
| Operations | ≥ 99.5 % availability · RPO ≤ 15 min · RTO ≤ 4 h |

33 KPIs in total, each with a measurement source: [Platform KPIs](https://moda141.github.io/Repo.io/architecture/kpis/).

## Technology

Dropwizard 4 (Java 17) · FastAPI · Apache Kafka · Apache Spark Structured Streaming ·
Apache Iceberg v3 · Trino · Splink · Great Expectations · Google OR-Tools ·
Flowable · Apache Jena · OpenSearch · Apache Airflow 3.4 · Postgres 15 ·
OpenUI5 (Morning Horizon) · MCP · Kubernetes and Helm ·
Debezium · Apache Polaris · Open Policy Agent · Resilience4j · Azure Key Vault ·
Istio (ambient).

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
