-- Announcements, posts, comments, likes and mentions (openspec/changes/feeds-announcements). Awareness, never authority.
CREATE TABLE announcement (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type           TEXT NOT NULL CHECK (type IN ('info', 'maintenance', 'release')),
  title_en       TEXT NOT NULL CHECK (length(title_en) BETWEEN 1 AND 120),
  title_ar       TEXT NOT NULL CHECK (length(title_ar) BETWEEN 1 AND 120),
  body_en        TEXT NOT NULL DEFAULT '' CHECK (length(body_en) <= 400),
  body_ar        TEXT NOT NULL DEFAULT '' CHECK (length(body_ar) <= 400),
  audience_role  TEXT CHECK (audience_role IN ('ADMIN', 'STEWARD', 'REQUESTER')),  -- null: everyone
  from_at        TIMESTAMPTZ,
  until_at       TIMESTAMPTZ,
  pinned         BOOLEAN NOT NULL DEFAULT false,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'retired')),
  author         TEXT NOT NULL REFERENCES app_user(username),
  revision       INTEGER NOT NULL DEFAULT 1,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (until_at IS NULL OR from_at IS NULL OR until_at > from_at),
  CHECK (status = 'draft' OR from_at IS NOT NULL)
);

CREATE TABLE feed_post (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domain     TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  author_id  UUID NOT NULL REFERENCES app_user(id),
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX feed_post_at ON feed_post(at);
-- item: the key of a post or of an event of the stream, e.g. post:12, request:340
CREATE TABLE feed_comment (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item       TEXT NOT NULL CHECK (length(item) <= 200),
  author_id  UUID NOT NULL REFERENCES app_user(id),
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX feed_comment_item ON feed_comment(item, id);
CREATE INDEX feed_comment_at ON feed_comment(at);
CREATE TABLE feed_like (
  item    TEXT NOT NULL CHECK (length(item) <= 200),
  user_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item, user_id)
);
CREATE TABLE feed_mention (
  item       TEXT NOT NULL,
  comment_id BIGINT REFERENCES feed_comment(id),  -- null: in the post itself
  user_id    UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  by_id      UUID NOT NULL REFERENCES app_user(id),
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX feed_mention_user ON feed_mention(user_id, at);
CREATE TABLE feed_preference (
  user_id    UUID PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  domains    TEXT[] NOT NULL DEFAULT '{}',
  records    TEXT[] NOT NULL DEFAULT '{}',
  saved      TEXT[] NOT NULL DEFAULT '{}',
  last_visit TIMESTAMPTZ
);
CREATE INDEX steward_action_at ON steward_action(at);

ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection', 'source', 'system', 'refdata', 'template', 'announcement', 'feed'));
