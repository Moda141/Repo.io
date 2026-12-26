# Repo.io on the Oracle Cloud VM (P1 trial, production settings)

The trial runs like production on one VM (VM.Standard.E5.Flex, 8 OCPU, 48 GB): the same images CI builds, no
default passwords, HTTPS only, users created by an admin with temporary passwords (no Entra ID in P1), C4C
credentials kept in OpenBao. See `openspec/changes/p1-trial/README.md`.

## How a version reaches the VM

1. A push to `main` runs `.github/workflows/deploy.yml`: it checks that the full CI passed on this commit (ADR-0036), builds the five images and tags them
   `ghcr.io/moda141/repoio-<image>:sha-<commit>`.
2. It then connects over SSH and runs `~/bin/repoio-deploy.sh sha-<commit>` on the VM.
3. That script (this folder) checks out the same commit in `~/repoio`, so `docker/compose/production.yml` matches
   the images, pulls them, and restarts with `docker compose up -d --wait`. Data stays in the named volumes.

`docker/compose/production.yml` is generated from `docker/compose/dev.yml` by `scripts/make-production.py`; CI
fails if it is out of date.

## One-time setup on the VM

1. Docker Engine with the compose plugin (2.23 or later), `git`, `curl`.
2. `git clone https://github.com/Moda141/Repo.io.git ~/repoio`
3. The GHCR packages are private: `docker login ghcr.io` with a GitHub token that has only `read:packages`.
4. `cp ~/repoio/scripts/oci/repoio.env.example ~/repoio.env && chmod 600 ~/repoio.env`, then fill it in (long random
   values: `openssl rand -base64 32`). The file never goes to GitHub.
5. `install -m 755 ~/repoio/scripts/oci/repoio-deploy.sh ~/bin/repoio-deploy.sh`. If `~/bin/repoio-deploy.sh`
   already exists, compare it first: deploy.yml calls whatever is there.
6. OCI security list: open TCP 80 and 443 only. Everything else listens on 127.0.0.1; reach Airflow (8081) or
   Trino (8080) through an SSH tunnel.

## After the first start

- Sign in as `admin` with `REPOIO_ADMIN_PASSWORD`, create users in User management (each gets a temporary password
  shown once and must change it), then create the SAP C4C connection in Connections and run Validate.
- Backups:
  - PostgreSQL: the `backup` service writes a compressed control-plane dump to the `backups` volume every 24 hours
    and keeps 14 days.
  - Lakehouse: the `lakehouse-backup` service copies the `repoio` S3 bucket from SeaweedFS to
    `backups/lakehouse/` every 24 hours and keeps 14 days of completed copies.
  - The lake's copy starts only after a fresh dump, so every copy has a dump that fits it.
  - Restore, into an empty installation only: `scripts/oci/repoio-restore.sh <backup directory>`, with the
    `REPOIO_VERSION` that made the backup and the same `~/repoio.env`. CI rehearses it on every change
    (`scripts/restore-drill.sh`); it has not been done on the VM. The connections' passwords are entered again after it.
  - Both backup types are stored on the same VM. They are not a substitute for off-VM backups.
    Configure OCI block-volume backups to protect the `backups`, `s3data`, `pgdata`, `baokeys`,
    and other required persistent volumes.
  - The OpenBao unseal key is in the `baokeys` volume: copy it somewhere safe outside the VM.
    Without it, stored C4C credentials cannot be read after a restore.
- Logs: `docker compose -p repoio -f ~/repoio/docker/compose/production.yml logs -f repoio-service`.
