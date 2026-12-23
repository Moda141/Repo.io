# Reference data (M4, first slice)

Implements ADR-0017 (accepted 2026-11-23) for lists whose origin is an **Excel upload**. Mohamed, 2026-12-22: start M4 and go
on to M9. Reference data comes first: templates, their dropdowns and cascades, and the request form all read it.

## In this slice

- Create a list: names, domains, systems, owner and backup approver, kind (flat, under a parent list, levels up to five).
- Download its Excel template, filled with the list's present values; upload it; the per-row result before anything
  changes; accepted rows become one batch of proposed changes.
- The owner approves or rejects a batch, the backup when the owner proposed it; nobody approves their own. An approval
  publishes a new version. Values are retired, never deleted. A list nothing uses can be deleted.
- Forms read values filtered on the server by domain, system and parent; only approved, not retired values.

Next slices: source-system origin (values proposed from a source column), then the template studio reading the lists.

## Contract

| Call | Who |
|---|---|
| `GET /api/v1/refdata/lists?domain=&system=`, `GET …/lists/{code}`, `GET …/lists/{code}/values?domain=&system=&parent=&leavesOnly=` | signed in |
| `POST /api/v1/refdata/lists`, `DELETE …/lists/{code}` | STEWARD (delete: the owner) |
| `GET …/lists/{code}/template.xlsx`, `POST …/lists/{code}/upload?commit=` | STEWARD |
| `POST …/lists/{code}/batches/{id}/approve` and `/reject` | the owner, or the backup for the owner's own batch |
| `POST …/lists/{code}/values/{value}/retire` | proposed as a batch of one, approved the same way |

An administrator counts as a steward (ADR-0009, amendment 2026-12-23).

**2026-12-23 (Mohamed):** *Download template* and *Upload Excel* on the page of lists are always open: with no row selected
they ask which list, and with no list yet they say so and offer to create one. Every Excel template of the platform (lists,
users, role assignments) has one look (`api/TemplateSheet.java`, `util/xlsxTemplate.js`): required columns violet, optional
grey, text cells, lines and banding on filled rows, a drop-down where the choices are known, and a second sheet that says what
each column takes. Examples stand on that sheet, never among the rows that are read back.

`values` without a system is refused: a full list never reaches a form (CLAUDE rule 14).

## Tables (control plane, V24)

`ref_list`, `ref_list_scope` (domain, system), `ref_value`, `ref_value_code`, `ref_value_parent`, `ref_batch`,
`ref_change`, as ADR-0017 §5. Every decision is a `config_event`.

## Acceptance

- A cycle, an unknown or unapproved parent, a duplicate code, a level too deep and a missing name are each rejected with
  the row and the reason, and change nothing.
- A proposer approving their own batch is refused; an approved batch raises the version; the audit log holds both.
- A value valid in C4C only is absent from an ERP read, by a direct call.
- Retiring a value with active children is refused.
- The two pages work in Arabic and English at 1024 px and up, and their buttons leave `pages.json` `later`.
