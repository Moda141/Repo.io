-- Comments on change requests, and what each user has read in the tray (openspec/changes/request-comments-notifications).
CREATE TABLE change_request_comment (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  change_request_id UUID NOT NULL REFERENCES change_request(id),
  author_id         UUID NOT NULL REFERENCES app_user(id),
  body              TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  at                TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX change_request_comment_request ON change_request_comment(change_request_id, id);
CREATE INDEX change_request_comment_at ON change_request_comment(at);
CREATE INDEX change_request_waiting ON change_request(updated_at) WHERE state = 'Submitted';
CREATE INDEX change_request_event_at ON change_request_event(at);

-- Everything until all_until is read; later items one by one
CREATE TABLE notification_read_all (
  user_id   UUID PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  all_until TIMESTAMPTZ NOT NULL
);
CREATE TABLE notification_read (
  user_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  key     TEXT NOT NULL CHECK (length(key) <= 200),
  at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
