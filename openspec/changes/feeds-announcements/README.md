# Announcements and Feeds (M4)

Status: built 2026-12-22, in the working order M4 → M9. Implements ARCHITECTURE.md §2.7 and ADR-0012 §1.

## Announcements

- An admin writes one in both languages, for everyone or one role, with a window (from, until) and optionally pinned.
  Draft → published (scheduled until its time comes) → retired; only a draft is deleted. An ended or retired one is
  duplicated, not changed. Every step is in the audit trail.
- `GET /api/v1/announcements` is the admin's list; `GET /api/v1/announcements/current` answers what the caller's audience
  has now or had in the last 90 days, filtered on the server. Home shows the newest live pinned one.
- An audience by domain waits for role → domain grants (M5): until then every user reaches every domain, so it would say
  something that is not true. The API refuses it.

## Feeds

- `GET /api/v1/feeds`: posts, change request steps, steward decisions on pairs and held records, and published models,
  templates and reference lists, of the last 90 days, newest first, 20 a page. Filters (domain, kind, words, important,
  following, saved) run on the server. A requester sees posts and their own requests; stewards see requests and decisions;
  stewards and admins see the set-up events.
- Posts (one domain, 2,000 characters), comments (1,000), likes and @mentions: stewards and admins write, everyone reads.
  Authors delete their own, admins any; a placeholder keeps the thread. The audit trail records who and when, not the text.
- What a person follows, saves and last read is stored per person.
- The tray also tells of comments on my posts and threads, mentions, and likes (one line per item).

## A decision to confirm

ARCHITECTURE.md §2.7 names an `activity` table filled by a projection. This reads the tables that already hold the events
instead, like the tray: nothing to keep in step and no second copy. If the read gets slow, the table can be added behind the
same API. Mohamed asked which is better (2026-12-22); recommended: the direct read. His answer is open.

**Decided (Mohamed, 2026-12-22):** field-level golden record changes show only for the records a person follows, never for
all of them (a load changes hundreds of thousands). To build next.

## Acceptance

- A scheduled or draft announcement reaches nobody; one for a role reaches that role only; the until time ends it.
- A requester never receives another person's request in the feed, by any filter.
- A post, its comment, mention and like reach the right trays; deleting leaves the placeholder.
