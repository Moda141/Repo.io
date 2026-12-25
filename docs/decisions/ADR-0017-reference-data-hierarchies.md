# ADR-0017 — Reference data management and hierarchies

- Status: **accepted** (2026-11-23, Mohamed); §1a added 2026-11-23
- Amends:
  - ARCHITECTURE.md §2.6 (Reference data);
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

### 1a. Where values come from: the source system or an Excel upload

Every list has exactly one **origin**, and values enter a list only through
it. Nobody types a value into the console. Creating a list starts with the
origin, which has **no default**, and the rest of the form follows from it:
- **source system** → any connected source in the Connections hub (SAP
  C4C, S/4HANA, SQL Server, a custom REST API — ADR-0016 — and future
  connections; file uploads are the Excel origin), then a table its catalog
  discovered, then a column of that table (a column feeds at most one list);
  the English name starts from the column label. A source outside SAP
  becomes a system of the list, with its own code column in the template.
  A list can have **several sources, one column per system** (governorate
  is held by C4C, S/4HANA, Orgarise and SuccessFactors, each with its own codes):
  more are added when the list is created or later with *Add source*. The
  list keeps one master code per value, and each system's code is matched
  to it through the template's `code_<system>` column (crosswalk, §3);
- **Excel upload** → names and domain.

Then the hierarchy kind (flat, under a parent list, levels). The list code
is generated from the English name. A source list is valid in its source
system; an Excel list in the systems of its domains, and the file's
`systems` column narrows a value.

1. **Source system.** The list follows a source column (and its text table
   where the system has one, for names). Each sync profiles the column and
   proposes new codes, with the rows that carry each. Codes that disappear
   from the source are reported, never retired automatically.
2. **Excel upload.** For lists no system holds (document types, block
   reasons, educational administrations, request-only lists), the owner
   downloads the list's Excel template, fills it and uploads it.

**The hierarchy is in the same Excel template**, for both origins:

| Column | Meaning |
|--------|---------|
| `code` | master code |
| `name_ar`, `name_en` | names |
| `level` | level number, for a list with levels |
| `parent_code` | the parent: a value of the parent list (several separated by `;`), or of the same list one level up |
| `code_c4c`, `code_erp`, `code_sf` | the code in each system where it differs (crosswalk) |
| `systems` | systems the value is valid in |

For a source-system list the template comes pre-filled with the codes found
in the source. Its upload may set names, parents, levels and system codes,
but may not add a code the source does not have. The one exception is the
grouping nodes of upper levels (Category above the ERP material group),
which no system holds.

Each upload is validated **row by row** before anything changes:
- unknown parent;
- duplicate code;
- cycle;
- level deeper than the list allows;
- missing name;
- a code not in the source (source-system lists).

The result shows new, changed, unchanged and rejected rows. Accepted rows
become one batch of proposed changes (§4). A value missing from the file is
not retired; retiring stays an explicit action.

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
- **Sources of a proposal (§1a):**
  - a **source sync** (seeding) profiles the source column and proposes its
    new distinct values, each with the number of rows that carry it;
  - an **Excel upload** proposes new values and changes (names, parents,
    levels, system codes) as one batch.
  A request that needs a missing value (ADR-0015 §1d) notifies the list
  owner, who adds it through the list's origin.
- **Approval:** a second steward, never the proposer, approves or rejects.
  Values that are only found in the source and never approved (typos,
  retired codes) never become choices. Their rows are reported for
  cleansing.
- **Approval by the list's owner.** Every list has an **owner**, who
  approves or rejects its proposed values and changes, and a **backup
  approver**, who approves what the owner proposed (nobody approves their
  own proposal). The steward who creates a list owns it and names the
  backup. Other stewards can see the list and propose through its origin,
  but cannot approve.
- Each approval publishes a new list version, and every change is audited.
- **Deleting a list** is allowed only when nothing depends on it: no
  template field or custom field uses it and no child list sits under it.
  A list in use is never deleted; its values are retired instead. The
  deletion is confirmed and audited.

### 5. Storage and API

- **Control-plane tables:** `ref_list`, `ref_list_assignment` (domain,
  system), `ref_value`, `ref_value_code` (system code), `ref_value_parent`,
  `ref_list_version` and `ref_change` (proposal and decision).
- **API:**
  - `GET /refdata/lists?domain=&system=` returns the lists;
  - `GET /refdata/lists/{code}/values?system=&parent=&leavesOnly=` returns
    values filtered on the server, so full lists are never sent to the
    client;
  - `GET /refdata/lists/{code}/tree` returns the tree;
  - `GET /refdata/lists/{code}/template.xlsx` returns the Excel template
    (pre-filled for source-system lists), and
    `POST /refdata/lists/{code}/uploads` validates a file and returns the
    per-row result before the batch is submitted;
  - `POST /refdata/lists/{code}/sync` profiles the source column.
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
  - the list's origin, with *Sync from source* or *Download template* /
    *Upload Excel* and the per-row upload result;
  - proposals and approvals;
  - where a list is used (templates, fields, tests).
- **Templates (ADR-0015):** cascades and leaves-only selection come from
  here, and the studio links each list field to its list.

## Open questions

1. The customer's real hierarchies: the sales organisation, channel and
   division matrix, and the territories under each governorate.
2. Who approves which lists: the domain steward, or a reference-data owner
   per list.
