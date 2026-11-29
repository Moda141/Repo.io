#!/usr/bin/env bash
# End-to-end trial test of the running stack (make dev): upload a C4C export (test fixture, labelled as such) →
# raw → staged → match → golden in Iceberg, read back through Trino; a replay creates no duplicates.
# The fixture has a known duplicate (E2E-1001 and E2E-1002: same shop, same phone, different spelling).
set -euo pipefail
BASE=${BASE:-http://localhost:8585}
INGEST=${INGEST:-http://localhost:8000}
COMPOSE=${COMPOSE:-docker compose -f docker/compose/dev.yml}
FIXTURE=${FIXTURE:-tests/e2e/fixtures/c4c-accounts-trial.csv}
JAR=$(mktemp -d); trap 'rm -rf "$JAR"' EXIT
sql() { $COMPOSE exec -T trino trino --output-format TSV --execute "$1" 2>/dev/null | tail -1; }
wait_for() { # wait_for <description> <seconds> <command...>
  local what=$1 secs=$2; shift 2
  for _ in $(seq 1 $((secs / 5))); do if "$@" >/dev/null 2>&1; then echo "   ok: $what"; return 0; fi; sleep 5; done
  echo "FAILED waiting for: $what"; return 1
}

echo "1. services up"
wait_for "service health" 300 curl -fsS http://localhost:8586/healthcheck
wait_for "ingest health" 120 curl -fsS "$INGEST/ingest/health"
wait_for "trino" 300 curl -fsS http://localhost:8080/v1/info

echo "2. sign in admin / admin"
curl -fsS -c "$JAR/c" -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin"}' "$BASE/api/v1/auth/signin" >/dev/null

echo "3. upload the C4C export"
curl -fsS -b "$JAR/c" -F "file=@$FIXTURE;type=text/csv" "$INGEST/ingest/v1/customer/files" | tee "$JAR/r1.json"; echo
grep -q '"accounts":4' "$JAR/r1.json"

echo "4. golden records appear (4 accounts → 3 golden: one known duplicate)"
check_golden() { [ "$(sql "SELECT count(*) FROM lake.golden.customer WHERE source_keys IS NOT NULL AND any_match(source_keys, k -> k LIKE 'c4c:E2E-%')")" = "3" ]; }
wait_for "3 golden customers" 600 check_golden
[ "$(sql "SELECT count(*) FROM lake.raw.customer WHERE source_id LIKE 'E2E-%'")" = "4" ]
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.customer_xref WHERE source_key IN ('c4c:E2E-1001','c4c:E2E-1002')")" = "1" ]
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.customer_xref WHERE source_key IN ('c4c:E2E-1001','c4c:E2E-1004')")" = "2" ]
[ "$(sql "SELECT cardinality(sales_areas) FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1001')")" = "2" ]
[ "$(sql "SELECT mobile1 FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1003')")" = "+201112223333" ]
[ "$(sql "SELECT count(*) FROM lake.golden.customer_change_log WHERE field = 'name'")" -ge 3 ]
echo "   ok: duplicate merged, distinct kept apart, sales areas united, phone standardised, change log written"

echo "5. replay creates nothing new"
curl -fsS -b "$JAR/c" -F "file=@$FIXTURE;type=text/csv" "$INGEST/ingest/v1/customer/files" >/dev/null
sleep 40
[ "$(sql "SELECT count(*) FROM lake.raw.customer WHERE source_id LIKE 'E2E-%'")" = "4" ]
check_golden
echo "   ok: idempotent"

echo "6. engine matrix: table format version"
sql "SELECT value FROM lake.golden.\"customer\$properties\" WHERE key = 'format-version'" || true

echo "trial e2e OK"
