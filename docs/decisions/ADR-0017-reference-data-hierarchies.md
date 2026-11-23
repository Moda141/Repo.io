# ADR-0017 — Reference data management and hierarchies

- Status: **accepted** (2026-11-23, Mohamed)
- Amends:
  - README §2.6 (Reference data);
  - journey J6 step 7;
  - `docs/ui-pages.md` (Reference data management);
  - `docs/milestone-plan.md` M1 and M4;
  - the `repoio-templates-refdata` skill.
- Builds on:
  - ADR-0015 §1b and §1d: every list in a template comes from reference
    data, seeded from source columns;
  - CLAUDE rule 14: reference data is domain-scoped and filtered by system.

## Context

Templates, conditions, cascades, data quality tests and custom fields all
read their lists from reference data. Many of these lists are hierarchical:

- territories belong to governorates;
- distribution channels and divisions belong to sales organisations;
- job titles belong to departments;
- product groups nest (books → school books).

Source systems also code the same value differently. For example, C4C has
governorate `01` where ERP has `C`. A plain list of values cannot express
either, and cascades would end up defined per template, which ADR-0015
forbids.

## Decision

### 1. A reference list

A list has:
- a code and names in Arabic and English;
- an owner;
- the **domains it is assigned to**: one or more, such as governorate for
  Customer, Vendor and Employee;
- the **systems it is valid in**;
- an optional source column it was seeded from (ADR-0015 §1b);
- a version, which grows with every published change.

### 2. Two kinds of hierarchy

1. **Between lists (parent list).** A list may name a parent list
   (Territory → Governorate; Distribution channel and Division → Sales
   organisation; Job title → Department). Each value names its parent
   value or values in the parent list, and a value may sit under several
   parents (a channel used by two sales organisations). Chains are allowed
   (Governorate → Territory → Route). **Template cascades come only from
   these links**: the studio switches a cascade on, and never defines the
   mapping itself.
2. **Inside a list (levels).** A list may be a tree with named levels, for
   example Category → Group, or Category → Group → Sub-group, up to five
   levels. Each value has one parent in the same list. Such a list declares
   whether a form may select any node or **leaves only**. A product group,
   for example, is chosen at its lowest level.

Validation rejects:
- cycles;
- a parent that does not exist or is not approved;
- a level deeper than the list allows;
- retiring a value that still has active children (they are moved or
  retired first).

### 3. Codes per system (crosswalk)

A value has one master code, plus its code in each system where it differs,
for example governorate *Cairo*: master `01`, C4C `01`, ERP `C`. Ingestion
standardises a source code to the master code. Write-back sends the target
system's code. A value is offered only for the systems it is valid in.

### 4. Value lifecycle and governance

- **Proposed → approved → retired.** Nothing is deleted. A retired value
  stays valid on existing records but is no longer offered.
- **Sources of a proposal:**
  - a steward adds a value;
  - a request asks for one (ADR-0015 §1d);
  - **seeding** profiles a source column and proposes its distinct values,
    each with the number of rows that carry it.
- **Approval:** a second steward, never the proposer, approves or rejects.
  Values that are only found in the source and never approved (typos,
  retired codes) never become choices. Their rows are reported for
  cleansing.
- Each approval publishes a new list version, and every change is audited.

### 5. Storage and API

- **Control-plane tables:** `ref_list`, `ref_list_assignment` (domain,
  system), `ref_value`, `ref_value_code` (system code), `ref_value_parent`,
  `ref_list_version` and `ref_change` (proposal and decision).
- **API:**
  - `GET /refdata/lists?domain=&system=` returns the lists;
  - `GET /refdata/lists/{code}/values?system=&parent=&leavesOnly=` returns
    values filtered on the server, so full lists are never sent to the
    client;
  - `GET /refdata/lists/{code}/tree` returns the tree.
- **Ontology:** hierarchies may be published to the ontology as SKOS
  `broader` / `narrower`. This is optional and goes through the ontology
  track.

## Consequences

- **M1:** the tables, the API, validation (cycles, parents, levels) and the
  approval flow.
- **M4:** the **Reference data management** screen:
  - lists with filters;
  - each list as a **tree** (parent-list values grouped under their parent,
    or the levels of a tree list);
  - system codes;
  - proposals and approvals;
  - where a list is used (templates, fields, tests).
- **Templates (ADR-0015):** cascades and leaves-only selection come from
  here, and the studio links each list field to its list.

## Open questions

1. Nahdet Misr's real hierarchies: the sales organisation, channel and
   division matrix, and the territories under each governorate.
2. Who approves which lists: the domain steward, or a reference-data owner
   per list.
