# Change · Who reviews which possible duplicate

Status: **approved** by Mohamed in chat, 2026-12-23 ("close M4, nothing missing"). Target: M4, row 28.

- A steward takes open pairs (*Assign to me*, on a selection) or hands one to another active steward or administrator, with
  a note. Handing on keeps the first person as the owner of the SLA (ADR-0019); *Nobody* puts the pair back in the queue.
- The queue shows who has each pair, and is filtered on the server: mine, nobody's, or all. Counts follow the filter.
- The person a pair is given to sees it in the tray (*Needs you*); taking a pair oneself tells nobody. A decision ends the
  assignment, whoever takes it: an assignment routes work and locks nothing.
- It lives in the control plane (`pair_assignment`, V32) and changes no master data. Every assignment is in the audit log.
- `PUT /api/v1/stewardship/{domain}/pairs/assignments` (1 to 500 open pairs of one domain, all or none);
  `GET …/pairs?assigned=me|none|<username>`, each pair with `assignee` and `owner`.

**Not here:** *Auto-assign* (ADR-0013 §2). It needs each steward's capacity and out-of-office days, which come with the
delegation rules of ADR-0019 in M7; it is built there once, for pairs and for workflow tasks.

`StewardshipResource` is split in the same change (rule 18): `PairResource`, `QuarantineResource`, and the classes they share.
