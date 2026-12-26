#!/usr/bin/env bash
# The restore drill (openspec/changes/offsite-backup), run by CI: a stack with golden records is backed up by production's
# own backup scripts, destroyed with every volume, and rebuilt with scripts/oci/repoio-restore.sh. The restored one must
# hold the same records, users and rules, and go on working. Local Docker only: IT DELETES THE STACK'S DATA.
#   DRILL_DELETES_LOCAL_DATA=yes scripts/restore-drill.sh
set -euo pipefail
[ "${DRILL_DELETES_LOCAL_DATA:-}" = yes ] || { echo "set DRILL_DELETES_LOCAL_DATA=yes: the drill deletes the local stack" >&2; exit 2; }
export COMPOSE="docker compose -p repoio-drill -f docker/compose/dev.yml -f tests/e2e/restore/backup.override.yml"
BASE=http://localhost:8585; WORK=$(mktemp -d); OUT=$WORK/backups; mkdir -p "$OUT"
sql() { $COMPOSE exec -T trino trino --output-format TSV --execute "$1" 2>/dev/null; }
pg() { $COMPOSE exec -T postgres psql -qAtX -U repoio -d repoio -c "$1"; }
wait_for() { local what=$1 secs=$2; shift 2
  for _ in $(seq 1 $((secs / 5))); do if "$@" >/dev/null 2>&1; then echo "   ok: $what"; return 0; fi; sleep 5; done
  echo "FAILED waiting for: $what"; return 1; }
trino_up() { [ "$(sql 'SELECT 1')" = 1 ]; }
fingerprint() { # what a user would miss: records of every stage, and what people set up
  for t in raw.customer staged.customer golden.customer golden.customer_xref golden.customer_change_log golden.vendor; do
    echo "lake $t $(sql "SELECT count(*) FROM lake.$t")"; done
  sql "SELECT master_id, name, mobile1, email, governorate, array_join(array_sort(source_keys), ',') FROM lake.golden.customer ORDER BY master_id"
  for t in app_user repository data_model sync_flow change_request config_event; do
    echo "control $t $(pg "SELECT count(*) || ' ' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM $t x")"; done
}

echo "1. a stack with golden records"
$COMPOSE up -d --scale backup=0 --scale lakehouse-backup=0
UNTIL=10 scripts/e2e-trial.sh
echo "2. nothing is written while the two states are compared"
$COMPOSE stop repoio-stream repoio-runs airflow repoio-ingest repoio-search
fingerprint > "$WORK/before.txt"; cat "$WORK/before.txt"
[ "$(grep -c . "$WORK/before.txt")" -ge 15 ] || { echo "FAILED: too little to compare"; exit 1; }
echo "3. backed up by production's scripts"
$COMPOSE up -d --no-deps backup lakehouse-backup
backed_up() { $COMPOSE exec -T backup sh -c 'ls /backups/lakehouse/*/.complete'; }
wait_for "a dump, then a lake copy" 300 backed_up
$COMPOSE cp backup:/backups/. "$OUT"; (cd "$OUT" && ls -l && du -sh .)
echo "4. everything is lost"
$COMPOSE down -v --remove-orphans
echo "5. restored"
t=$SECONDS; scripts/oci/repoio-restore.sh "$OUT"; echo "   restore took $((SECONDS - t)) s"
wait_for "trino" 300 trino_up
fingerprint > "$WORK/after.txt"
diff "$WORK/before.txt" "$WORK/after.txt" || { echo "FAILED: the restored platform differs (< before, > after)"; exit 1; }
echo "   ok: the same golden records, users, repositories, models, flows, requests and history"
echo "6. the restored platform goes on: a user signs in, and a new account becomes a golden record"
curl -sS --fail-with-body -c "$WORK/c" -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin"}' "$BASE/api/v1/auth/signin" >/dev/null
printf 'Account ID,Name,Mobile\nDRILL-1,Restore Drill Shop,01099887766\n' > "$WORK/new.csv"
curl -sS --fail-with-body -b "$WORK/c" -F "file=@$WORK/new.csv;type=text/csv" "http://localhost:8000/ingest/v1/customer/files?source=c4c&key=Account%20ID"; echo
new_golden() { [ "$(sql "SELECT count(*) FROM lake.golden.customer WHERE contains(source_keys, 'c4c:DRILL-1')")" = 1 ]; }
wait_for "the new account in golden" 900 new_golden
n=$(grep -c '^lake golden.customer ' "$WORK/before.txt"); [ "$n" = 1 ]
was=$(awk '$2 == "golden.customer" {print $3}' "$WORK/before.txt"); now=$(sql "SELECT count(*) FROM lake.golden.customer")
[ "$now" = $((was + 1)) ] || { echo "FAILED: $was golden customers before, $now after one new account"; exit 1; }
echo "7. a second restore over a running platform is refused"
if scripts/oci/repoio-restore.sh "$OUT"; then echo "FAILED: it overwrote a running platform"; exit 1; fi
$COMPOSE down -v
echo "RESTORE DRILL OK"
