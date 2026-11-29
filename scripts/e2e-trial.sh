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
call() { # curl that prints the API answer on failure
  local out code; out=$(curl -sS -w '\n%{http_code}' "$@"); code=${out##*$'\n'}; out=${out%$'\n'*}
  if [ "$code" -ge 400 ]; then echo "HTTP $code from $*: $out" >&2; return 1; fi; printf '%s' "$out"; }
sql() { $COMPOSE exec -T trino trino --output-format TSV --execute "$1" 2>/dev/null | tail -1; }
wait_for() { # wait_for <description> <seconds> <command...>
  local what=$1 secs=$2; shift 2
  for _ in $(seq 1 $((secs / 5))); do if "$@" >/dev/null 2>&1; then echo "   ok: $what"; return 0; fi; sleep 5; done
  echo "FAILED waiting for: $what"; return 1
}

echo "1. services up"
wait_for "service health" 300 curl -sS --fail-with-body http://localhost:8586/healthcheck
wait_for "ingest health" 120 curl -sS --fail-with-body "$INGEST/ingest/health"
wait_for "trino" 300 curl -sS --fail-with-body http://localhost:8080/v1/info

echo "2. sign in admin / admin"
curl -sS --fail-with-body -c "$JAR/c" -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin"}' "$BASE/api/v1/auth/signin" >/dev/null

echo "3. upload the C4C export"
curl -sS --fail-with-body -b "$JAR/c" -F "file=@$FIXTURE;type=text/csv" "$INGEST/ingest/v1/customer/files" | tee "$JAR/r1.json"; echo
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
curl -sS --fail-with-body -b "$JAR/c" -F "file=@$FIXTURE;type=text/csv" "$INGEST/ingest/v1/customer/files" >/dev/null
sleep 40
[ "$(sql "SELECT count(*) FROM lake.raw.customer WHERE source_id LIKE 'E2E-%'")" = "4" ]
check_golden
echo "   ok: idempotent"

echo "6. engine matrix: every table is Iceberg format v3 (Spark 4.0.1 + Iceberg 1.10 write, Trino 483 reads)"
for t in raw.customer staged.customer quarantine.customer matched.customer_pairs golden.customer golden.customer_xref golden.customer_change_log; do
  $COMPOSE exec -T trino trino --execute "SHOW CREATE TABLE lake.$t" 2>/dev/null | grep -q "format_version = 3" \
    || { echo "FAILED: lake.$t is not format version 3"; exit 1; }
done
echo "   ok: all 7 tables are Iceberg v3, written by Spark and read by Trino"

echo "7. golden records through the API (Trino)"
MID=$(sql "SELECT master_id FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1001')")
curl -sS --fail-with-body -b "$JAR/c" "$BASE/api/v1/goldenRecords/customer?q=E2E" >/dev/null
curl -sS --fail-with-body -b "$JAR/c" "$BASE/api/v1/goldenRecords/customer/$MID" | tee "$JAR/g.json" | head -c 400; echo
grep -q '"sources"' "$JAR/g.json" && grep -q "$MID" "$JAR/g.json"
curl -sS --fail-with-body -b "$JAR/c" "$BASE/api/v1/goldenRecords/customer/stats"; echo

echo "8. an approved change request reaches the golden record"
TAG=$(date +%s)
printf 'employee_id,name_ar,name_en,email,job_title_en,job_title_ar,team_id,manager_email\nE2E-%s-1,طالب,Requester,req.%s@example.com,,,,\nE2E-%s-2,أمين,Steward,stw.%s@example.com,,,,\n' "$TAG" "$TAG" "$TAG" "$TAG" > "$JAR/u.csv"
R=$(call -b "$JAR/c" -H 'Content-Type: text/csv' --data-binary @"$JAR/u.csv" "$BASE/api/v1/users/import?commit=true")
py() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
RID=$(echo "$R" | py 'd["rows"][0]["userId"]'); RPW=$(echo "$R" | py 'd["rows"][0]["temporaryPassword"]')
SID=$(echo "$R" | py 'd["rows"][1]["userId"]'); SPW=$(echo "$R" | py 'd["rows"][1]["temporaryPassword"]')
call -b "$JAR/c" -X PUT -H 'Content-Type: application/json' -d '{"roles":["REQUESTER"]}' "$BASE/api/v1/users/$RID/roles" >/dev/null
call -b "$JAR/c" -X PUT -H 'Content-Type: application/json' -d '{"roles":["STEWARD"]}' "$BASE/api/v1/users/$SID/roles" >/dev/null
call -c "$JAR/r" -H 'Content-Type: application/json' -d "{\"username\":\"req.$TAG@example.com\",\"password\":\"$RPW\"}" "$BASE/api/v1/auth/signin" >/dev/null
call -c "$JAR/s" -H 'Content-Type: application/json' -d "{\"username\":\"stw.$TAG@example.com\",\"password\":\"$SPW\"}" "$BASE/api/v1/auth/signin" >/dev/null
CR=$(call -b "$JAR/r" -H 'Content-Type: application/json' -d "{\"type\":\"Change\",\"repository\":\"customer-master\",\"masterId\":\"$MID\",\"payload\":{\"email\":\"steward@shorouk.com.eg\"}}" "$BASE/api/v1/changeRequests")
CID=$(echo "$CR" | py 'd["id"]')
call -b "$JAR/r" -H 'If-Match: "1"' -X POST "$BASE/api/v1/changeRequests/$CID/submit" >/dev/null
call -b "$JAR/s" -H 'If-Match: "2"' -H 'Content-Type: application/json' -d '{"comment":"ok"}' -X POST "$BASE/api/v1/changeRequests/$CID/approve" >/dev/null
deployed() { call -b "$JAR/r" "$BASE/api/v1/changeRequests/$CID" | grep -q '"state":"Deployed"'; }
wait_for "request Deployed" 240 deployed
[ "$(sql "SELECT email FROM lake.golden.customer WHERE master_id = '$MID'")" = "steward@shorouk.com.eg" ]
echo "   ok: steward value won"

echo "9. Excel uploads master the other domains (vendor, product)"
upload() { call -b "$JAR/c" -F "file=@tests/e2e/fixtures/$2;type=text/csv" "$INGEST/ingest/v1/$1/files?source=excel"; }
upload vendor excel-vendors-trial.csv | tee "$JAR/v.json"; echo
grep -q '"accounts":3' "$JAR/v.json"
upload product excel-products-trial.csv | tee "$JAR/p.json"; echo
grep -q '"accounts":3' "$JAR/p.json"
golden_n() { [ "$(sql "SELECT count(*) FROM lake.golden.$1 WHERE any_match(source_keys, k -> k LIKE 'excel:E2E-%')")" = "$2" ]; }
wait_for "2 golden vendors" 600 golden_n vendor 2
wait_for "2 golden products" 600 golden_n product 2
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.vendor_xref WHERE source_key IN ('excel:E2E-V-1','excel:E2E-V-2')")" = "1" ]
[ "$(sql "SELECT cardinality(banks) FROM lake.golden.vendor WHERE contains(source_keys, 'excel:E2E-V-1')")" = "2" ]
[ "$(sql "SELECT phone FROM lake.golden.vendor WHERE contains(source_keys, 'excel:E2E-V-1')")" = "+20223456789" ]
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.product_xref WHERE source_key IN ('excel:E2E-P-1','excel:E2E-P-2')")" = "1" ]
[ "$(sql "SELECT master_id FROM lake.golden.product WHERE contains(source_keys, 'excel:E2E-P-3')")" != "" ]
for t in golden.vendor golden.product staged.vendor raw.product; do
  $COMPOSE exec -T trino trino --execute "SHOW CREATE TABLE lake.$t" 2>/dev/null | grep -q "format_version = 3" \
    || { echo "FAILED: lake.$t is not format version 3"; exit 1; }
