-- Links between source tables (openspec/changes/source-table-model-view): what the data model view of a source table
-- draws. A source table is raw.<domain> of one source system. A link describes how two tables relate; it merges nothing.
CREATE TABLE source_association (
  id           UUID PRIMARY KEY,
  from_domain  TEXT NOT NULL,
  from_source  TEXT NOT NULL,
  to_domain    TEXT NOT NULL,
  to_source    TEXT NOT NULL,
  relation     TEXT NOT NULL CHECK (relation IN ('one_to_one', 'many_to_one', 'one_to_many')),
  pairs        JSONB NOT NULL CHECK (jsonb_typeof(pairs) = 'array' AND jsonb_array_length(pairs) BETWEEN 1 AND 5),
  created_by   TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by   TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((from_domain, from_source) <> (to_domain, to_source))
);
-- one link between two tables, whichever side it was drawn from: more columns go into its pairs
CREATE UNIQUE INDEX source_association_tables ON source_association (
  least(from_domain || '.' || from_source, to_domain || '.' || to_source),
  greatest(from_domain || '.' || from_source, to_domain || '.' || to_source));

ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection', 'source'));
