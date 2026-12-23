# Change · Validity dates of a user

Status: **approved** by Mohamed in chat, 2026-12-23 ("close M4, nothing missing"). Target: M4, row 36 (ADR-0009 §Validity).

## Rules

1. A user may have a first and a last day, both optional and both included, in Cairo's time.
2. Outside them the user cannot sign in, and a session already open ends with its next call. The sign-in page answers as for a
   wrong password: it never tells whether an account exists.
3. An administrator sets and clears the dates, not on their own account, and never so that no administrator without a
   last day is left. Every change is audited with the dates before and after.
4. A user outside their dates is not offered as an owner or assignee.

## Shape

`app_user.valid_from`, `valid_to` (V35). `PUT /api/v1/users/{id}/validity`.

## Acceptance

- Service tests: refused before the first and after the last day, on both days accepted; an open session ends; own account and
  the last administrator refused.
