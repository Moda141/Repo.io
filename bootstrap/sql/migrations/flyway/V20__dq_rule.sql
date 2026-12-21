-- The data-quality rules each domain's stream applies (openspec/changes/match-rules-in-model §5, quarantine detail):
-- written by the stream whenever it takes a published model, so the console names what a held record failed — the
-- column(s) a rule reads, what it expects and whether it holds or flags — from the rules actually applied, one source.
CREATE TABLE dq_rule (
  domain        TEXT NOT NULL,
  rule_id       TEXT NOT NULL,
  column_name   TEXT NOT NULL,
  kind          TEXT NOT NULL,
  severity      TEXT NOT NULL CHECK (severity IN ('hold', 'flag')),
  columns       TEXT[] NOT NULL DEFAULT '{}',
  expected      TEXT,
  model_version TEXT,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (domain, rule_id)
);
