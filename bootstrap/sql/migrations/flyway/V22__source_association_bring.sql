-- The other table's columns a link brings to its first table (openspec/changes/source-table-model-view §6): an array of
-- column names; null on a link saved before this, which brings the default set. Raw data is not changed by it.
ALTER TABLE source_association ADD COLUMN bring JSONB
  CHECK (bring IS NULL OR (jsonb_typeof(bring) = 'array' AND jsonb_array_length(bring) <= 50));
