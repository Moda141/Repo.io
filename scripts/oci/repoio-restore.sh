#!/usr/bin/env bash
# Rebuilds Repo.io from a backup, into an EMPTY installation (openspec/changes/offsite-backup). It never overwrites:
# it stops when the installation already has a database.
#   repoio-restore.sh <backup directory>   the content of the `backups` volume: repoio-*.sql.gz and lakehouse/<time>/
# On a server (needs REPOIO_VERSION=sha-<commit>, the version that made the backup, and the same ~/repoio.env: without
# its catalog key the lake's catalog cannot be opened). COMPOSE replaces the compose command for scripts/restore-drill.sh.
# Not in the backup: the connections' credentials (OpenBao), entered again in Connections; Kafka, whose records are in
# the lake; the search projection, built again by itself.
set -euo pipefail
FROM=$(cd "${1:?usage: repoio-restore.sh <backup directory>}" && pwd)
if [ -z "${COMPOSE:-}" ]; then
  : "${REPOIO_VERSION:?set REPOIO_VERSION=sha-<commit>, the version that made the backup}"
  cd "${REPOIO_HOME:-$HOME/repoio}"
  COMPOSE="docker compose -p repoio -f docker/compose/production.yml --env-file ${REPOIO_ENV_FILE:-$HOME/repoio.env}"
fi
DB_USER=${REPOIO_DB_USER:-repoio}
started=$SECONDS
step() { echo "== $((SECONDS - started)) s: $*"; }
stop() { echo "STOPPED: $*" >&2; exit 1; }

# The newest complete lake copy, and the newest dump made before that copy started
lake=$(ls -1d "$FROM"/lakehouse/*/.complete 2>/dev/null | sort | tail -n 1); lake=${lake%/.complete}
[ -n "$lake" ] || stop "no complete lake copy in $FROM/lakehouse"
at=$(basename "$lake" | tr -d -)   # YYYYmmddHHMMSS, UTC
dump=
for f in "$FROM"/repoio-*.sql.gz; do
  [ -e "$f" ] || continue
  made=$(basename "$f" .sql.gz); made=${made#repoio-}   # YYYYmmdd-HHMM, UTC, when the dump started
  [ "${made//-/}00" -le "$at" ] && dump=$f
done
[ -n "$dump" ] || stop "no database dump older than the lake copy $(basename "$lake")"
gzip -t "$dump" || stop "the dump is damaged: $dump"
step "database $(basename "$dump"), lake $(basename "$lake")"

[ -z "$($COMPOSE ps -q postgres)" ] || stop "this installation is running; a restore needs an empty one"
$COMPOSE up -d --wait postgres seaweedfs
psql() { $COMPOSE exec -T postgres psql -qAtX -v ON_ERROR_STOP=1 -U "$DB_USER" "$@"; }
[ "$(psql -d repoio -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")" = 0 ] \
  || stop "this installation already has data; nothing was changed"

step "database"
for d in $(psql -d postgres -c "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'"); do
  psql -d postgres -c "DROP DATABASE \"$d\""   # empty: made by Postgres at its first start
done
# the user exists already, with the password of the env file
gunzip -c "$dump" | sed -E "/^(CREATE|ALTER) ROLE \"?$DB_USER\"?[ ;]/d" | psql -d postgres >/dev/null

step "lake"
$COMPOSE run --rm --no-deps -T -v "$lake:/restore:ro" --entrypoint /bin/sh lakehouse-backup -c '
  set -e
  printf "[default]\ns3 =\n    addressing_style = path\n" > /tmp/aws-config; export AWS_CONFIG_FILE=/tmp/aws-config
  s3="aws s3 --endpoint-url $REPOIO_S3_ENDPOINT"
  $s3 ls s3://repoio >/dev/null 2>&1 || $s3 mb s3://repoio
  $s3 sync /restore s3://repoio --exclude .complete --no-progress --only-show-errors
  echo "files: $(find /restore -type f ! -name .complete | wc -l) in the copy, $($s3 ls --recursive s3://repoio | wc -l) in the lake"'

step "starting the platform"
$COMPOSE up -d --wait --wait-timeout 900
step "restored; now enter the connections' passwords again in Connections"
