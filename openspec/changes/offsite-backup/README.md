# Change: offsite-backup

Author: Mohamed · Status: **partly built 2026-12-26**: the order of the two copies, the restore script and its drill in CI. The copy outside the VM, `restic` and the secrets still wait for the decisions below · Working order step 3.1 · Skill: `repoio-platform-ops`

## Why

If the VM or its disk is lost today, Repo.io is lost with it: every backup is on the same disk.

What runs now (`docker/compose/production.yml`):

| | Today | Gap |
|---|---|---|
| Postgres | `backup`: a full dump every 24 h, 14 kept, in the `backups` volume | same VM |
| Lake | `lakehouse-backup`: a **full copy** of the bucket every 24 h, 14 kept | same VM, and 14 whole copies: with the live data, up to 15 times the lake's size on the disk that filled on 2026-12-10 |
| Connection secrets (OpenBao) and its unseal key | not backed up | after a restore no connection would work |
| Settings file (`~/repoio.env`) | not backed up | without its catalog key the lake's catalog cannot be opened |
| Restore | rehearsed in CI since 2026-12-26 | not yet done from the VM's own backup |

The targets are already set in `docs/architecture/kpis.md`: RPO ≤ 15 min, RTO ≤ 4 h, a restore test every quarter. **A daily
backup gives an RPO of 24 h, not 15 minutes**; closing that needs continuous Postgres log shipping, which stays with M6.

## What changes

1. **One nightly job instead of two**, in this order, so the catalog never points at a file that was not copied: dump
   Postgres (all databases), then bring one local mirror of the lake up to date (only new files travel), then send the
   dump, the mirror, the OpenBao data and its key to the off-VM store. A clean-up of old lake files does not run at the
   same time as the job.
2. **Encrypted before it leaves the VM, and only the changes are sent**: `restic` (BSD licence, pinned, run from its own
   image). The store never sees a readable customer record. New to the stack, so it needs an ADR.
3. **Kept:** 7 daily, 4 weekly, 6 monthly. On the VM: the last 3 Postgres dumps and the one lake mirror, in place of 14
   full copies.
4. **Restore, tested:** `scripts/oci/repoio-restore.sh` rebuilds a stack from the store. CI does it on every change:
   back up a running stack, start an empty one, restore, and compare the record counts and one golden record. On the VM, a
   weekly check reads part of the store back and verifies it.
5. **Known when it fails:** each run writes its result to the control plane; the System health page (step 3.2) turns red
   when the last good one is older than 26 hours.

Not backed up: Kafka (what has been read is in the lake) and the stream's checkpoints. After a restore the stream starts
from new checkpoints; what that does to a batch in flight at the moment of loss is measured in the restore test.

## The two secrets the owner keeps

The backup password and a copy of `~/repoio.env`. They are kept **outside the VM and outside the store** (a password
manager). Without the password nobody can open the backup, Repo.io's team included. They never go to GitHub.

## Decisions needed

1. **Where:** (a) Oracle Object Storage, a private bucket: nearest to the VM and simplest; a loss of the Oracle account
   loses both. (b) Azure Blob Storage: another provider, and where production is planned; the data leaves over the
   internet. (c) both, Oracle nightly and Azure weekly.
2. **Region:** may customer data leave its present region? It is personal data, encrypted; the region decides.
3. **ADR** for `restic`.

## Acceptance

- A restore into an empty stack gives the same counts per domain and the same golden record, in CI.
- One restore from the real store, timed against the 4 h target.
- A backup made to fail shows as failed; nothing reports success for it.
- The `backups` volume no longer grows by a full lake copy a day.
- No secret in the repository, the logs or a command line.
