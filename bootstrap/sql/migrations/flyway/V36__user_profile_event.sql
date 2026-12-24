-- An administrator corrects a user's names, titles, mobile, team or manager (openspec/changes/user-lifecycle)
ALTER TABLE auth_event DROP CONSTRAINT IF EXISTS auth_event_event_check;
ALTER TABLE auth_event ADD CONSTRAINT auth_event_event_check
  CHECK (event IN ('signin', 'signout', 'password_change', 'password_reset', 'bootstrap', 'import', 'create', 'roles', 'lock', 'unlock', 'validity', 'profile'));
