-- Model-driven mastering (openspec/changes/model-driven-mastering): the user creates repositories, models and source
-- mappings; nothing is pre-configured. Control plane only: the records stay in Kafka and Iceberg.

-- A model belongs to one repository and picks attributes from the domain's contract. Published versions are immutable.
CREATE TABLE data_model (
  id             UUID PRIMARY KEY,
  repository_id  UUID NOT NULL REFERENCES repository(id),
  domain         TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'author', 'employee', 'store')),
  name           TEXT NOT NULL,
  name_ar        TEXT,
  description    TEXT,
  version        INTEGER NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('draft', 'published', 'retired')),
  attributes     JSONB NOT NULL DEFAULT '[]',   -- ["name", "address.stateId", ...]
  required       JSONB NOT NULL DEFAULT '[]',   -- attributes held in quarantine when missing
  comparisons    JSONB NOT NULL DEFAULT '[]',   -- comparison columns switched on
  auto_merge     DOUBLE PRECISION NOT NULL DEFAULT 0.95,
  review         DOUBLE PRECISION NOT NULL DEFAULT 0.80,
  source_priority JSONB NOT NULL DEFAULT '[]',  -- ["c4c", "excel"]; stewards always first
  created_by     TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_by   TEXT,
  published_at   TIMESTAMPTZ,
  UNIQUE (repository_id, version)  -- thresholds are checked when a model is published (drafts may be incomplete)
);

ALTER TABLE repository ADD COLUMN model_id UUID REFERENCES data_model(id);
ALTER TABLE repository ADD COLUMN owner TEXT;
ALTER TABLE repository ADD COLUMN description TEXT;

-- Field names seen per domain and source system, with one sample value, so Data sync can offer them.
CREATE TABLE source_field (
  domain        TEXT NOT NULL,
  source_system TEXT NOT NULL,
  field         TEXT NOT NULL,
  sample        TEXT,
  seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (domain, source_system, field)
);

-- A Data sync flow: one source system into one repository, with its record key and attribute ← field mapping.
CREATE TABLE sync_flow (
  id            UUID PRIMARY KEY,
  repository_id UUID NOT NULL REFERENCES repository(id),
  domain        TEXT NOT NULL,
  name          TEXT NOT NULL,
  source_system TEXT NOT NULL,
  key_field     TEXT,
  mapping       JSONB NOT NULL DEFAULT '{}',    -- {"name": "Name", "address.stateId": "StateCode"}
  status        TEXT NOT NULL CHECK (status IN ('draft', 'deployed')),
  version       INTEGER NOT NULL DEFAULT 1,
  created_by    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deployed_at   TIMESTAMPTZ,
  UNIQUE (repository_id, source_system)
);

-- Data jobs: a pull run links to its orchestrator run.
ALTER TABLE ingest_batch ADD COLUMN run_url TEXT;
ALTER TABLE ingest_batch ADD COLUMN finished_at TIMESTAMPTZ;
ALTER TABLE ingest_batch DROP CONSTRAINT ingest_batch_status_check;
ALTER TABLE ingest_batch ADD CONSTRAINT ingest_batch_status_check CHECK (status IN ('received', 'running', 'published', 'failed'));

-- The platform starts empty: the repositories V1 and V3 created are removed where nothing refers to them.
DELETE FROM repository r
WHERE r.id IN ('7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e01', '7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e02',
               '7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e03', '7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e04',
               '7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e05', '7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e06')
  AND NOT EXISTS (SELECT 1 FROM change_request c WHERE c.repository_id = r.id);

-- Audit of configuration changes (repositories, models, flows): who changed what, when.
CREATE TABLE config_event (
  at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor  TEXT NOT NULL,
  kind   TEXT NOT NULL CHECK (kind IN ('repository', 'model', 'flow')),
  target TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX config_event_at_idx ON config_event(at DESC);
CREATE TRIGGER config_event_append_only BEFORE UPDATE OR DELETE ON config_event
  FOR EACH ROW EXECUTE FUNCTION repoio_append_only();
