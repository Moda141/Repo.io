# Comments on requests and the notification tray (M4)

Status: built 2026-12-22, in the working order M4 → M9 (Mohamed: "start from M4 to M9"). Implements ADR-0012 §2 and the
comments of the request page. Needed by the first end to end on an empty platform: lists, templates and requests each wait
for a second person, who must see it.

## What changes

1. **Comments** — `GET / POST /api/v1/changeRequests/{id}/comments`, for those who may open the request (its requester and
   the stewards). At most 2,000 characters. A comment is conversation: it never moves the request and is never edited.
2. **The tray** — `GET /api/v1/notifications` answers two groups:
   - *Needs you*: a submitted request a steward may decide, a reference list's changes waiting for its owner or backup, a
     template another steward wrote and sent for review, a template of yours that is approved and waits for publishing.
     Nobody is told to decide their own work. An item goes away when the work is done, by whoever did it.
   - *Conversations*: comments of others on requests you made, decided or commented on, and what became of your requests,
     templates and list changes, for 30 days.
   `POST /api/v1/notifications/read` marks one (`key`) or, without a key, everything until now as read.
3. The console's bell reads it at start, every minute while the page is visible, and when it opens.

## How

The tray is a read of the tables that already hold the work (`change_request`, its events and comments, `ref_batch`,
`request_template_version`), so there is no second event pipeline (CLAUDE.md rule 16) and nothing to keep in step. Only what a
person has read is stored. At most 50 items; e-mail comes later (decided 2026-12-12).

## Acceptance

- A requester's submitted request is in every other steward's tray and not in the requester's; approving it removes it there
  and tells the requester.
- A comment reaches the other people of the request and nobody else; a user without access gets 404.
- Marking as read survives a new session.
