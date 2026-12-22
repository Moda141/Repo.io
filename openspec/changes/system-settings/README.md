# System configuration on the platform

Mohamed, 2026-12-22: "make the backup an option in System configuration" (he is still trying the tool out), and every
button of the console must mean something and work.

## What it is

System configuration shows **only settings that change what the platform does**. The first two sections:

| Section | Settings | Takes effect |
|---|---|---|
| Sign-in and sessions | signed out after N minutes without use (5–240), and after N hours in any case (1–24) | the next request for the idle time; the next sign-in for the hours |
| Backup | nightly backup on or off, copies kept (1–14) | within an hour |

Email, regional defaults, custom properties, retention and quality targets stay in feature coverage with their milestones
and come back to the page in the change that builds them.

## Rules

- `GET /api/v1/system-settings` and `PUT /api/v1/system-settings/{section}`: ADMIN only. A value outside its range is 400.
  Every change is a line of the audit log (`config_event`) with the value before and after.
- `system_setting` (control plane) holds one JSON object per section; a section never saved answers the deployment's
  defaults (`session` in `config.yml`; backup on, 14 copies, as before this change). No secret is ever a setting.
- **Backup** copies are made on the same server as before: the database dump and the lakehouse copy. The two backup
  services read the setting every hour. Off: no new copy is made and the ones kept stay. Copies above the number kept are
  removed, oldest first, only after a new copy has succeeded.
- A restart no longer makes an extra copy: a new one is made when the newest is 23 hours old or more. Each lakehouse copy
  is the whole lakehouse, so the number kept decides the disk it takes.
- The page says when the last copies were made and how much disk is free, as the backup service reports it
  (`backup_status`), and says plainly that the copies are on the platform's own server.

## Users

Locking a user works: `POST /api/v1/users/{id}/lock` with a reason, `/unlock` to open. A locked user is signed out at once
and cannot sign in. An Admin cannot lock their own account, and the last active Admin cannot be locked.

## Out of scope

The copy outside the server (`offsite-backup`, waiting for its destination), and restoring from the console.

## Acceptance

- A session older than the idle setting is refused after the setting is lowered; out-of-range values and non-Admins are
  refused; the audit log holds the change.
- With the setting off the backup services make no copy; with N copies kept, N remain after the next one.
- A locked user's session ends and sign-in is refused; unlocked, they sign in again.
