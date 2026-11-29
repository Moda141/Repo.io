# ADR-0023 — The ontology binds business concepts to the model, reference data, golden records, APIs and data assets

- Status: **accepted** (2026-11-26, Mohamed) — raised by the architecture
  review (point E); **amended** 2026-11-29 (Mohamed): no external glossary
  integration — the business glossary lives in Repo.io (control plane),
  published to the ontology.
- Amends:
  - ARCHITECTURE.md §2.3 (what the ontology links, and how);
  - `.claude/skills/repoio-ontology/SKILL.md`;
  - ADR-0017 (reference lists are published to the graph as SKOS).
- Does not change:
  - Apache Jena (Fuseki, TDB2, SHACL) with a bounded reasoning profile
    behind an adapter;
  - MDM decides which records are the same entity; the ontology never
    stores record values or duplicates the catalog;
  - SPARQL only through Repo.io authorization; agents through MCP tools.

## Context

§2.3 adds an ontology service and says it links concepts to entity IDs,
glossary terms, KPIs and catalog assets. The review warned that an
ontology built as a separate knowledge graph drifts away from the model
and becomes one more thing to keep in sync, and asked to define how the
ontology relates to the business glossary, the master data model,
reference data, semantic relationships and physical data assets, so that
it becomes the layer that connects business concepts to golden records,
APIs and data assets.

## Decision

### 1. Six layers, one owner each, linked by the ontology

| Layer | What it is | System of record | In the graph as |
|-------|-----------|------------------|-----------------|
| Business glossary | Terms and definitions in business language, with owners | the Repo.io glossary in the control plane | `skos:Concept` per term, linked by IRI |
| Ontology | The formal meaning: classes, properties, how concepts relate, constraints | `repoio-ontology` (versioned, reviewed) | `owl:Class`, `owl:ObjectProperty`, `owl:DatatypeProperty`, SHACL shapes |
| Master data model | Entities and attributes as built: JSON Schema in `repoio-spec`, model versions per repository | `repoio-spec` + control plane | one node per schema entity and attribute, with its version |
| Reference data | Code lists with master codes, codes per system and hierarchies (ADR-0017) | Control plane | `skos:ConceptScheme`, `skos:Concept`, `skos:notation` per system, `skos:broader` |
| Semantic relationships | Relationship types (seed catalog) and their instances between golden records | Control plane (§2.3) | types as `owl:ObjectProperty`; instances as triples between record IRIs |
| Physical assets | Iceberg tables and columns, APIs and their fields, Kafka topics, reports | `repoio-catalog`, `repoio-spec` (APIs) | asset IRIs from the catalog, never copies of their metadata |

The ontology owns only the second row. Every other row keeps its own
system of record and is **projected** into the graph by a sync job, so
the graph can always be rebuilt from its sources.

### 2. The binding: one chain per concept

For each business concept the graph holds one connected chain:

```
glossary term ──rio:defines──▶ ontology class / property
ontology class ──rio:realizedBy──▶ schema entity (repoio-spec, version)
ontology property ──rio:realizedBy──▶ schema attribute
schema attribute ──rio:storedIn──▶ column (golden_<entity>.<column>)
schema attribute ──rio:exposedAs──▶ API field (/v1/<entities>/{id}.<field>)
schema attribute ──rio:codedBy──▶ reference list (SKOS scheme)
ontology class ──rio:instance──▶ golden record IRI (/id/<entity>/{master_id})
```

Example: the glossary term *School* defines `rio:School`, a subclass of
`rio:Customer`; it is realized by the Customer entity with
`account_type = school`; its *governorate* property is coded by the
Governorate list (with C4C and S/4HANA codes); it is stored in
`golden_customer.governorate` and exposed as `customer.governorate` in
the API; `rio:memberOf` links a school to its school group.

### 3. Direction of sync

- **Structure flows from the model.** When a model version or schema is
  published, a sync job creates or updates the schema, attribute, column
  and API nodes. Nobody types them in the graph.
- **Meaning flows from the ontology.** Definitions, class hierarchies,
  cross-concept properties and constraints are authored in the ontology
  and reviewed. A schema attribute with no ontology property is reported
  as **unbound**; a property with no attribute is reported as
  **unrealized**. Both appear on a coverage page and block publishing a
  model version where the domain requires full coverage.
- **Reference data and relationships flow from the control plane.**
  Approved list values and approved relationship instances are projected
  as SKOS and triples after each approval, keyed by stable IRIs.
- **Golden records are referenced, never copied.** The graph holds a
  record's IRI, its class and its relationships; attribute values are
  read through the API when needed, with the reader's grants.

### 4. IRIs

- Ontology: `https://<host>/ontology/<namespace>#<Term>` (for example
  `…/ontology/core#Customer`).
- Records: `https://<host>/id/<entity>/<master_id>` — the same identifier
  as the API, so any client can resolve it.
- Reference values: `https://<host>/ref/<list>/<master code>`.
- Assets: the REST catalog's table identifiers as IRIs.

### 5. What the binding is used for

- **Agents and search:** MCP tools answer "what does this field mean",
  "where is the data for this concept", "which records are related" from
  the graph, then fetch values through the API with the user's grants.
- **Impact analysis:** changing a concept, attribute or list shows the
  columns, APIs, templates, reports and rules that depend on it.
- **Validation:** SHACL shapes check relationship instances (cardinality,
  allowed types, no cycles in hierarchies) and reference hierarchies.
- **Consistency:** the same concept means the same thing in the console,
  the API, BI and agents, because they all read the same bindings.

### 6. Ownership and change

- Upper ontology (core classes): the data architecture owner.
- Domain concepts: each domain's data owner; glossary terms keep their
  glossary owners.
- Changes go through review and approval with audit (§2.3); a published
  ontology version is immutable, and model versions record which
  ontology version they were bound to.

## Consequences

- New sync jobs: schema → graph, reference data → SKOS, relationships →
  triples, catalog assets → IRIs; each rebuildable from its source.
- A coverage report (bound, unbound, unrealized) per domain and model
  version.
- `repoio-spec` fields may carry an `x-concept` IRI; publishing a model
  version records the ontology version.
- Acceptance tests: rebuild the graph from sources and get the same
  triples; an unbound attribute shows on the coverage page; an agent
  question about a field returns its definition, list and column, and
  values only within the user's grants; a SHACL rule rejects a cycle in
  a parent hierarchy.

## Resolved points (2026-11-26)

- **Glossary:** the business glossary lives in Repo.io (control plane,
  versioned, owned per domain) and is published to the ontology; there is
  no external glossary integration.
- **Coverage:** full coverage blocks publishing a model version for
  Customer and Vendor (the domains written back to SAP); for the other
  domains, unbound attributes are a warning until the domain owner turns
  blocking on.
