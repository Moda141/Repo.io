-- A pull's delta window lives with its run in the control plane, not in Airflow Variables: Airflow encrypts Variables
-- with a Fernet key that a recreated container could not read, and the next run then read every account again.
-- pull_since: the change time this run reads from; pull_skip: accounts already read (an interrupted run continues).
ALTER TABLE ingest_batch ADD COLUMN pull_since TIMESTAMPTZ;
ALTER TABLE ingest_batch ADD COLUMN pull_skip INTEGER;
CREATE INDEX ingest_batch_pull_idx ON ingest_batch (domain, source_system, channel, submitted_at DESC);
