-- Repo.io control plane, M1 slice 1 (openspec/changes/entity-model-m1, ADR-0026).
-- Postgres holds metadata, workflow state and audit only. No golden-record tables here (CLAUDE.md rule 12):
-- golden rows live in Iceberg (M2/M3). Forward-only: never edit this file once applied; add V2, V3, ...

-- Append-only guard for audit tables: rows are inserted, never updated or deleted.
CREATE FUNCTION repoio_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;

-- Users and local accounts (ADR-0026). Passwords are Argon2id hashes, never the password.
CREATE TABLE app_user (
  id                   UUID PRIMARY KEY,
  username             TEXT NOT NULL UNIQUE CHECK (username = lower(username) AND length(username) BETWEEN 3 AND 254),
  email                TEXT UNIQUE,
  display_name         TEXT,
  display_name_ar      TEXT,
  employee_id          TEXT UNIQUE,
  job_title_en         TEXT,
  job_title_ar         TEXT,
  team_id              TEXT,
  manager_email        TEXT,
  source               TEXT NOT NULL CHECK (source IN ('bootstrap', 'import', 'manual')),
  password_hash        TEXT NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  active               BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sign_in_at      TIMESTAMPTZ
);

CREATE TABLE user_role (
  user_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  role    TEXT NOT NULL CHECK (role IN ('ADMIN', 'REQUESTER', 'STEWARD')),
  PRIMARY KEY (user_id, role)
);

-- Server-side sessions: only the SHA-256 of the cookie value is stored.
CREATE TABLE app_session (
  token_hash   TEXT PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX app_session_user_idx ON app_session(user_id);

-- Every sign-in attempt and password event; never the password.
CREATE TABLE auth_event (
  id             BIGSERIAL PRIMARY KEY,
  at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  username       TEXT NOT NULL,
  user_id        UUID,
  event          TEXT NOT NULL CHECK (event IN ('signin', 'signout', 'password_change', 'password_reset', 'bootstrap', 'import')),
  success        BOOLEAN NOT NULL,
  detail         TEXT,
  client_address TEXT
);
CREATE INDEX auth_event_username_idx ON auth_event(username, at);
CREATE TRIGGER auth_event_append_only BEFORE UPDATE OR DELETE ON auth_event
  FOR EACH ROW EXECUTE FUNCTION repoio_append_only();

-- Repository registry (ADR-0001). The domain list is closed: the Entity list in ARCHITECTURE.md §3.
CREATE TABLE repository (
  id              UUID PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE,
  domain          TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'author', 'employee', 'store')),
  display_name    TEXT,
  display_name_ar TEXT,
  id_prefix       TEXT,
  status          TEXT NOT NULL CHECK (status IN ('draft', 'active', 'archived')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Configuration, not sample data: the customer repository of slice 1.
INSERT INTO repository (id, name, domain, display_name, display_name_ar, id_prefix, status)
VALUES ('7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e01', 'customer-master', 'customer', 'Customer master', 'العملاء الرئيسي', 'GR-C', 'active');

-- Change requests. Request numbers CR-<year>-<number>: one sequence for all domains, never restarted or reused.
CREATE SEQUENCE cr_number_seq START WITH 1;

CREATE TABLE change_request (
  id            UUID PRIMARY KEY,
  cr_number     TEXT NOT NULL UNIQUE,
  type          TEXT NOT NULL CHECK (type IN ('Create', 'Change', 'Merge', 'Deactivate')),
  domain        TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'author', 'employee', 'store')),
  repository_id UUID NOT NULL REFERENCES repository(id),
  master_id     TEXT,
  base_version  BIGINT,
  payload       JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason        TEXT,
  priority      TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
  state         TEXT NOT NULL CHECK (state IN ('Draft', 'Submitted', 'In approval', 'Approved', 'Rejected', 'Withdrawn', 'Deployed')),
  requester_id  UUID NOT NULL REFERENCES app_user(id),
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((type IN ('Change', 'Deactivate')) = (master_id IS NOT NULL) OR type = 'Merge')
);
CREATE INDEX change_request_state_idx ON change_request(domain, state);
CREATE INDEX change_request_requester_idx ON change_request(requester_id);

CREATE TABLE change_request_event (
  id                BIGSERIAL PRIMARY KEY,
  change_request_id UUID NOT NULL REFERENCES change_request(id),
  at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id          UUID NOT NULL REFERENCES app_user(id),
  from_state        TEXT,
  to_state          TEXT NOT NULL,
  comment           TEXT
);
CREATE INDEX change_request_event_cr_idx ON change_request_event(change_request_id, id);
CREATE TRIGGER change_request_event_append_only BEFORE UPDATE OR DELETE ON change_request_event
  FOR EACH ROW EXECUTE FUNCTION repoio_append_only();
