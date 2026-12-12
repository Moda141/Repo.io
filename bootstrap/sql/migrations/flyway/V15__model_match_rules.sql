-- How a model's records match, chosen by the repository's owners (openspec/changes/match-rules-in-model): match roles
-- per attribute and per segment, comparisons, separators and stopwords. Empty = the domain's configuration.
ALTER TABLE data_model ADD COLUMN match_rules JSONB NOT NULL DEFAULT '{}'::jsonb;
