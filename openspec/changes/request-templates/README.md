# Request templates authored on the platform (M4)

Implements ADR-0015 on the user's own configuration. Mohamed, 2026-12-22: "I will start the tool empty and go end to end
from pulling the data to creating a template, so remove every template that is there; nothing ships but the approval
workflows we agreed."

## What changes

- **Nothing ships.** The create / change / deactivate templates the console made from each domain are gone. The catalog is
  empty, and says so, until a steward publishes a template.
- **Fields come from the published model** of the domain's repository (ADR-0028), under its own attribute names. Before
  this, a request was checked against the fixed domain schema, so a request for a repository whose owners defined other
  attributes was refused (it asked for sales areas the model does not have).
- A list field is bound to a **reference list** that serves the template's domain and system (`reference-data`).
- Life of a version: draft → in review → approved → published. The reviewer is a steward other than the author. A
  published version never changes; an edit opens the next version. Archiving hides a template from new requests.
- A request names its template and version. The server checks it against that version: only its fields, the required ones
  filled, conditions, lists and formats; custom fields are kept with the request and never written to the golden record.
- **Duplicate check** on the server, on the fields the author chose: identifiers across the domain, the name as mastering
  normalises it. A create that matches a record is refused until the requester says why it is not a duplicate; the
  sentence is kept with the request for the approver.

## In this slice

Types create, change and status (deactivate). *Sensitive data* and *link records* need attachments and the relationship
catalog; the API refuses them and the studio does not offer them until those land.

## Contract

`GET/POST /api/v1/request-templates`, `GET …/{id}`, `PUT/POST/DELETE …/{id}/draft`, `POST …/{id}/submit|approve|reject|
publish|archive`, `POST …/{id}/check` (a requester's values against the published version: errors and possible duplicates).
Requesters receive published versions only.

## Acceptance

- A new installation answers an empty list. A template saved with a field the model does not have, without a field the
  model requires, or with a list that does not serve its system is refused on submit, naming the field.
- The author cannot approve; a published version cannot be edited; a requester never receives a draft.
- A request with a value outside its list, a missing required field or a field not on the template is refused.
- An approved create reaches the golden record under the model's attribute names (`scripts/e2e-trial.sh`).

## Console (built with this change)

- `util/templatesLive.js` is the only place that calls the registry; `util/templateLife.js` holds the steps of a version's
  life; the studio, the list, the catalog and the request form show what the registry answers.
- The studio's fields are the attributes of the domain's published model. An attribute or a request field may be bound to a
  reference list that serves the domain and the target system. Attachments, tables and a custom field in the duplicate
  check are not offered until their backends exist.
- `POST /{id}/check` checks a filled form against the published version; with `draft=true` a steward tests the version
  being written.
- A read-only field fixes its default: a request may not send another value, and a change template shows the record's own.
- `scripts/e2e-trial.sh` step 27 runs the whole journey and times the duplicate check on 500,000 records.