done
VID=$(sql "SELECT master_id FROM lake.golden.vendor WHERE contains(source_keys, 'excel:E2E-V-1')")
case "$VID" in GR-V-*) ;; *) echo "FAILED: vendor master ID $VID"; exit 1;; esac
call -b "$JAR/c" "$BASE/api/v1/goldenRecords/vendor/$VID" | tee "$JAR/gv.json" | head -c 300; echo
grep -q '"banks"' "$JAR/gv.json"
call -b "$JAR/c" "$BASE/api/v1/goldenRecords/product/stats"; echo
echo "   ok: vendor and product duplicates merged, bank rows united, IDs GR-V / GR-P, read through the API"

echo "10. stewardship queues and audit through the API"
call -b "$JAR/c" "$BASE/api/v1/stewardship/customer/pairs?status=open" | head -c 200; echo
call -b "$JAR/c" "$BASE/api/v1/stewardship/vendor/quarantine" | head -c 200; echo
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/c" -H 'Content-Type: application/json' -d '{"action":"discard"}' "$BASE/api/v1/stewardship/vendor/quarantine/excel:NOPE")
[ "$code" = "404" ] || { echo "FAILED: decision on an unknown record gave $code"; exit 1; }
call -b "$JAR/c" "$BASE/api/v1/audit?limit=5" | grep -q '"area"'
echo "   ok: pair and quarantine queues read from Iceberg, unknown targets refused, audit log served"

echo "trial e2e OK"
