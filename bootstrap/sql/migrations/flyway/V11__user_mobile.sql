-- p1-trial: a user's mobile number (optional), from the users template or the Create user form.
ALTER TABLE app_user ADD COLUMN mobile TEXT;

-- A user's history (User management → user → History) reads auth_event: account creation from the form and role
-- changes are recorded there too.
ALTER TABLE auth_event DROP CONSTRAINT IF EXISTS auth_event_event_check;
ALTER TABLE auth_event ADD CONSTRAINT auth_event_event_check
  CHECK (event IN ('signin', 'signout', 'password_change', 'password_reset', 'bootstrap', 'import', 'create', 'roles'));
