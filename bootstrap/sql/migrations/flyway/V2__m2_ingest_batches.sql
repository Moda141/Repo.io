-- M2: push-ingest batches (openspec/changes/lakehouse-foundation). Control plane: who sent what, when, and which rows
-- were rejected. The records themselves go to Kafka raw.<entity> and the Iceberg raw tables, never here.

CREATE TABLE ingest_batch (
  id            UUID PRIMARY KEY,
  domain        TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'author', 'employee', 'store')),
  source_system TEXT NOT NULL,
  channel       TEXT NOT NULL CHECK (channel IN ('upload', 'records', 'pull')),
  file_name     TEXT,
  submitted_by  TEXT NOT NULL,
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_rows    INTEGER NOT NULL DEFAULT 0,
  accepted_rows INTEGER NOT NULL DEFAULT 0,
  rejected_rows INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL CHECK (status IN ('received', 'published', 'failed'))
);
CREATE INDEX ingest_batch_time_idx ON ingest_batch(submitted_at DESC);

CREATE TABLE ingest_batch_error (
  batch_id  UUID NOT NULL REFERENCES ingest_batch(id) ON DELETE CASCADE,
  line      INTEGER NOT NULL,
  source_id TEXT,
  field     TEXT,
  message   TEXT NOT NULL,
  message_ar TEXT NOT NULL
);
CREATE INDEX ingest_batch_error_idx ON ingest_batch_error(batch_id, line);

-- The platform's own actor for automatic transitions (e.g. an approved request applied to the golden record, M3).
-- It cannot sign in: its password hash is not a valid Argon2id string.
INSERT INTO app_user (id, username, display_name, display_name_ar, source, password_hash, must_change_password)
VALUES ('00000000-0000-0000-0000-00000000c0de', 'repoio-system', 'Repo.io', 'Repo.io', 'bootstrap', '!', FALSE);
