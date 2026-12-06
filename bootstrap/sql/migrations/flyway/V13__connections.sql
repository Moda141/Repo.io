-- ADR-0030: connections are created in the console. A row holds the non-secret settings and a reference into the
-- secret store (OpenBao on Local Docker and the trial VM, Azure Key Vault in production); never a user name,
-- password or token (CLAUDE.md rule 13).
CREATE TABLE connection (
  id                 UUID PRIMARY KEY,
  kind               TEXT NOT NULL CHECK (kind IN ('c4c')),
  domain             TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  name               TEXT NOT NULL,
  base_url           TEXT NOT NULL,
  page_size          INTEGER NOT NULL DEFAULT 1000 CHECK (page_size BETWEEN 10 AND 5000),
  secret_ref         TEXT NOT NULL,
  secret_updated_at  TIMESTAMPTZ,
  last_check_at      TIMESTAMPTZ,
  last_check_ok      BOOLEAN,
  last_check_detail  TEXT,
  last_check_by      TEXT,
  created_by         TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, domain)
);

ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection'));
