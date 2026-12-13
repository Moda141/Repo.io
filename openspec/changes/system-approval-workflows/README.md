# Change: system-approval-workflows

Author: Mohamed · Status: **approved 2026-12-12** (not started) · Milestone: M7 (workflow capability)

## Why

Many changes in Repo.io need an approval and have nothing to do with customer requests or a domain's change
requests: a repository's model and its match rules, survivorship, the ontology, reference lists, request templates,
data-quality rules … Today each has (or plans) its own approval rule in its own place. The product owner wants one
way for all of them (2026-12-12): a **default workflow that ships with the tool**, is listed with the other workflows,
cannot be edited, and sends each approval to the reviewer set on the object itself, in the console and by e-mail.

## What changes

### 1. System workflows

- The tool ships one system workflow per kind of governed change (list below). They exist from the first start,
  appear in **Workflows** with a "System" tag, and open read-only: they cannot be edited, deleted, unpublished or
  replaced. They run on Flowable like every workflow (ADR-0002); scripts never run in them.
- Each has the same shape: **submitted → review by the object's reviewer → approved (the change takes effect) or
  rejected with a comment (the change stays a draft)**. **Model versions take two levels** (decided 2026-12-12): the
  repository's model reviewer, then its second approver, both set on the repository; every other kind takes one. The submitter never approves their own change (segregation of
  duties, ADR-0022). Every step is in the audit trail.

### 2. The reviewer is set on the object

- An admin sets the reviewer **on the thing itself**: the ontology's reviewer, each repository's model reviewer, each
  reference list's owner and backup approver (ADR-0017), the template approver … A reviewer is a user or a team
  (ADR-0009). With no reviewer set, the admins review.
- Changing a reviewer is an admin action, audited; it applies to submissions after the change.

### 3. The approval reaches the reviewer

- On submission the reviewer gets a task in the console's **Inbox** with what changed and a link to the review; the
  submitter is notified of the decision the same way. E-mail (corporate SMTP relay) is added later (2026-12-12).
- The review screen shows the change as a diff against the published version (model attributes and rules, ontology
  classes and relations, list values …), never a free-text summary.

### Kinds of change covered

| Change | Reviewer set on | Takes effect on approval |
|---|---|---|
| Model version of a repository (attributes and their definitions, match rules, segments, stopwords, thresholds) | the repository | published; the stream re-keys |
| Survivorship rules | the repository | published |
| Ontology changes (classes and their definitions, relations, SHACL shapes) | the ontology | published to the graph (ADR-0023) |
| Reference list values and hierarchies | the list (owner, backup approver; ADR-0017) | approved values usable |
| Request templates | the template's domain | published version N+1 (ADR-0015) |
| Data-quality rules | the repository | active in the stream |
| Relationship types | the relationship catalog | usable in the Relationship builder |
| Workflow definitions (user-made) | the workflow's domain | published |
| Record attachments — images and documents on a customer, product, vendor or employee record: add, replace, remove | the repository | attached to the golden record (a removed one is kept in history, never deleted) |
| Access to restricted data — a time-limited request to see a repository's restricted attributes and attachments | the repository (its data owner) | opened for the approved time, then closed on its own |

### 4. Record attachments (added 2026-12-13)

- Images and documents (a national ID image, a contract, a product photo) belong to a golden record of any of the four
  domains. Files live in the object store (SeaweedFS on the trial VM, Azure Blob in production) under a random key —
  never in Postgres or in Iceberg rows; the control plane keeps their metadata (record, type, name, size, checksum,
  sensitivity, status, version).
- The document type comes from a reference list (ADR-0015 §1d); the repository's owners mark which types are
  restricted (a national ID image is), and a restricted attachment is masked like a restricted attribute (ADR-0022).
- Add, replace and remove go through the system workflow: the file is held as pending until approved; a rejected one is
  deleted with its comment kept; a removed one stays in the record's history, readable by those with access.
- Limits: allowed types (images, PDF), size per the platform setting (10 MB proposed, as ADR-0003), a malware scan
  before review; files are served through the service with the caller's permissions, never by a public link.

### 5. Access to restricted data (added 2026-12-13)

- A user without access to a repository's restricted attributes asks for it from the masked value: which repository,
  the attributes (or all restricted ones, attachments included), a reason, and the time needed.
- The repository's data owner approves or rejects; the requester never approves their own request. Approved access
  opens for the approved time (24 hours by default; the admin sets the maximum), then closes on its own; the owner or
  an admin can close it earlier.
- While open, the values are unmasked on the server for that user only (ADR-0022); every view of a restricted value
  is audited with the request it was opened under.
- AI agents never get this: MCP responses keep tokens for personal data whatever the user's access (ADR-0025).

## Out of scope

Customer and domain change requests keep their own, user-designed workflows; system workflows never write to master
data or to C4C / ERP.

## Acceptance

- The system workflows are listed in Workflows on a new install, open read-only, and the API refuses to change them.
- A submitted model version creates an Inbox task and an e-mail for the repository's reviewer; approving publishes it,
  rejecting keeps it a draft with the comment; the submitter cannot approve; all of it audited.
- With no reviewer set, the admins receive the task.
- An attachment added to a customer is pending until approved, then shown on the golden record; a restricted one is
  masked for users without access.
- A restricted-access request, once approved, unmasks the values for that user only and closes on its own at the end
  of its time; each view is in the audit trail.

## Decisions (Mohamed, 2026-12-12)

1. One reviewer per kind of change, except model versions: two levels (model reviewer, then second approver).
3. (2026-12-13) Two kinds added: record attachments (images and documents on customer, product, vendor and employee
   records) and time-limited access to restricted data.
2. The list of kinds is confirmed. There is no separate glossary (ADR-0023, amended 2026-12-12): definitions are
   approved with the model version and with the ontology.
