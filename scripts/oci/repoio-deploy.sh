#!/usr/bin/env bash
# Deploys one Repo.io version on the Oracle Cloud VM; .github/workflows/deploy.yml runs it over SSH on every push to
# main as:  bash ~/bin/repoio-deploy.sh sha-<commit>
# Install once on the VM:  install -m 755 scripts/oci/repoio-deploy.sh ~/bin/repoio-deploy.sh
# It checks out that commit (so the compose file matches the images), pulls the images tagged with it from GHCR and
# restarts what changed, then waits until every service is healthy. Data stays in the named Docker volumes.
set -euo pipefail
VERSION=${1:?usage: repoio-deploy.sh sha-<commit>}
case "$VERSION" in sha-[0-9a-f]*) ;; *) echo "not a commit version: $VERSION" >&2; exit 2;; esac
SHA=${VERSION#sha-}
REPO=${REPOIO_HOME:-$HOME/repoio}           # a clone of github.com/Moda141/Repo.io
ENV_FILE=${REPOIO_ENV_FILE:-$HOME/repoio.env}  # secrets and settings, chmod 600 (scripts/oci/repoio.env.example)
COMPOSE_FILE=docker/compose/production.yml

[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE: copy scripts/oci/repoio.env.example and fill it in" >&2; exit 1; }
[ "$(stat -c %a "$ENV_FILE")" = "600" ] || { echo "$ENV_FILE must be chmod 600" >&2; exit 1; }
exec 9>"$HOME/.repoio-deploy.lock"; flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

echo "== $VERSION: checking out the commit"
git -C "$REPO" fetch --quiet origin main
git -C "$REPO" checkout --quiet --detach "$SHA"
cd "$REPO"

compose() { REPOIO_VERSION="$VERSION" docker compose -p repoio -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }
compose config -q
echo "== pulling images"
compose pull --quiet
echo "== starting"
compose up -d --remove-orphans --wait --wait-timeout 900
curl -fsS http://127.0.0.1:8586/healthcheck >/dev/null && echo "service healthy"
curl -fsSk -o /dev/null https://127.0.0.1/ && echo "console answers over HTTPS"
echo "$VERSION $(date -u +%FT%TZ)" >> "$HOME/.repoio-deployed"
# Older versions' images are removed (-a: tagged ones too, not only dangling layers; images in use stay). Without -a every
# deploy left its images behind: 179 images, 93 GB, filled the trial VM's disk on 2026-12-10. GHCR keeps every version.
docker image prune -af --filter "until=48h" >/dev/null || true
echo "== deployed $VERSION"
