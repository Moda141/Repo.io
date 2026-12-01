-- Why a run failed, as the pull or upload saw it (openspec/changes/raw-before-repository): Data jobs shows it.
ALTER TABLE ingest_batch ADD COLUMN error TEXT;
