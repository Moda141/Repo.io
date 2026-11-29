-- Steward decisions on the data plane's review queues (M3/M4): a possible duplicate pair confirmed or rejected, a
-- quarantined source record released or discarded. The decision is control-plane workflow state; the mastering job
-- (the one writer of golden tables, ADR-0020) applies it to Iceberg and records when and with what outcome.
CREATE TABLE steward_action (
  id          UUID PRIMARY KEY,
  domain      TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'author', 'employee', 'store')),
  kind        TEXT NOT NULL CHECK (kind IN ('pair', 'quarantine')),
  target      TEXT NOT NULL,
  action      TEXT NOT NULL CHECK ((kind = 'pair' AND action IN ('confirm', 'reject'))
                                 OR (kind = 'quarantine' AND action IN ('release', 'discard'))),
  comment     TEXT,
  actor_id    UUID NOT NULL REFERENCES app_user(id),
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  applied_at  TIMESTAMPTZ,
  outcome     TEXT
);
-- One decision per pair or quarantined record while it waits to be applied.
CREATE UNIQUE INDEX steward_action_pending_idx ON steward_action(domain, kind, target) WHERE applied_at IS NULL;
CREATE INDEX steward_action_queue_idx ON steward_action(applied_at, at);
