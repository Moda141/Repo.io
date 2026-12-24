# Change · The console on a new, empty platform

Status: **approved** by Mohamed in chat, 2026-12-24 11:12 ("review it well, and make sure nothing falls over"), after two
faults he met on his empty trial server. Target: M4.

## Why

- **"Needs the Data steward role" shown to the administrator after sign-in.** Pages were built, and their data read, before
  anybody had signed in. Five modules asked "who am I" each on its own; one of them kept the answer it got before sign-in
  (nobody, no roles) for a minute.
- **"The platform did not accept the request" on New test.** With no source table and no published model there was nothing
  to test, and the page failed on it. The service had refused nothing.

## Rules

1. The session has one owner, `util/session.js`. The shell starts it; the pages and helpers read it there.
2. No page exists before sign-in: the router starts with the session.
3. When the service ends a session (idle or absolute limit), the sign-in page shows. The same user goes on where they were,
   and what the page had asked is asked again; another user starts anew.
4. A page with nothing to work on says what comes first and links to it. A record that is not found offers no actions.
5. A button is off until the page knows it may be pressed. A value not set yet used to leave it on. CI refuses
   `enabled="{model>/path}"` without the test.

## Acceptance

`tests/e2e/console/empty.e2e.mjs`, in CI before any data is loaded: every route opens on the empty stack right after
sign-in with no page error, no error caught and hidden behind a general message, and no error box.
