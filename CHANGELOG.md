# Changelog

What changed for the people who use Repo.io, newest first. One line per change, in the pull request that makes it.

## Not yet on the server

- A version is deployed only after the full test passed on that very version.
- The nightly copy of the records starts only after a fresh copy of the database, so the two always fit together.
- Restore from a backup with one script, rehearsed by every build.
- Safer sign-in, sessions, masking, uploads and connections. After a C4C address is changed, its user name and password are
  entered again; changing a password signs the user out on other devices.
- Newer versions of the libraries on the server.
- The table behind the pages' counts is tidied in every maintenance run.
- The libraries are checked for known vulnerabilities every week.

## 2026-12-25

- A person's quick view stays closed after it is closed.
- `@` in Feeds offers people's names; a mention opens the person.
- One quick view of a person, wherever one is named.

## 2026-12-24

- Users: correct their details, a quick view, and nothing opens before a temporary password is changed.
- Morning Horizon look with the Repo.io colours.
- Only rules people write can hold a record back; none are built in.
- Large files load in the background and show their progress.
- Chains of possible duplicates wait for a steward instead of merging.

## 2026-12-23

- Suggested match thresholds, a star rating of each golden record, and tables in request templates.
- Held records can be corrected and run again.
- The error and log of a failed job, in the console.
- The days a user may sign in.

Earlier changes: the Git history, and the specs in `openspec/changes/`.
