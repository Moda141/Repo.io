-- The first and last day a user may sign in, both included (openspec/changes/user-validity)
ALTER TABLE app_user ADD COLUMN valid_from DATE, ADD COLUMN valid_to DATE,
  ADD CONSTRAINT app_user_validity_check CHECK (valid_from <= valid_to);
ALTER TABLE auth_event DROP CONSTRAINT IF EXISTS auth_event_event_check;
ALTER TABLE auth_event ADD CONSTRAINT auth_event_event_check
  CHECK (event IN ('signin', 'signout', 'password_change', 'password_reset', 'bootstrap', 'import', 'create', 'roles', 'lock', 'unlock', 'validity'));
