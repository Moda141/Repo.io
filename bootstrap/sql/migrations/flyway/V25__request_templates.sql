-- Request templates (ADR-0015, openspec/changes/request-templates). None ships with the platform.
CREATE TABLE request_template (
  id         TEXT PRIMARY KEY CHECK (id ~ '^TPL_[A-Z0-9_]{3,40}$'),
  domain     TEXT NOT NULL CHECK (domain IN ('customer', 'vendor', 'product', 'employee')),
  type       TEXT NOT NULL CHECK (type IN ('create', 'change', 'status')),
  archived   BOOLEAN NOT NULL DEFAULT false,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE request_template_version (
  template    TEXT NOT NULL REFERENCES request_template(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version > 0),
  status      TEXT NOT NULL CHECK (status IN ('draft', 'inReview', 'approved', 'published', 'superseded')),
  body        JSONB NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  revision    INTEGER NOT NULL DEFAULT 1,  -- optimistic lock of a draft
  author      TEXT NOT NULL,
  approver    TEXT,
  note        TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (template, version),
  CHECK (approver IS NULL OR approver <> author)
);
CREATE UNIQUE INDEX request_template_one_published ON request_template_version(template) WHERE status = 'published';
CREATE UNIQUE INDEX request_template_one_open ON request_template_version(template) WHERE status IN ('draft', 'inReview', 'approved');

-- A published version is what past requests were made from: its content never changes
CREATE FUNCTION request_template_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('published', 'superseded') AND (TG_OP = 'DELETE' OR NEW.body IS DISTINCT FROM OLD.body) THEN
    RAISE EXCEPTION 'template % version % is published and cannot change', OLD.template, OLD.version;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER request_template_frozen BEFORE UPDATE OR DELETE ON request_template_version
  FOR EACH ROW EXECUTE FUNCTION request_template_frozen();

-- What a request was made from. A payload of a template holds the model's attribute names ('model'); one sent without a
-- template holds the domain contract's ('entity').
ALTER TABLE change_request ADD COLUMN template TEXT REFERENCES request_template(id),
  ADD COLUMN template_version INTEGER,
  ADD COLUMN custom JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN payload_form TEXT NOT NULL DEFAULT 'entity' CHECK (payload_form IN ('entity', 'model')),
  ADD COLUMN not_duplicate TEXT,
  ADD CHECK ((template IS NULL) = (template_version IS NULL)),
  ADD FOREIGN KEY (template, template_version) REFERENCES request_template_version(template, version);

ALTER TABLE config_event DROP CONSTRAINT IF EXISTS config_event_kind_check;
ALTER TABLE config_event ADD CONSTRAINT config_event_kind_check
  CHECK (kind IN ('repository', 'model', 'flow', 'job', 'connection', 'source', 'system', 'refdata', 'template'));
