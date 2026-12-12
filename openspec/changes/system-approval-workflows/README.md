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

## Out of scope

Customer and domain change requests keep their own, user-designed workflows; system workflows never write to master
data or to C4C / ERP.

## Acceptance

- The system workflows are listed in Workflows on a new install, open read-only, and the API refuses to change them.
- A submitted model version creates an Inbox task and an e-mail for the repository's reviewer; approving publishes it,
  rejecting keeps it a draft with the comment; the submitter cannot approve; all of it audited.
- With no reviewer set, the admins receive the task.

## Decisions (Mohamed, 2026-12-12)

1. One reviewer per kind of change, except model versions: two levels (model reviewer, then second approver).
2. The list of kinds is confirmed. There is no separate glossary (ADR-0023, amended 2026-12-12): definitions are
   approved with the model version and with the ontology.
