-- Who reviews which possible duplicate (openspec/changes/pair-assignment). The pairs live in Iceberg (matched.<domain>_pairs);
-- owner: the first person given the pair, who keeps its SLA when it is handed on (ADR-0019).
CREATE TABLE pair_assignment (
  domain      TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  pair_id     TEXT NOT NULL,
  assignee    UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  owner       UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  note        TEXT CHECK (length(note) <= 500),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (domain, pair_id)
);
CREATE INDEX pair_assignment_assignee ON pair_assignment(assignee, assigned_at);
ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection', 'source', 'system', 'refdata', 'template', 'announcement', 'feed', 'dqtest', 'pair'));
