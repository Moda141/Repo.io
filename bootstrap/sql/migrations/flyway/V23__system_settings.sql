-- System configuration (openspec/changes/system-settings): one JSON object per section. Never a secret.
CREATE TABLE system_setting (
  section    TEXT PRIMARY KEY CHECK (section IN ('session', 'backup')),
  value      JSONB NOT NULL CHECK (jsonb_typeof(value) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL
);

-- What the backup service last did, written by it after each check (one row per kind of copy).
CREATE TABLE backup_status (
  kind       TEXT PRIMARY KEY CHECK (kind IN ('database', 'lakehouse')),
  last_at    TIMESTAMPTZ,
  copies     INTEGER NOT NULL DEFAULT 0,
  size_kb    BIGINT,
  free_kb    BIGINT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Locking a user is an event of their history
ALTER TABLE auth_event DROP CONSTRAINT IF EXISTS auth_event_event_check;
ALTER TABLE auth_event ADD CONSTRAINT auth_event_event_check
  CHECK (event IN ('signin', 'signout', 'password_change', 'password_reset', 'bootstrap', 'import', 'create', 'roles', 'lock', 'unlock'));

-- A changed setting is a line of the audit log
ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection', 'source', 'system'));
