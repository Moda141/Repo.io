---
name: repoio-templates-refdata
description: Use when working on Repo.io request templates or reference data — the domain-scoped template registry, the role-filtered Templates catalog page, the potential-match duplicate check in request forms, the template authoring role for master data stewards, workflow selection at request creation, reference data / code lists assigned by domain and source/target system (C4C, ERP), and reference lists filtered by the selected target system. Trigger on tasks about request templates, template forms, the template catalog, reference lists or picklists, domain scoping, role→domain visibility, or any M1/M4/M5 work touching these.
---

# Repo.io Request Templates & Reference Data

## The two product rules (from the product owner — treat as law)

1. **Templates are scoped by domain, and the Templates catalog page shows
   each user only what their role grants.** One template belongs to
   exactly one domain — cross-domain templates are explicitly rejected.
2. **Reference data is assigned by domain and by data source / target
   system (SAP C4C, SAP ERP, …).** The reference lists in request forms
   show only the entries assigned to the pair — the target system is set
   by the template's author, never by the requester (ADR-0015).

## What this domain owns

- **Template registry** (control plane, `repoio-service`): domain (the
  entity type — ARCHITECTURE.md §3), pre-fill fields, version, status. No
  workflows: a workflow names its template (ADR-0015 §1e).
- **Role→domain mapping** (configuration table): which roles see which
  domains — drives server-side template visibility.
- **Template authoring RBAC**: a dedicated role the Admin grants,
  typically to master data stewards; author / approve / publish are
  separate actions.
- **Reference-data registry**: code lists / picklists with
  (domain, system) assignment; served filtered to forms.
- **UI pieces**: Templates catalog page (entry point "New request",
  grouped by domain), request form (the workflow is resolved from the template),
  target-system-filtered reference lists and the potential-match
  duplicate check (OpenUI5).
- **Template studio** (ADR-0015): the steward designs the form around the
  request type (create, change selected fields, change status, change
  sensitive data, link records): schema fields on sections, a widget
  per field chosen from what its schema type allows (tables for arrays
  such as Customer `salesAreas`), tighten-only options, simple
  conditions, Preview in AR/EN for C4C/ERP and a test submit. The layout
  is JSON validated against the template schema in `repoio-spec`.

## Non-negotiables

1. **The domain enum is closed:** customer, vendor, product, author,
   employee, store — exactly the Entity list in ARCHITECTURE.md §3. A domain is
   the master-data entity type. A domain holds one or more repositories
   of golden records (ADR-0001), fed by every business line's sources (SAP C4C, Pharma ERP,
   Retail POS, …). Never invent a second domain list anywhere (UI
   enums, config files, code).
2. **One template = one domain.** An API call or spec that would create
   a multi-domain template is rejected, not "handled".
3. **Visibility is enforced server-side.** `GET /templates` filters by
   the role→domain grants from the caller's token. The UI hides nothing
   on its own — it renders what the API returns. Hiding rows in the
   frontend is presentation, not authorization.
4. **Template does not hard-bind a workflow.** The user selects from the
   applicable published workflows at request creation. The template
   defines *which* workflows are applicable (by entity/domain), never a
   single forced one.
5. **Published templates are immutable.** Changes create a new version;
   author / approve / publish are separate RBAC actions; every change is
   audited (who, what, when, which version).
6. **Reference data follows the (domain, system) pair.** Entries assigned
   to C4C never appear in an ERP-targeted request's lists. The filter is
   applied by the API serving the lists — the UI passes the template's
   target system as a parameter; it must not receive the full list and
   filter client-side.
7. **Templates tighten, never loosen** (ADR-0015). A layout may make a
   field required, read-only or pre-filled, set min/max rows and unique
   rows; it never makes a schema-required field optional or hidden,
   never adds a field outside the schema, and never defines reference
   values or cascade mappings — those come from reference data.
   Conditions are only "show / require when another field equals, does
   not equal, is one of, or is filled": no scripts or formulas.
8. **One target system per template, and for C4C one account type**
   (ADR-0015 §1a), set by the author. A C4C create template must have an
   account type; its account-type field is fixed, never on the form or in
   a condition. ERP templates keep the account type as a form field (ERP
   validates in its application layer). A workflow using the template writes back to that target
   system or not at all, checked in the workflow designer (§1e). A dropdown
   says where its values come from: a reference list or a model enum (§1d).
9. **Fields by source table, values by reference data** (ADR-0015 §1b).
   The studio lists the picked source system's columns that map to model
   attributes, plus request-only fields. A coded column's list is the
   (domain, system) reference list seeded from the column's distinct
   values and approved by a steward — never the raw distinct values.
9b. **Every list is reference data** (ADR-0015 §1d): coded columns, custom
    list fields, condition and default values, attachment document types —
    never values held in a template or raw column values.
