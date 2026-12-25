# ADR-0015 — Template authoring studio

- Status: **accepted** (2026-11-23, Mohamed)
- Amends:
  - ARCHITECTURE.md §2.6 (Request templates);
  - journey J6;
  - `docs/ui-pages.md` (Template authoring);
  - `docs/milestone-plan.md` M1 (template schema, the Customer
    `salesAreas` array) and M4 (studio screen);
  - `.claude/skills/repoio-templates-refdata/SKILL.md`.
- Does not change:
  - one template belongs to one domain;
  - fields come only from the `repoio-spec` entity schema (shown by the source
    system's table and column they map to, §1b);
  - reference values come only from Reference data management, filtered
    by target system (the template's, §1a);
  - author, approve and publish are separate RBAC actions, and published
    versions are immutable;
  - a template names no workflow: the workflow depends on the template
    (§1e).

## Context

J6 described template authoring as a form: domain, pre-fill fields,
`match_check` and applicable workflows. Stewards need more than that. They
need to shape the request form around the **nature of the request**:
creating a customer is not changing one address or a vendor's bank account.
They also need to choose how each field is presented: a text box, a governed
dropdown, or a table when the field holds several rows. A customer extended
to several divisions has one row per sales area, each with its own terms.

## Decision

### 1. Start from the nature of the request

A new template starts from a **request type**. Each type has a starter
layout, the fields that fit it, and sensible defaults:

| Type | Starter | Defaults |
|------|---------|----------|
| Create a record | Identity, contact, address, sales areas | Duplicate check on; all schema-required fields present |
| Change selected fields | The current values pre-filled, editable fields chosen | Duplicate check on contact fields only |
| Change status (block / unblock) | Status, reason, effective date | No duplicate check; reason required |
| Change sensitive data (bank account, tax number) | The sensitive group, an attachment | An attachment is required; the workflow using the template must have a second approval (§1e) |
| Link records (relationship) | Relationship type from the catalog, target record | Submits a relationship change request (rule 15) |

The domain is chosen first, from the user's granted domains only. A template
never spans domains.

### 1a. The author fixes the target system, and for C4C the account type

*Amended 2026-11-23 (Mohamed).*

- **Target system:** the template's author sets it (SAP C4C or SAP ERP), not
  the requester. The reference lists of every request made from the template
  are the (domain, target system) lists. A workflow that uses the template
  must write back to that system, or not write back at all (§1e).
- **Account type — C4C templates only.** In C4C, validation sits in the
  account-type layer, so a C4C template is made for one account type
  (bookshop, school, teacher, distributor, …). A teacher gets a teacher
  template, and fields that a teacher never uses are simply not on it. The
  value is fixed by the template: requesters do not choose it, and it cannot
  drive a condition. A C4C create template must have one. C4C change, status,
  sensitive-data and link templates may be for all account types; the record
  picker then offers only records of the template's account type when it has
  one.
- **ERP templates do not fix the account type.** In ERP, validation sits in
  the application layer. The account type (for Vendor, the vendor group) is
  an ordinary field of the form, required by the schema on create, with
  ERP's values; ERP validates the combination when the write-back runs, and
  a rejection comes back to the request as a write-back error.
- **Duplicate check scope:**
  - name similarity is looked for **within the request's account type only**
    (fixed by a C4C template, or chosen on an ERP form);
  - identifiers (mobile, landline, tax number, national ID) are compared
    **across the whole domain**, whatever the account type, as agreed for
    matching.

### 1b. Fields come from the source system's tables

*Amended 2026-11-23 (Mohamed).*

- The author picks the **source system** inside the studio. It is the same
  system the request writes back to (the target system of §1a): one choice.
- Once it is picked, the Fields pane lists **that system's tables and
  columns** (for example C4C `sales.customer.AccountType`, ERP
  `sd.kna1.KTOKD`). Each column is an entity-schema attribute through the
  repository's field → model-attribute mapping (ADR-0001). A column with no
  mapping is not offered, and an attribute the system has no column for
  (for example the national ID in ERP) is not offered for that system.
  Request-only fields (reason, effective date, comment, attachments) are
  listed apart: they belong to the request, never to the source table.
- **Reference lists:** picking a coded column (account type in C4C,
  account group `KTOKD` in ERP, governorate, sales organisation, …) makes
  it a reference list. Its values are the (domain, system) list in
  Reference data management, which is **seeded from the column's distinct
  values** and approved by a steward. Values found in the column but not
  approved (typos, retired codes) never become choices. The studio shows
  where a list came from: table, column, distinct values found, values
  approved.
- **Account type (C4C):** the account type is a column like any other. When
  the author puts it on a C4C template, its properties ask which account
  type the template is for; that fixes the value (§1a). In ERP the account
  group stays a choice on the form.
- Switching the source system of a draft re-lists the fields; fields with no
  column in the new system are flagged and block publishing.

### 1d. Every list comes from reference data

*Amended 2026-11-23 (Mohamed).*

Any list a template shows is a reference list from Reference data
management: coded source columns, custom list fields, the values offered in
conditions and defaults, and the document types of required attachments. A
template never holds its own list of values, and the studio never reads raw
column values as choices. A dropdown therefore always says where its values
come from, and the author chooses it (no default):
- a **reference list** from Reference data (named, linking to the list); or
- an **enum the author types on the template**: a small closed set (for
  example *Preferred visit time*: morning, noon, evening), one value per
  line in Arabic and English, at least two. It is kept with the template
  version and never written back.

A field mapped to a source column always uses a reference list, because its
codes must match the source system. An enum is for custom and request-only
fields; a set shared by several templates belongs in Reference data. A missing list or value is requested from
Reference data management and appears after a steward approves it.

### 1e. Workflows depend on templates, not the reverse

*Amended 2026-11-23 (Mohamed).*

A template does not choose or offer workflows. A workflow names its template
in its Template step (ADR-0002) and is validated there against it: it writes
back to the template's target system or not at all, a sensitive-data
template needs a second approval, and a custom template without source
columns has no write-back. Creating a request resolves the workflow from the
template. The studio and the template list show no workflow; the checks that
used to sit on the template move to the workflow designer.

### 1c. Custom fields and a required duplicate check

*Amended 2026-11-23 (Mohamed).*

- A new template starts **from a source system** (§1b) or **custom**. Both
  can mix: a source template can add custom fields, and a custom template can
  add source columns. A template with no source column writes nothing back.
- A **custom field** is defined by the author on the template: a key, names in
  Arabic and English, a type (text, number, date, yes/no, list, several
  values, table, record, attachment) and help text.
  - A list field **must be bound to an existing reference list** of the
    domain (Reference data management); values are never typed into the
    template. A missing list is requested from Reference data management and
    created after a steward approves it.
  - A custom field is kept with the request and its audit, shown to
    approvers, and usable in conditions and workflow routing. It is **never
    written back and never becomes a golden-record attribute**. When one is
    needed as master data, the author proposes it as a model attribute: a
    new model version in Models & rules, mapped to a source column, after
    which it is a source field like any other.
- **The duplicate check is required** on create templates and on custom
  templates. The author chooses **which fields** it compares, so the schema
  stays untouched:
  - the name, within the request's account type (§1a);
  - identifiers (phones, tax number, national ID, ISBN) across the domain;
  - custom fields the author marks *use in duplicate check*, compared with
    the values captured on earlier requests in the domain that carry the same
    custom key (the control plane's request store).

  At least one field must be chosen. Custom fields take no part in Splink
  matching of golden records.

### 2. The studio

The studio has three panes.

- **Fields:** the source system's tables and columns (§1b), grouped by table
  and searchable, then the request-only fields. Only these can be added, and
  nothing is free-typed into the schema. A field already on the form is
  marked.
- **Canvas:** sections with ordered fields. There are two views. *Design*
  shows each field's widget, badges and errors. *Preview* renders the real
  form as the requester will see it, in Arabic or English, with the lists of
  the template's source system.
- **Properties:** the selected field's or section's settings. When nothing is
  selected, it shows the template's settings: duplicate check and its fields,
  required attachments and a visibility preview (no workflows, §1e). The
  source system is in the studio header; the account type a C4C template is
  for is set on the account-type field.

### 3. How a field is presented, as allowed by its schema type

| Schema type | Widgets offered |
|-------------|-----------------|
| text | single line · multi-line |
| phone / email / national ID | formatted input (normalises and validates as the standardise step does; the national ID is masked) |
| reference list (single) | dropdown · searchable dropdown · radio buttons (≤ 5 values) · value-help dialog (large lists) |
| reference list (multiple) | multi-select · value-help dialog (multi) |
| number / date / yes-no | number · step input · date picker · switch / checkbox |
| array of objects (sales areas, phones, contacts, bank accounts) | **table** (rows added and removed, a column per sub-field, each column with its own widget) · cards |
| reference to another master record (parent account, distributor) | record picker (searches golden records; never free text) |
| attachment | upload (types and maximum size set per template) |

- A template can **tighten** the schema and never loosen it. It can make an
  optional field required, read-only or pre-filled, set a default, and add
  minimum and maximum rows and a unique-row rule to a table. It cannot make a
  schema-required field optional or accept values the schema rejects.
- **Reference lists** are bound by the schema. The studio picks the
  presentation, not the values. The values come from Reference data
  management for the template's source system (seeded from the column's
  distinct values, §1b), so a list updated there updates every template.
- **Cascades** (governorate → territory → school, sales org → distribution
  channel and division) come from the parent links in the reference data. The
  studio only switches a cascade on; it never defines the mapping.
- **Tables:** sales areas are the reference case. A customer is extended per
  sales area (sales organisation, distribution channel and division), and
  each row carries its own customer group, payment terms and price list.
  In the C4C account sales data and in ERP's KNVV, each row is written back to
  its own sales area. Removing an existing row in a change template is not a
  delete. It becomes a "block this sales area" line in the same request, with
  that line's approval.
- **Conditions:** a field or section can be shown, or made required, when
  *another field on the form* equals, does not equal, is one of, or is
  filled. That is all: no scripts, formulas or cross-record lookups. Business
  rules stay in the schema, in Great Expectations tests and in the match
  model.

### 4. Check before publishing

- **Validation** runs on every change. It checks that:
  - every schema-required field is on the form;
  - conditions refer to fields that are on the form;
  - no field is hidden while it is required;
  - cascades have their parent on the form;
  - a C4C create template has an account type, and the account-type field is
    not also on the form; an ERP create template has the account-type field
    on the form;
  - defaults and condition values are valid in the target system;
  - the type-specific rules hold (for example, a sensitive-data template has
    an attachment; its workflow's second approval is checked in the
    workflow designer, §1e).
- **Test submit** runs, in Preview, the same server-side validation and
  duplicate check as a real request, without creating one.
- **Governance:**
  - a draft is approved by a second steward, then published;
  - a published version is frozen, and an edit opens version N+1;
  - archiving hides a template from new requests;
  - the visibility preview lists the roles that will see it.
- **Usage:** requests per version, rejection rate and the fields most often
  corrected at approval show where a template should change.

### 5. Storage

A template is governed configuration in the control plane: `template`,
`template_version` (layout JSON validated against a template schema in
`repoio-spec`) and `template_approval`. It is served by the templates API
filtered by role→domain grants. The UI renders it and never stores rules of
its own.

## Consequences

- **`repoio-spec`:**
  - the template layout schema: sections, fields, widget, tighten-only
    options, conditions, table columns;
  - the **Customer schema models `salesAreas`** as an array of sales
    organisation, distribution channel, division and per-area attributes,
    not as a single division field.
- **M1:**
  - the template registry stores versions and validates layouts against the
    entity schema;
  - a test-submit endpoint.
- **`repoio-spec`:** the template schema also carries `customFields`
  (key, names, type, reference list, help, use in duplicate check); keys
  never collide with entity-schema paths.
- **M4:** the studio screen with design, preview, properties and settings.
  Its controls are in OpenUI5: `sap.m.SelectDialog` / `TableSelectDialog`
  instead of the SAPUI5-only `ValueHelpDialog`, and `sap.m.upload.UploadSet`.

## Open questions (business owner)

1. The customer's actual request types per domain. The five above are the
   starting set.
2. Whether conditions may also make a field read-only, not only shown or
   required.
3. The full list of customer account types (the sample adds *teacher* to
   bookshop, school, distributor and consumer).
