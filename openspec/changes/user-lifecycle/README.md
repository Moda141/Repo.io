# Change · The cycle of a user, and a quick view

Status: **requested** by Mohamed in chat, 2026-12-24 ("fix the cycle of the users, and there should be a quick view").
Target: M4, row 36 (ADR-0009, ADR-0026). The screens are shown to him before they are deployed.

## What was wrong

1. The platform's own account (`repoio-system`, shown as "Repo.io") was listed as a person and could be opened, unlocked or
   given roles.
2. Roles could be given to one user at a time: *Assign role* on several users and roles from a file were hidden, waiting for
   their save. An end date asked for with a role was dropped without a word: the service has no end date for a role.
3. Every local account was listed twice, as an employee and as a user; sync settings, team roles and access reviews were on the
   page although nothing is behind them before M5.
4. A user could not be corrected after creation, and got a role only in a second place.
5. In English the list showed Arabic names; the department and team column was always empty.
6. No quick view: a click on a name went straight to the full dialog.
7. At a first sign-in the console opened behind the password dialog while the service refused every call: the menu stayed
   unfiltered (a steward saw Administration, 2026-12-24) and the pages kept the refused answers until a refresh.

## Rules

1. The platform's own account is never listed, and every call on it by id answers 404.
2. With local accounts there is one list: users. Employees, sync, default roles of org units, end dates of roles and access
   reviews show only when a directory is connected (M5).
3. The cycle: **create** (with roles, optional) → **waiting for the first sign-in** → **active** → **edit**, **roles**,
   **sign-in days**, **new temporary password** → **lock** / **unlock**. A user is never deleted: the audit log and requests
   keep their name; locking ends their access at once.
4. Employee ID and e-mail do not change: they identify the account. Names, job titles, mobile, team and manager do, checked as
   at creation, audited with the names of the fields that changed, never their values.
5. A message says "saved" only after the service has answered; when some of several users failed, it names them.
6. A click on a name opens a quick view: who, status, roles, team, manager, last sign-in, sign-in days; from there add a role,
   edit, or open the details. A click elsewhere on the row, or its arrow, opens the details.
7. Until a temporary password is changed nothing of the console opens. The menu shows Home alone until the service has said
   which pages are the user's; the address of a page that is not theirs leads Home with a message.

## Shape

`PUT /api/v1/users/{id}`; `auth_event.event` gains `profile` (V36).

## Acceptance

- Service tests: the system account is hidden and refused; a profile is changed, checked and audited; a steward is refused.
- Browser test: create with a role, quick view, assign a role to a selected user and find it after a reload.
