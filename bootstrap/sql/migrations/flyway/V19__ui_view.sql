-- Saved list views (openspec/changes/saved-list-views): a user's named filter states for a console list page.
-- UI parameters only, never record values; private to their owner; what a view shows is authorised by the page's calls.
CREATE TABLE ui_view (
  id          UUID PRIMARY KEY,
  owner       TEXT NOT NULL,
  page        TEXT NOT NULL CHECK (page ~ '^[a-z][a-zA-Z0-9.-]{0,63}$'),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  state       JSONB NOT NULL CHECK (jsonb_typeof(state) = 'object' AND length(state::text) <= 16384),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner, page, name)
);
