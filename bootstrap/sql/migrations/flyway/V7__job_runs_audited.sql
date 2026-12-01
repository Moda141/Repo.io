-- Runs started from the console are audited (openspec/changes/console-run-now).
ALTER TABLE config_event DROP CONSTRAINT config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check CHECK (kind IN ('repository', 'model', 'flow', 'job'));
