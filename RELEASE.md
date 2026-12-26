# Release, deploy and go back

## Versions

Every commit on `main` is a version, named `sha-<commit>`: the images carry that tag and the server records it in
`~/.repoio-deployed`. A milestone that is accepted also gets a tag, `v<major>.<minor>.<patch>`, and a section in
[CHANGELOG.md](CHANGELOG.md).

## Deploy

1. The tested commit reaches `main` ([CONTRIBUTING.md](CONTRIBUTING.md), step 8).
2. The gate (`scripts/require-green-ci.sh`) looks for a successful full CI run **on this very commit**. None, or a failed
   one: nothing is built and nothing is deployed.
3. The five images are built, and the server takes them (`scripts/oci/repoio-deploy.sh`); it waits until every service is
   healthy.
4. The author reads the deploy log, opens the console and tries the change.

Not during a large upload or a reprocess: the services restart.

## Go back

On the server, to a version that ran there before (`tail ~/.repoio-deployed`):

```bash
bash ~/bin/repoio-deploy.sh sha-<previous commit>
```

Database migrations only go forward. When the version being left added one, read it first: a new table or column is
harmless to the older code; a changed or removed one is not, and then the fix goes forward. **Going back has not been
rehearsed on the server yet.** After going back, `main` still holds the newer version: revert it on a branch, by the
normal path.

## Backup and restore

What is backed up, and what is not: [scripts/oci/README.md](scripts/oci/README.md). Restore into an empty installation:
`scripts/oci/repoio-restore.sh`. The CI job `restore-drill` does it on every change with invented data. Copies are still on
the same server; a copy outside it waits for a place to put it (`openspec/changes/offsite-backup`).
