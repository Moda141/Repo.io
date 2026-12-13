-- Match weights learned from the data (openspec/changes/match-training): per comparison and level, m and u, and the
-- prior; saved on the draft they were trained for and published with it. Empty = the starting weights.
ALTER TABLE data_model ADD COLUMN match_weights JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE model_training (
  id            UUID PRIMARY KEY,
  domain        TEXT NOT NULL,
  model_id      UUID NOT NULL REFERENCES data_model(id),
  status        TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  requested_by  TEXT NOT NULL,
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ,
  records       BIGINT,             -- staged records the weights were learned on
  result        JSONB,              -- the weights and the quality on the stewards' decisions (no record values)
  error         TEXT
);
CREATE UNIQUE INDEX model_training_one_active ON model_training (domain) WHERE status IN ('queued', 'running');
CREATE INDEX model_training_model_at ON model_training (model_id, requested_at DESC);

-- An attribute list as matching reads it: names and types (labels and sensitivity do not change the weights)
CREATE FUNCTION repoio_typed_attributes(a JSONB) RETURNS JSONB LANGUAGE SQL IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('n', e->>'name', 't', e->>'type') ORDER BY e->>'name'), '[]'::jsonb)
  FROM jsonb_array_elements(coalesce(a, '[]'::jsonb)) e
$$;