9c. **Hierarchies live in reference data** (ADR-0017): parent lists
    (the only source of cascades) and in-list levels (leaves-only
    option); codes per system; values proposed → approved by a second
    steward → retired, never deleted; validation rejects cycles and
    unapproved parents. Values enter only through the list's origin
    (ADR-0017 §1a): a source-system sync or an Excel upload, whose
    template carries the hierarchy (`parent_code`, `level`) and system
    codes; never a value typed in the console.
10. **Custom fields are request data** (ADR-0015 §1c): defined on the
    template, list fields bound to an existing reference list, never
    written back or mastered; promoting one is a model change. The
    duplicate check is required on create and custom templates, on
    author-chosen fields (custom ones compared with earlier requests).
11. **Arrays are tables, rows are governed lines.** For a repeating group
   (sales areas, phones, bank accounts) each row is validated on its own;
   removing an existing row in a change request becomes a block line
   (for a sales area) — never a hard delete.
12. **Template pre-fill fields validate against `repoio-spec`** entity
   schemas — a template is not a place to invent fields.
13. **The UI owns nothing here** — templates, domains, roles and
   reference data all come from APIs; the screens consume.

## Data model sketch

```
request_template {
  id, name, description
  domain            → customer | vendor | product | author | employee | store
                      // domain IS the entity type (ARCHITECTURE.md §3); one or more repos per domain (ADR-0001)
  request_type      → create | change | status | sensitive | link   (ADR-0015)
  target_system     → sap_c4c | sap_erp        // set by the author, not the requester
  account_type      → C4C only: code from the domain's account-type list, or
                      null = all (required for C4C create); always null for ERP
  layout            → JSON: sections[] → fields[] {path, widget, required,
                      readonly, prefill, default, help{en,ar}, cascade,
                      condition{field, op: eq|ne|in|filled, value},
                      columns[] (arrays), min_rows, max_rows, unique[]}
                      — validated against the template schema + entity schema
  pre_fill_fields   → JSON (validated against repoio-spec entity schema)
  applicable_workflows → [workflow ids + versions]   // user picks one
  match_check       → optional: run potential-match check on creation forms
  version, status   → draft | published | archived
}

reference_data_entry {
  id, list_code, value, label, sort_order
  domain            → same enum
  system            → sap_c4c | sap_erp | sqlserver | … (connection types)
}

role_domain_grant { role_id, domain }   // configuration, not code
```

## Flow: template → request → workflow → (optional) write-back

The template is the front door of the governed chain (§2.6 of the root
README). User journey:

1. User opens **New request** (Dashboard / Inbox) → Templates catalog,
   role-filtered server-side, grouped by domain.
2. Selecting a template opens the request form — pre-filled, fields
   validated against the `repoio-spec` entity schema, reference-list
   fields as dropdowns filtered by (domain, template's target system).
3. For creation templates with `match_check` enabled, the form runs a
   potential-match check against existing golden records; the user
   confirms "not a duplicate" or links the request to the existing
   record.
4. At submission the user picks one of the applicable published
   workflows → ChangeRequest created, with template id+version and
   workflow id+version recorded in the audit trail.
5. Approvers act from their Inbox (approve / reject with comment).
6. Only a workflow containing a Write-back Task writes back to C4C/ERP
   (§2.4 of ARCHITECTURE.md).

The template itself never executes anything.

Full UX sequencing for this journey (J3) and every other console
journey: `docs/user-journey.md`.

## Verification (must pass before "done")

- A user whose role grants only `customer` gets an **empty result from
  the templates API** for other domains — verified with a direct API
  call, not just the UI.
- Creating a template with two domains (or a domain outside the enum) is
  rejected by the API.
- Request form: a C4C template's form shows only (domain, C4C) reference
  entries and an ERP template's only (domain, ERP) — verified at the API
  level with both parameters.
- Duplicate check: names compared within the template's account type
  only; phone, tax number and national ID across the whole domain.
- A user without the template-authoring role cannot create or publish
  templates; approve is a different action than author.
- Published template edits create version N+1; version N remains
  retrievable and audited.
- A request created from a template records the template id+version and
  the user-chosen workflow id+version in its audit trail.
- With `match_check` enabled, the form surfaces potential matches
  against existing golden records; creating a new record while a
  flagged match is unresolved is rejected or routed to review —
  verified at the API level.

## Common pitfalls

- Client-side filtering of reference lists (the API must do it — full
  lists must never reach the browser).
- A second domain enum drifting in the UI or a config file.
- Hard-binding one workflow into the template "for convenience".
- Treating the Templates catalog page as the security boundary instead of
  the API.
- Letting template pre-fill fields drift from the `repoio-spec` schemas.
- Silently creating a new record when a potential match was flagged but
  not resolved.
