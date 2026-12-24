# Change · One quick view of a person, everywhere

Status: **requested** by Mohamed in chat, 2026-12-24 ("the users' quick view should be in the whole tool"). Target: M4.

## Rules

1. Wherever the console names a person (owner, author, requester, approver, who changed or ran something, a comment, an
   announcement) hovering or clicking opens the same card as in User management, under the person's name in the page's
   language.
2. Everybody sees: name, job title, whether the person may sign in, e-mail, team, manager and roles. Administrators also see
   mobile, last sign-in, sign-in days and *Open details*.
3. Requesters see the same as stewards: the directory says who people are, so every signed-in user reads it (decided by
   Mohamed, 2026-12-24). The user list itself stays with the administrators.
4. A name two people share opens no card, as it cannot tell whom it means; a user name always does.
5. The platform's own account and names of people without an account stay plain text.

## Shape

`GET /api/v1/users/directory?all=true` adds e-mail, team, manager and `active`, with people who may no longer sign in.
`util/people` holds the people read once and again after a change; `control/PersonCard` is the only card.

## Acceptance

- Service test: a locked colleague is listed with `all=true` only, without mobile or lock reason.
- Browser test: an owner on a repository page and an actor in the audit log open the card.
