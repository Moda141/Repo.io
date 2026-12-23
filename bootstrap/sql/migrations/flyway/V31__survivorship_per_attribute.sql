-- Which source wins, per attribute and per group of attributes (openspec/changes/survivorship-per-attribute); an empty
-- value keeps the model's general order for all of them.
ALTER TABLE data_model ADD COLUMN survivorship JSONB NOT NULL DEFAULT '{}'::jsonb;
