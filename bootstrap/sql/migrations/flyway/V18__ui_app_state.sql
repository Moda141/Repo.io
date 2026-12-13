-- Opaque console links (ADR-0032, openspec/changes/opaque-console-links): a link shows the page and a random key; the
-- page's parameters (record IDs, filters, search text) are kept here under that key. UI parameters only, never
-- record values; a key is not a permission (every API call the page makes is authorised as usual).
CREATE TABLE ui_app_state (
  key           TEXT PRIMARY KEY CHECK (key ~ '^[A-Z2-7]{26}$'),   -- 128 random bits, base32
  hash          TEXT NOT NULL CHECK (length(hash) <= 2048),        -- the console's internal route, page and parameters
  created_by    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ,                                       -- 90 days after the last use; null: lives with item_ref
  item_ref      TEXT                                               -- a link the platform sends: the item it points to
);
CREATE INDEX ui_app_state_user_hash ON ui_app_state (created_by, hash);
CREATE INDEX ui_app_state_expires ON ui_app_state (expires_at) WHERE expires_at IS NOT NULL;
