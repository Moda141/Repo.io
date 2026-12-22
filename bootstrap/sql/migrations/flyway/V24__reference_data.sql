-- Reference data (ADR-0017, openspec/changes/reference-data): lists, their values with parents and codes per system, and
-- the batches of proposed changes a list's owner decides.
CREATE TABLE ref_list (
  code        TEXT PRIMARY KEY CHECK (code ~ '^[A-Z][A-Z0-9_]{1,23}$'),
  name_ar     TEXT NOT NULL,
  name_en     TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('flat', 'parent', 'levels')),
  parent_list TEXT REFERENCES ref_list(code),
  levels      JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(levels) = 'array'),  -- [{ar, en}], 2 to 5
  leaves_only BOOLEAN NOT NULL DEFAULT false,
  origin      TEXT NOT NULL DEFAULT 'upload' CHECK (origin IN ('upload', 'source')),
  owner       TEXT NOT NULL REFERENCES app_user(username),
  backup      TEXT NOT NULL REFERENCES app_user(username),
  version     INTEGER NOT NULL DEFAULT 0,  -- grows with every approved batch
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'parent') = (parent_list IS NOT NULL)),
  CHECK (owner <> backup)
);
CREATE TABLE ref_list_scope (
  list   TEXT NOT NULL REFERENCES ref_list(code) ON DELETE CASCADE,
  domain TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  system TEXT NOT NULL CHECK (system ~ '^[a-z][a-z0-9_]{1,19}$'),
  PRIMARY KEY (list, domain, system)
);
-- Approved values only; a proposal lives in ref_change until it is decided. Never deleted while the list exists.
CREATE TABLE ref_value (
  list    TEXT NOT NULL REFERENCES ref_list(code) ON DELETE CASCADE,
  code    TEXT NOT NULL CHECK (length(code) BETWEEN 1 AND 40),
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  level   INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  systems TEXT[],  -- null: every system of the list
  retired BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (list, code)
);
CREATE TABLE ref_value_code (
  list        TEXT NOT NULL,
  code        TEXT NOT NULL,
  system      TEXT NOT NULL,
  system_code TEXT NOT NULL,
  PRIMARY KEY (list, code, system),
  UNIQUE (list, system, system_code),
  FOREIGN KEY (list, code) REFERENCES ref_value(list, code) ON DELETE CASCADE
);
CREATE TABLE ref_value_parent (
  list        TEXT NOT NULL,
  code        TEXT NOT NULL,
  parent_list TEXT NOT NULL,
  parent_code TEXT NOT NULL,
  PRIMARY KEY (list, code, parent_code),
  FOREIGN KEY (list, code) REFERENCES ref_value(list, code) ON DELETE CASCADE,
  FOREIGN KEY (parent_list, parent_code) REFERENCES ref_value(list, code) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX ref_value_parent_idx ON ref_value_parent(parent_list, parent_code);
CREATE TABLE ref_batch (
  id          UUID PRIMARY KEY,
  list        TEXT NOT NULL REFERENCES ref_list(code) ON DELETE CASCADE,
  source      TEXT NOT NULL CHECK (source IN ('upload', 'retire')),
  file_name   TEXT,
  status      TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'rejected')),
  proposed_by TEXT NOT NULL REFERENCES app_user(username),
  proposed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by  TEXT REFERENCES app_user(username),
  decided_at  TIMESTAMPTZ,
  note        TEXT,
  CHECK (decided_by IS NULL OR decided_by <> proposed_by)
);
-- One batch waits per list: a second file is checked against what the first one leaves
CREATE UNIQUE INDEX ref_batch_one_open ON ref_batch(list) WHERE status = 'proposed';
CREATE TABLE ref_change (
  batch  UUID NOT NULL REFERENCES ref_batch(id) ON DELETE CASCADE,
  code   TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('new', 'changed', 'retire')),
  value  JSONB NOT NULL,
  PRIMARY KEY (batch, code)
);

ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection', 'source', 'system', 'refdata'));
