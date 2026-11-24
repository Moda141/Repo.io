# ADR-0012 — Discussions in Feeds, and the notification tray

- Status: **accepted** (2026-11-22, Mohamed)
- Amends: ARCHITECTURE.md §2.7 (Activity feeds & announcements), journey J13,
  `docs/ui-pages.md` (Feeds page, Notification tray component),
  CLAUDE.md rule 16.
- Does not change: Feeds never writes master data, change requests,
  relationships or workflows; the audit log stays the forensic record;
  announcements keep their own lifecycle; serving is permission-filtered
  server-side by role→domain grants.

## Context

Feeds (ARCHITECTURE.md §2.7) was specified as a read-only stream: an `activity`
read-model over existing platform events, plus announcements. The owner
wants it to work like a team community page: stewards and data owners
should be able to post an update to a domain, comment on an event ("why
was this merged?"), react, and mention a colleague — and be told when
someone answers them. The top-bar notification tray (ui-pages G2) was
specified but not designed.

## Decision

### 1. Discussions are conversation, never authority

- New control-plane tables (Postgres, Flyway): `feed_post` (author,
  domain, text, optional object reference — record, pair, request,
  workflow — created, edited, deleted flag), `feed_comment` (post or
  activity event, author, text, created, deleted flag), `feed_reaction`
  (post / event / comment, user, kind `like`), `feed_mention` (comment or
  post → user). Retention follows System configuration → Data retention
  (feed).
- A post belongs to exactly one **domain channel**; it, its comments and
  reactions are visible only to users holding a grant on that domain
  (server-side). A comment on an activity event inherits the event's
  domain. A mention of a user without the grant does not notify them.
- Writing a post or comment needs the `feed.post` permission (granted to
  stewards, data owners and admins by default; a role can be read-only).
  Authors can edit or delete their own; admins can hide any (moderation,
  audited). Deleting keeps a "deleted" placeholder so threads stay
  readable.
- Text only (plain text with @mentions and links to console objects); no
  file attachments, no images — files belong in requests and records.
- Nothing posted changes master data, requests, relationships, workflows
  or match decisions. To act, a card links to the object's own page,
  where the governed action and its approval run.
- The audit log records post/comment create, edit, delete and moderation
  (who, when) but not the text; the feed is never evidence for a data
  decision — the change request and the audit trail are.

### 2. The notification tray (top bar bell)

- Personal, addressed, actionable: **Needs you** (an approval waiting
  for me, a match pair assigned to me, a write-back conflict on my
  request) and **Conversations** (a reply or comment on my post, a
  mention, reactions grouped per item). Announcements are not repeated
  in the tray.
- Served by `GET /notifications` (unread first, permission-filtered);
  `POST /notifications/read` marks one or all as read. The bell shows the
  unread count. An item opens its target (the request, the pair, or the
  post with its thread open); "Open Feeds" opens the stream.
- Notifications are produced by the same projection that feeds
  `activity` (no new event pipeline): CR transitions and assignments,
  match assignments, write-back conflicts, and the new feed comments,
  mentions and reactions.
- Email / Teams delivery of personal notifications is out of scope here
  (Alerts stay the operational channel).

## Consequences

- ARCHITECTURE.md §2.7 and J13 describe posts, comments, reactions, mentions and
  the tray; CLAUDE.md rule 16 allows discussions while keeping
  "awareness, never authority".
- New API in `repoio-spec`: `/feeds/posts`, `/feeds/{target}/comments`,
  `/feeds/{target}/reactions`, `/notifications` (M4 with the Feeds page).
- The prototype keeps posts, comments, likes and read state in the page
  session only (sample data in `model/feeds.json`).

## Open questions (business owner)

1. Should Viewers be able to comment, or read only?
2. Should a post be able to target all domains (a platform-wide post), or
   is that what announcements are for?
