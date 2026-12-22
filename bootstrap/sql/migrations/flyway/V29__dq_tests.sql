-- Data quality tests the Data Stewards write (openspec/changes/data-quality-tests-m3): what a test checks, its versions
-- (a published one runs until the next is approved), the runs that measure them and their results. Counts and keys only:
-- no value of a record is kept here.
CREATE TABLE dq_test (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domain        TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  level         TEXT NOT NULL CHECK (level IN ('repository', 'source')),
  source_system TEXT,
  column_name   TEXT NOT NULL DEFAULT '',  -- empty: the whole table
  check_type    TEXT NOT NULL CHECK (check_type IN ('notNull', 'requiredWhen', 'rowCount', 'unique', 'inList', 'pattern', 'length',
                                                    'range', 'notFuture', 'fresh')),
  live_version  INTEGER,  -- null: never approved
  paused        BOOLEAN NOT NULL DEFAULT false,
  created_by    TEXT NOT NULL REFERENCES app_user(username),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((level = 'source') = (source_system IS NOT NULL)),
  CHECK ((column_name = '') = (check_type IN ('rowCount', 'fresh')))
);
CREATE TABLE dq_test_version (
  test       BIGINT NOT NULL REFERENCES dq_test(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  name_ar    TEXT NOT NULL,
  name_en    TEXT NOT NULL,
  params     JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(params) = 'object'),
  threshold  NUMERIC(4, 1) NOT NULL CHECK (threshold BETWEEN 50 AND 100),
  severity   TEXT NOT NULL CHECK (severity IN ('quarantine', 'flag', 'warn')),
  reason     TEXT,  -- why the threshold is below the platform's
  status     TEXT NOT NULL CHECK (status IN ('draft', 'inReview', 'approved', 'superseded')),
  author     TEXT NOT NULL REFERENCES app_user(username),
  approver   TEXT REFERENCES app_user(username),  -- null when no approval was needed
  note       TEXT,  -- why it was sent back
  revision   INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (test, version),
  CHECK (approver IS NULL OR approver <> author)
);
-- one version at a time is being written or waits for approval
CREATE UNIQUE INDEX dq_test_open_idx ON dq_test_version(test) WHERE status IN ('draft', 'inReview');
CREATE TABLE dq_run (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domain       TEXT NOT NULL,
  tests        BIGINT[],  -- null: every live test of the domain
  kind         TEXT NOT NULL CHECK (kind IN ('scheduled', 'manual', 'activated')),
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  requested_by TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  error        TEXT
);
CREATE INDEX dq_run_open_idx ON dq_run(requested_at) WHERE status IN ('queued', 'running');
CREATE INDEX dq_run_day_idx ON dq_run(domain, requested_at) WHERE kind = 'scheduled';
CREATE TABLE dq_result (
  test         BIGINT NOT NULL REFERENCES dq_test(id) ON DELETE CASCADE,
  run          BIGINT NOT NULL REFERENCES dq_run(id) ON DELETE CASCADE,
  version      INTEGER NOT NULL,
  checked      BIGINT NOT NULL DEFAULT 0,
  failed       BIGINT NOT NULL DEFAULT 0,
  pass_rate    NUMERIC(6, 3),  -- null: nothing to check, or the test could not run
  failing_keys TEXT[] NOT NULL DEFAULT '{}',  -- a few source keys, never values
  error        TEXT,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (test, run)
);
CREATE INDEX dq_result_at_idx ON dq_result(test, at DESC);
ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection', 'source', 'system', 'refdata', 'template', 'announcement', 'feed', 'dqtest'));
