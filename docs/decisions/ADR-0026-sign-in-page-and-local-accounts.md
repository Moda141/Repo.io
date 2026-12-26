# ADR-0026 — One sign-in page for every user, local accounts, users imported from Excel

- Status: **accepted** (2026-11-29, Mohamed).
- Amends:
  - ADR-0009, which said "Repo.io never creates identities or holds
    passwords": Repo.io now holds **password hashes for local
    accounts**. The Entra ID / SuccessFactors directory sync stays;
  - `openspec/changes/entity-model-m1` (sign-in replaces the mock OIDC
    server proposed for local Docker);
  - `docs/milestone-plan.md` M1 and M5;
  - CLAUDE.md §8 (decisions list).
- Does not change: per-user authorization (roles, role → domain grants,
  OPA from M5), API tokens issued only by an Admin (J16), the audit
  rules (ADR-0022).

## Context

Production work starts on local Docker. The team needs to sign in on the
first `docker compose up`, before Entra ID is connected (M5), and to load
users without a directory sync. Users are kept in Excel today.

## Decision

1. **One sign-in page for every user** (`repoio-ui`, design reference in
   the prototype): user name, password, language (Arabic / English),
   "Forgot your password?" and "Change password". From M5 the same page
   also offers "Sign in with Microsoft" (Entra ID). The page carries the
   repo.io brand only.
2. **Local accounts.** The control plane holds each local account's
   password as an **Argon2id hash**, never the password. Rules:
   - at least 12 characters with letters and numbers, different from the
     current one;
   - **five failed attempts lock the account for 15 minutes** (since 2026-12-26 for the address they came from, see the
     amendment); the error
     never says whether the user name or the password was wrong;
   - every attempt is audited (user name, time, client address, result),
     never the password;
   - sessions are server-side, in an `HttpOnly`, `Secure`, `SameSite`
     cookie, ending after 30 minutes idle or 12 hours, and on sign-out.
3. **First start.** When there is no user yet (besides the platform's own `repoio-system` actor) the service creates one
   account, **`admin`**, with the password from
   `REPOIO_BOOTSTRAP_ADMIN_PASSWORD`. The local Docker files set it to
   **`admin`**, so the first sign-in on Docker is `admin` / `admin`. The
   first sign-in asks for a new password: on local Docker
   (`REPOIO_ENV=dev`) it can be postponed ("Later"); in any other
   environment the change is required, and the service refuses to start
   with the password `admin` or any password shorter than 12 characters.
4. **Users from Excel.** An Admin uploads users as an **Excel file
   (.xlsx)** made from the downloadable template (CSV is still
   accepted). Every row is validated (required columns, e-mail format,
   duplicates in the file and in Repo.io, team exists) before anything is
   created; rows with errors are listed and never created. Each new local
   account gets a one-time temporary password, shown once to the Admin in
   the import result, and must be changed at the first sign-in. Imported
   users get no roles; roles are assigned as before (ADR-0009).
5. **Forgot password.** An Admin resets the password (new temporary
   password, change required). Self-service reset by e-mail comes with
   the corporate SMTP relay.
6. **With Entra ID (M5).** A user can be local, Entra ID, or both, linked
   by e-mail / UPN. An Admin can turn local sign-in off for everyone
   except one break-glass Admin account.

## Consequences

- M1: `app_user`, `auth_event` tables (control plane); sign-in, sign-out,
  change-password, current-user and users-import APIs; Argon2id and
  Apache POI (`.xlsx`) dependencies, pinned.
- M1 tests: lockout after five failures, generic error message, no
  password in any log or audit row, first-sign-in change, refused start
  with a weak bootstrap password outside dev, import validation per row.
- M5 adds Entra ID to the same page and the account linking.

## Amendment 2026-12-26 — limits per address, and sessions end with a password change

- Five failures lock a user name **for the address they came from**. A name with 50 failures from everywhere in 15 minutes
  is refused too, except from an address that user signed in from in the last 30 days. An address with 100 failures over
  all names is refused. An administrator's reset or unlock starts the count again.
- The address recorded with each sign-in is the caller's, as the platform's own proxies pass it on.
- Changing a password ends the user's other sessions.
