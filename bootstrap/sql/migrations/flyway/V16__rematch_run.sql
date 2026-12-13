-- Re-matching a domain with a model version (openspec/changes/rematch-with-model): a preview masters every staged record
-- into shadow tables (lake.rematch.*) without touching the live ones; the model's owners apply it, or not.
CREATE TABLE rematch_run (
  id             UUID PRIMARY KEY,
  domain         TEXT NOT NULL,
  model_id       UUID NOT NULL REFERENCES data_model(id),
  status         TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancel_requested', 'cancelled',
                                                 'apply_requested', 'applying', 'applied', 'expired')),
  requested_by   TEXT NOT NULL,
  requested_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at     TIMESTAMPTZ,
  finished_at    TIMESTAMPTZ,
  total_records  BIGINT,
  done_records   BIGINT NOT NULL DEFAULT 0,
  summary        JSONB,              -- counts per segment and in total, samples by source key and master ID (no values)
  error          TEXT,
  applied_by     TEXT,
  applied_at     TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ         -- 7 days after the preview finished; the shadow tables go with it
);
-- One preview or apply at a time per domain
CREATE UNIQUE INDEX rematch_run_one_active ON rematch_run (domain)
  WHERE status IN ('queued', 'running', 'cancel_requested', 'apply_requested', 'applying');
CREATE INDEX rematch_run_domain_at ON rematch_run (domain, requested_at DESC);
