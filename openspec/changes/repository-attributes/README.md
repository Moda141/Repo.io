# Change · Repository attributes: the people who own a repository define its attributes and their sensitivity

Author: Mohamed · Status: **approved 2026-11-30** (Mohamed: "موافق"); no sensitivity floor for now: the repository's
owner decides every level (ADR-0028, Consequences).
His words: "اللي معاه الـ access يضيف الـ repo هو اللي يقدر يضيف الـ attributes"; "اللي بيعمل repo هو اللي بيختار
الـ sensitivity". The decision is ADR-0028. Target: the M1/M3/M4 gaps found in the v0.5.2 trial.

## Problem (trial of v0.5.2)

1. **Attributes appear on their own.** A new model shows every attribute in the domain's contract catalogue
   (`repoio-stream/config/<domain>.yaml`, built from `repoio-spec`), and the user only switches them on or off. The
   user wants to build the list: start empty and add each attribute himself.
2. **Sensitivity is fixed in code.** The contract classifies national ID, tax number, phones and email, and the
   console keeps its own copy of that list in `util/sensitive.js`. The person who creates a repository should
   decide which of its attributes are sensitive.

## The journey after this change

```
create a repository → Attributes: empty → "Add attribute": name (EN / AR), technical name, type, sensitivity
→ one attribute is the name → model: required attributes, comparisons, thresholds, survivorship → publish
→ Data sync maps source fields to these attributes → golden records carry exactly these attributes, masked by the
sensitivity that was set
```

## Rules

1. **Attributes belong to the repository's model, and the model starts empty.** Nothing is added for the user.
   (Removed 2026-12-24: the owner types every attribute.) The domain's contract fields were offered as suggestions under "Add attribute", with their type and suggested
   sensitivity filled in. The user can pick a suggestion or type a new attribute, and changes either one before
   saving.
2. **Who:** the people who can create repositories in the domain (stewards and admins today; the repository's
   owner and the users and teams with access to it once M5 lands). The server checks this. Everyone else can read
   the attributes but cannot change them.
3. **An attribute** has:
   - a **technical name**: `snake_case`, unique in the repository, and fixed once a version with it is published;
   - **labels** in English and Arabic;
   - a **type**: `name`, `text`, `code`, `digits`, `phone`, `email`, `number`, `date` or `boolean`;
   - a **sensitivity** (below).

   The type decides how a value is standardised (the existing per-kind rules) and which comparisons and blocking
   keys it offers. Exactly one attribute has the type `name`, and the model cannot be published without it.
4. **Sensitivity has three levels:**
   - `none`;
   - `confidential`: values are masked except for people with access to the repository;
   - `restricted`: values are masked for everyone, and people with access reveal one value at a time, with a
     reason that is audited.

   There is also a **masking rule**, with a default by type: phone → phone, email → email, digits → last 4,
   anything else → full. The user can change it.
5. **Every change is versioned and audited.** Attributes and sensitivity are part of the model version. A
   published version does not change, so editing one creates the next draft, and publishing it is in the audit
   log (`config_event`). Lowering an attribute's sensitivity is shown in the publish confirmation and recorded with
   the previous level.
6. **Masking happens on the server, from the published model.** `repoio-service` masks golden-record responses
   (and Trino through OPA in production, ADR-0022), so the console never receives a value it is not allowed to
   see. The console's hard-coded list (`util/sensitive.js` `FIELDS`) is removed; the console reads each
   attribute's sensitivity from the model.
7. **The golden tables follow the model.** All value columns are already `STRING`. On publish, the job adds the
   new attributes as columns to the staged, quarantine and golden tables (Iceberg schema evolution, a metadata
   change only) and re-merges raw, as it does today. An attribute dropped from the model keeps its column but is
   no longer filled or shown. Columns are never deleted, so nothing is lost and the change log stays readable.
8. **The API contract for a repository comes from its model.**
   `GET /api/v1/repositories/{id}/schema` returns the JSON Schema of the published model: attributes, types,
   required attributes and `x-classification`. Golden-record responses validate against it. `repoio-spec` keeps
   the envelope (GoldenRecord, ChangeRequest, provenance and the domain enum) and the suggested attributes per
   domain. That amends CLAUDE.md rule 5 for repository attributes (ADR-0028).

## Out of this change

Request templates on user-defined attributes. Templates keep the contract fields until the template studio reads
the repository schema (ADR-0015 follow-up). Struct lists (sales areas, addresses) stay contract-defined.
Write-back of user-defined attributes to C4C is configured in the write-back flow (customer-production track 5).

## Acceptance

- A new repository's model has no attributes. Adding, editing and removing attributes works, and the name type is
  enforced at publish.
- A requester gets 403 from the attribute API. A steward can change attributes. Publish writes `config_event`
  with the sensitivity changes.
- After publish, the golden table has a column for each new attribute, and golden records carry exactly the
  model's attributes (the e2e journey).
- A `confidential` attribute comes back masked from the API for a user without repository access and in clear for
  one with access. This is checked at the API, not in the browser.
- `util/sensitive.js` has no hard-coded field list. The pages render masking from what the API returns.
- Arabic and English, RTL and LTR, on the Attributes tab.
