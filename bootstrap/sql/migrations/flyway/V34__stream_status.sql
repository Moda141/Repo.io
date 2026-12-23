-- The mastering job reports its queries (openspec/changes/stream-status). Written by the stream, read by the console.
CREATE TABLE stream_status (
  domain      TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  part        TEXT NOT NULL CHECK (part IN ('ingest', 'master')),
  started_at  TIMESTAMPTZ NOT NULL,
  beat_at     TIMESTAMPTZ NOT NULL,
  busy        BOOLEAN NOT NULL DEFAULT false,   -- a batch is running now
  batch_at    TIMESTAMPTZ,                      -- the last batch with records
  records     BIGINT,                           -- in that batch
  rate        DOUBLE PRECISION,                 -- records per second of that batch
  looked_at   TIMESTAMPTZ,                      -- when the query last looked at Kafka
  waiting     BIGINT NOT NULL DEFAULT 0,        -- records it had not read then
  error       TEXT,                             -- the class of the error the job ended on, not its text
  error_at    TIMESTAMPTZ,
  PRIMARY KEY (domain, part)
);
CREATE TABLE stream_waiting (
  domain  TEXT NOT NULL,
  at      TIMESTAMPTZ NOT NULL,                 -- the start of the 5 minutes
  waiting BIGINT NOT NULL,                      -- the most waiting in them
  PRIMARY KEY (domain, at)
);
