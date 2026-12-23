-- Held records corrected by a steward and run again (openspec/changes/held-record-correction).
-- source_value: what the source had when the correction was applied (null until then); once the source sends something
-- else, the correction is no longer used.
CREATE TABLE held_correction (
  domain       TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  source_key   TEXT NOT NULL,
  attribute    TEXT NOT NULL,
  value        TEXT NOT NULL CHECK (length(value) BETWEEN 1 AND 500),
  source_value TEXT,
  applied      BOOLEAN NOT NULL DEFAULT false,
  reason       TEXT NOT NULL,
  actor_id     UUID NOT NULL REFERENCES app_user(id),
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (domain, source_key, attribute)
);
ALTER TABLE steward_action DROP CONSTRAINT steward_action_check;
ALTER TABLE steward_action ADD CONSTRAINT steward_action_check CHECK (
  (kind = 'pair' AND action IN ('confirm', 'reject'))
  OR (kind = 'quarantine' AND action IN ('release', 'discard', 'correct', 'reprocess')));
