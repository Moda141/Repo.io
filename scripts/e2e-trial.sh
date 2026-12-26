#!/usr/bin/env bash
# End-to-end trial of the running stack (make dev), as a user lives it (openspec/changes/model-driven-mastering):
# empty start → ingest a source as it is, before any repository (test fixtures, labelled as such; openspec/changes/
# raw-before-repository) → create a repository → its model → map the source's fields in a Data sync flow → deploy and publish → golden records with the model's attributes, read back
# through Trino and the API; a replay creates no duplicates. The C4C fixture has a known duplicate (E2E-1001 and
# E2E-1002: same shop, same phone, different spelling).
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
py() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$@"; }
json() { call -b "$JAR/c" -H 'Content-Type: application/json' "$@"; }
wait_for() { # wait_for <description> <seconds> <command...>
  local what=$1 secs=$2; shift 2
  for _ in $(seq 1 $((secs / 5))); do if "$@" >/dev/null 2>&1; then echo "   ok: $what"; return 0; fi; sleep 5; done
  echo "FAILED waiting for: $what"; return 1
}
# setup <domain> <repository> <attributes json> <source> <mapping json>: repository → model → flow → deploy → publish
repository() { json -d "{\"name\":\"$2\",\"domain\":\"$1\",\"displayName\":\"$2\"}" "$BASE/api/v1/repositories" | py 'd["id"]'; }
model() { json -d "{\"repositoryId\":\"$1\",\"name\":\"$2\",\"attributes\":$3,\"sourcePriority\":[\"$4\"]}" "$BASE/api/v1/models" | py 'd["id"]'; }
flow() { json -d "{\"repositoryId\":\"$1\",\"sourceSystem\":\"$2\",\"mapping\":$3}" "$BASE/api/v1/flows" | py 'd["id"]'; }

echo "1. services up"
wait_for "service health" 300 curl -sS --fail-with-body http://localhost:8586/healthcheck
wait_for "ingest health" 120 curl -sS --fail-with-body "$INGEST/ingest/health"
wait_for "trino" 300 curl -sS --fail-with-body http://localhost:8080/v1/info

echo "2. sign in admin / admin"
curl -sS --fail-with-body -c "$JAR/c" -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin"}' "$BASE/api/v1/auth/signin" >/dev/null

echo "3. the platform starts empty; a source lands in raw before any repository exists"
[ "$(call -b "$JAR/c" "$BASE/api/v1/repositories?domain=customer")" = "[]" ]
call -b "$JAR/c" -F "file=@$FIXTURE;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID" | tee "$JAR/r1.json"; echo
grep -q '"records":4' "$JAR/r1.json"
raw4() { [ "$(sql "SELECT count(*) FROM lake.raw.customer WHERE source_id LIKE 'E2E-%'")" = "4" ]; }
wait_for "4 raw records with no repository" 300 raw4
c4c_table() { json "$BASE/api/v1/domains/customer/source-tables" | py '[t["records"] for t in d if t["sourceSystem"] == "c4c"][0]' | grep -qx 4; }
wait_for "the C4C source table in Tables, before any repository" 60 c4c_table
[ "$(sql "SELECT count(*) FROM lake.staged.customer")" = "0" ]
[ "$(sql "SELECT count(*) FROM lake.golden.customer")" = "0" ]
echo "   ok: no repository, no model: the source is in raw and in Tables, and there are no golden records"

echo "4. create the repository and its model (draft): the owner defines each attribute and its sensitivity (ADR-0028)"
REPO=$(repository customer customer-master)
MODEL=$(model "$REPO" "Customers" '[{"name":"name","en":"Name","ar":"الاسم","type":"name","sensitivity":"none"},
  {"name":"account_type","type":"code","sensitivity":"none"},
  {"name":"mobile1","en":"Mobile","type":"phone","sensitivity":"confidential"},
  {"name":"email","type":"email","sensitivity":"restricted","mask":"email"},
  {"name":"state_id","type":"code","sensitivity":"none"},{"name":"city","type":"text","sensitivity":"none"},
  {"name":"governorate","en":"Governorate","ar":"المحافظة","type":"code","sensitivity":"none"}]' c4c)
[ "$(call -b "$JAR/c" "$BASE/api/v1/repositories/customer-master" | py 'd["status"]')" = "draft" ]

echo "5. the source's fields are offered for mapping; nothing is mastered yet"
call -b "$JAR/c" "$BASE/api/v1/domains/customer/source-fields?source=c4c" | grep -q '"field":"Mobile"'
[ "$(sql "SELECT json_extract_scalar(record, '\$[\"Account Type\"]') FROM lake.raw.customer WHERE source_id = 'E2E-1001'")" = "02" ]
sleep 20
[ "$(sql "SELECT count(*) FROM lake.staged.customer")" = "0" ]
echo "   ok: raw kept as it is, no golden records without a published model and a deployed flow"

echo "6. map the source in Data sync, deploy, publish the model: the merge runs on what is already in raw"
FLOW=$(flow "$REPO" c4c '{"name":"Name","account_type":"Account Type","mobile1":"Mobile","email":"E-Mail","state_id":"State","city":"City","governorate":"State"}')
json -X POST "$BASE/api/v1/flows/$FLOW/deploy" >/dev/null
json -X POST "$BASE/api/v1/models/$MODEL/publish" | grep -q '"status":"published"'
[ "$(call -b "$JAR/c" "$BASE/api/v1/repositories/customer-master" | py 'd["status"]')" = "active" ]
check_golden() { [ "$(sql "SELECT count(*) FROM lake.golden.customer WHERE source_keys IS NOT NULL AND any_match(source_keys, k -> k LIKE 'c4c:E2E-%')")" = "3" ]; }
wait_for "3 golden customers (4 accounts, one known duplicate)" 600 check_golden
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.customer_xref WHERE source_key IN ('c4c:E2E-1001','c4c:E2E-1002')")" = "1" ]
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.customer_xref WHERE source_key IN ('c4c:E2E-1001','c4c:E2E-1004')")" = "2" ]
[ "$(sql "SELECT mobile1 FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1003')")" = "+201112223333" ]
[ "$(sql "SELECT state_id FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1001')")" = "01" ]
[ "$(sql "SELECT count(*) FROM lake.golden.customer WHERE cardinality(sales_areas) > 0 OR segment IS NOT NULL")" = "0" ]
[ "$(sql "SELECT count(*) FROM lake.golden.customer_change_log WHERE field = 'name'")" -ge 3 ]
[ "$(sql "SELECT governorate FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1001')")" = "01" ]
echo "   ok: duplicate merged, distinct kept apart, phone standardised, governorate mapped, the user's own attribute"
echo "      became a column, only the model's attributes"

echo "7. replay creates nothing new"
call -b "$JAR/c" -F "file=@$FIXTURE;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID" >/dev/null
sleep 40
[ "$(sql "SELECT count(*) FROM lake.raw.customer WHERE source_id LIKE 'E2E-%'")" = "4" ]
check_golden
echo "   ok: idempotent"

echo "7b. one account edited at the source: raw keeps a new version, golden stays one record per account (p1-trial B3)"
python3 - "$FIXTURE" "$JAR/edited.csv" <<'PY'
import sys
rows = open(sys.argv[1], encoding="utf-8").read().splitlines()
out = [r.replace("الإسكندرية", "برج العرب") if r.startswith("E2E-1004,") else r for r in rows]
open(sys.argv[2], "w", encoding="utf-8").write("\n".join(out) + "\n")
PY
call -b "$JAR/c" -F "file=@$JAR/edited.csv;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID" >/dev/null
edited() { [ "$(sql "SELECT city FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1004')")" = "برج العرب" ]; }
wait_for "the edited city reached the golden record" 300 edited
[ "$(sql "SELECT count(*) FROM lake.raw.customer WHERE source_id LIKE 'E2E-%'")" = "5" ]
[ "$(sql "SELECT count(DISTINCT source_id) FROM lake.raw.customer WHERE source_id LIKE 'E2E-%'")" = "4" ]
check_golden
echo "   ok: 5 raw versions of 4 accounts, still 3 golden records, the change applied"

echo "7c. replace upload: an account left out of the file is Absent, and Active again once the file has it (openspec/changes/upload-replace)"
grep -v '^E2E-1004,' "$JAR/edited.csv" > "$JAR/without.csv"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/c" -F "file=@$JAR/without.csv;type=text/csv" \
  "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID&replace=true&limit=1")
[ "$code" = "400" ] || { echo "FAILED: replace with a row limit gave $code"; exit 1; }
call -b "$JAR/c" -F "file=@$JAR/without.csv;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID&replace=true" \
  | grep -q '"replace":true' || { echo "FAILED: the upload did not take replace"; exit 1; }
gone() { [ "$(sql "SELECT status FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1004')")" = "Absent" ]; }
wait_for "the left-out account's golden record is Absent" 300 gone
[ "$(sql "SELECT count(*) FROM lake.golden.customer WHERE status = 'Active' AND any_match(source_keys, k -> k LIKE 'c4c:E2E-%')")" = "2" ] \
  || { echo "FAILED: the other golden records did not stay Active"; exit 1; }
[ "$(sql "SELECT count(*) FROM lake.raw.customer WHERE source_id = 'E2E-1004'")" -ge 1 ] || { echo "FAILED: raw lost the account"; exit 1; }
call -b "$JAR/c" -F "file=@$JAR/edited.csv;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID&replace=true" >/dev/null
back() { [ "$(sql "SELECT status FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1004')")" = "Active" ]; }
wait_for "the account is back in the file and Active again" 300 back
check_golden
echo "   ok: left out = Absent (raw kept), back in the file = Active, still 3 golden records"

echo "8. engine matrix: every table is Iceberg format v3 (Spark 4.0.1 + Iceberg 1.10 write, Trino 483 reads)"
for t in raw.customer staged.customer quarantine.customer matched.customer_pairs golden.customer golden.customer_xref golden.customer_change_log; do
  $COMPOSE exec -T trino trino --execute "SHOW CREATE TABLE lake.$t" 2>/dev/null | grep -q "format_version = 3" \
    || { echo "FAILED: lake.$t is not format version 3"; exit 1; }
done
echo "   ok: all 7 tables are Iceberg v3, written by Spark and read by Trino"

echo "9. golden records through the API (Trino)"
MID=$(sql "SELECT master_id FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-1001')")
curl -sS --fail-with-body -b "$JAR/c" "$BASE/api/v1/goldenRecords/customer?q=E2E" >/dev/null
curl -sS --fail-with-body -b "$JAR/c" "$BASE/api/v1/goldenRecords/customer/$MID" | tee "$JAR/g.json" | head -c 400; echo
grep -q '"sources"' "$JAR/g.json" && grep -q "$MID" "$JAR/g.json"
grep -q '"governorate":"01"' "$JAR/g.json"
# the source table as ingest stored it: every account, every field, how full it is and where it is mapped
json "$BASE/api/v1/domains/customer/source-tables?system=c4c&profile=true" > "$JAR/st.json"
RAWN=$(sql "SELECT count(DISTINCT source_key) FROM lake.raw.customer WHERE source_system = 'c4c'")
ST=$(py '(lambda t: "%s|%s|%s" % (t["records"], [c["filled"] for c in t["columns"] if c["field"] == "Name"], [c["mappedTo"] for c in t["columns"] if c["field"] == "State"]))([x for x in d if x["sourceSystem"] == "c4c"][0])' < "$JAR/st.json")
echo "   source table c4c: $ST (raw holds $RAWN accounts)"
[ "${ST%%|*}" = "$RAWN" ] || { echo "FAILED: the source table counts ${ST%%|*} accounts, the lake $RAWN"; exit 1; }
case "$ST" in *"[100.0]"*"customer-master.governorate"*) ;; *) echo "FAILED: Name should be full and State mapped to governorate: $ST"; exit 1;; esac
grep -q '"email":"o•••@shorouk.example"' "$JAR/g.json"   # restricted: masked even for an admin, by its masking rule
grep -q '"mobile1":"+201001234567"' "$JAR/g.json"         # confidential: in clear for an admin
call -b "$JAR/c" "$BASE/api/v1/repositories/customer-master/schema" | tee "$JAR/schema.json" | head -c 300; echo
py '[d["properties"]["email"]["x-classification"], d["required"]]' < "$JAR/schema.json" | grep -qx "\['restricted', \[\]\]"  # nothing required: the owner marked nothing (rules-by-users)
curl -sS --fail-with-body -b "$JAR/c" "$BASE/api/v1/goldenRecords/customer/stats"; echo

echo "10. an approved change request reaches the golden record"
TAG=$(date +%s)
printf 'employee_id,name_ar,name_en,email,job_title_en,job_title_ar,team_id,manager_email\nE2E-%s-1,طالب,Requester,req.%s@example.com,,,,\nE2E-%s-2,أمين,Steward,stw.%s@example.com,,,,\n' "$TAG" "$TAG" "$TAG" "$TAG" > "$JAR/u.csv"
R=$(call -b "$JAR/c" -H 'Content-Type: text/csv' --data-binary @"$JAR/u.csv" "$BASE/api/v1/users/import?commit=true")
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

[ "${UNTIL:-}" = 10 ] && { echo "stopped after step 10 (UNTIL)"; exit 0; }  # enough data for scripts/restore-drill.sh
echo "11. the same journey for Excel sheets: vendors and products"
VREPO=$(repository vendor vendor-master); PREPO=$(repository product product-master)
upload() { call -b "$JAR/c" -F "file=@tests/e2e/fixtures/$2;type=text/csv" "$INGEST/ingest/v1/$1/files?source=excel&key=sourceId"; }
upload vendor excel-vendors-trial.csv | tee "$JAR/v.json"; echo
grep -q '"records":3' "$JAR/v.json"
upload product excel-products-trial.csv | tee "$JAR/p.json"; echo
grep -q '"records":3' "$JAR/p.json"
VMODEL=$(model "$VREPO" Vendors '["name","taxNumber","phone","address.city"]' excel)
PMODEL=$(model "$PREPO" Products '["title","isbn","productType","grade"]' excel)
json -X POST "$BASE/api/v1/flows/$(flow "$VREPO" excel '{"name":"name","taxNumber":"tax_number","phone":"phone","address.city":"city"}')/deploy" >/dev/null
json -X POST "$BASE/api/v1/flows/$(flow "$PREPO" excel '{"title":"title","isbn":"isbn","productType":"product_type","grade":"grade"}')/deploy" >/dev/null
json -X POST "$BASE/api/v1/models/$VMODEL/publish" >/dev/null
json -X POST "$BASE/api/v1/models/$PMODEL/publish" >/dev/null
golden_n() { [ "$(sql "SELECT count(*) FROM lake.golden.$1 WHERE any_match(source_keys, k -> k LIKE 'excel:E2E-%')")" = "$2" ]; }
wait_for "2 golden vendors" 600 golden_n vendor 2
wait_for "2 golden products" 600 golden_n product 2
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.vendor_xref WHERE source_key IN ('excel:E2E-V-1','excel:E2E-V-2')")" = "1" ]
[ "$(sql "SELECT phone FROM lake.golden.vendor WHERE contains(source_keys, 'excel:E2E-V-1')")" = "+20223456789" ]
[ "$(sql "SELECT count(DISTINCT master_id) FROM lake.golden.product_xref WHERE source_key IN ('excel:E2E-P-1','excel:E2E-P-2')")" = "1" ]
[ "$(sql "SELECT master_id FROM lake.golden.product WHERE contains(source_keys, 'excel:E2E-P-3')")" != "" ]
for t in golden.vendor golden.product staged.vendor raw.product; do
  $COMPOSE exec -T trino trino --execute "SHOW CREATE TABLE lake.$t" 2>/dev/null | grep -q "format_version = 3" \
    || { echo "FAILED: lake.$t is not format version 3"; exit 1; }
done
VID=$(sql "SELECT master_id FROM lake.golden.vendor WHERE contains(source_keys, 'excel:E2E-V-1')")
case "$VID" in GR-V-*) ;; *) echo "FAILED: vendor master ID $VID"; exit 1;; esac
call -b "$JAR/c" "$BASE/api/v1/goldenRecords/vendor/$VID" | head -c 300; echo
call -b "$JAR/c" "$BASE/api/v1/goldenRecords/product/stats"; echo
echo "   ok: vendor and product duplicates merged, IDs GR-V / GR-P, read through the API"

echo "11b. a second source for the vendors: which source wins, per attribute (openspec/changes/survivorship-per-attribute)"
printf 'sourceId,name,tax_number,phone,city\nE2E-S-1,دار الطباعة الحديثة ساب,123456789,0223456789,Alexandria\n' > "$JAR/sap.csv"
call -b "$JAR/c" -F "file=@$JAR/sap.csv;type=text/csv" "$INGEST/ingest/v1/vendor/files?source=sap&key=sourceId" | grep -q '"records":1'
json -X POST "$BASE/api/v1/flows/$(flow "$VREPO" sap '{"name":"name","taxNumber":"tax_number","phone":"phone","address.city":"city"}')/deploy" >/dev/null
# its flow came after the model: it is in the order at once, last
[ "$(json "$BASE/api/v1/models/$VMODEL" | py '",".join(d["sourcePriority"])')" = "excel,sap" ] || { echo "FAILED: the new source is not in the model's order"; exit 1; }
vendor_of() { sql "SELECT $1 FROM lake.golden.vendor WHERE contains(source_keys, 'sap:E2E-S-1') AND contains(source_keys, 'excel:E2E-V-1')"; }
joined() { [ "$(vendor_of master_id)" = "$VID" ]; }
wait_for "the SAP vendor joined the golden record of its Excel twin" 600 joined
case "$(vendor_of name)" in *ساب*) echo "FAILED: the last source gave the name"; exit 1;; esac
# version 2: the name from SAP; phone and city together from Excel
V2=$(json "$BASE/api/v1/models/$VMODEL" | python3 -c 'import json, sys
m = json.load(sys.stdin)
print(json.dumps({"repositoryId": m["repositoryId"], "name": m["name"], "attributes": m["attributes"], "required": m["required"],
                  "sourcePriority": ["sap", "excel"], "match": m["match"],
                  "survivorship": {"attributes": {}, "groups": [{"name": "Contact", "attributes": ["phone", "city"], "rule": "priority", "sources": ["excel"]}]}}))' \
  | json -d @- "$BASE/api/v1/models" | py 'd["id"]')
json -X POST "$BASE/api/v1/models/$V2/publish" >/dev/null
sap_name() { [ "$(vendor_of name)" = "دار الطباعة الحديثة ساب" ]; }
wait_for "the name from SAP" 600 sap_name
[ "$(vendor_of city)" = "Giza" ] || { echo "FAILED: the city did not stay with its group's source: $(vendor_of city)"; exit 1; }
[ "$(sql "SELECT source_key FROM lake.golden.vendor_change_log WHERE master_id = '$VID' AND field = 'name' ORDER BY changed_at DESC LIMIT 1")" = "sap:E2E-S-1" ] \
  || { echo "FAILED: the change log does not name the source of the new value"; exit 1; }
echo "   ok: one golden vendor: the name from SAP, phone and city from Excel, the change log names the source"
# its stars (openspec/changes/record-rating): two source systems hold it, and how far they agree is measured
AGREE=$(vendor_of source_agreement); [ -n "$AGREE" ] || { echo "FAILED: no source agreement on a vendor of two sources"; exit 1; }
json "$BASE/api/v1/goldenRecords/vendor/ratings?id=$VID" | python3 -c '
import json, sys
r = json.load(sys.stdin)["ratings"][sys.argv[1]]
met = {f["key"]: f["met"] for f in r["factors"]}
assert met["sources"] and met["fresh"] and met["agreement"] == (float(sys.argv[2]) >= 0.8), (r, sys.argv[2])
assert r["stars"] == sum(met.values()) and r["score"] == 20 * r["stars"] and len(met) == 5, r' "$VID" "$AGREE" \
  || { echo "FAILED: the rating of the vendor of two sources"; exit 1; }
echo "   ok: the vendor is rated: held by two sources that agree on $AGREE of their values"

echo "12. stewardship queues and audit through the API"
call -b "$JAR/c" "$BASE/api/v1/stewardship/customer/pairs?status=open" | head -c 200; echo
call -b "$JAR/c" "$BASE/api/v1/stewardship/vendor/quarantine" | head -c 200; echo
# held records in the ontology's groups (ontology-helicopter-view §10): every held record counted in one group
call -b "$JAR/c" "$BASE/api/v1/stewardship/customer/quarantine?by=account_type&limit=500" | python3 -c '
import json, sys
d = json.load(sys.stdin)
assert sum(g["records"] for g in d["byGroup"]) == d["total"], d
assert all(len(i["group"]) == 1 for i in d["items"]), d
print("   ok: %d held customers in %d groups" % (d["total"], len(d["byGroup"])))'
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/c" "$BASE/api/v1/stewardship/customer/quarantine?by=mobile_1")
[ "$code" = "400" ] || { echo "FAILED: held records grouped by a sensitive attribute gave $code"; exit 1; }
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/c" -H 'Content-Type: application/json' -d '{"action":"discard"}' "$BASE/api/v1/stewardship/vendor/quarantine/excel:NOPE")
[ "$code" = "404" ] || { echo "FAILED: decision on an unknown record gave $code"; exit 1; }
call -b "$JAR/c" "$BASE/api/v1/audit?area=setting" | grep -q 'model:publish'
call -b "$JAR/c" "$INGEST/ingest/v1/batches" | grep -q '"source_system":"c4c"'
echo "   ok: pair and quarantine queues read from Iceberg, unknown targets refused, configuration audited, runs listed"

echo "13. Run now: the console starts the C4C pull in Airflow (openspec/changes/console-run-now)"
DAG=customer__customer-master__sync__c4c_customer_pull
code=$(curl -s -o "$JAR/run.json" -w '%{http_code}' -b "$JAR/c" -H 'Content-Type: application/json' -d '{"maxRecords":5}' "$BASE/api/v1/jobs/$DAG/runs")
[ "$code" = "409" ] && grep -q dag_paused "$JAR/run.json" || { echo "FAILED: a paused DAG gave $code $(cat "$JAR/run.json")"; exit 1; }
RUN=$(json -d '{"maxRecords":5,"turnOn":true}' "$BASE/api/v1/jobs/$DAG/runs" | py 'd["dagRunId"]')
[ -n "$RUN" ] || { echo "FAILED: no Airflow run id"; exit 1; }
AF=http://localhost:8081; TOKEN=$(curl -s "$AF/auth/token" | py 'd["access_token"]')
ENC=$(python3 -c "import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=''))" "$RUN")
curl -sf -H "Authorization: Bearer $TOKEN" "$AF/api/v2/dags/$DAG/dagRuns/$ENC" | py 'd["conf"]["max_records"]' | grep -qx 5
call -b "$JAR/c" "$BASE/api/v1/audit?area=setting" | grep -q 'job:run'
echo "   ok: paused job refused until turned on, run $RUN in Airflow, audited"

echo "14. every Airflow run is in Data jobs, failed ones too (openspec/changes/raw-before-repository)"
# No C4C tenant in CI: the run fails, and says why
afdone() { json "$BASE/api/v1/jobs/$DAG/runs?limit=10" | py '[r["state"] for r in d if r["dagRunId"] == sys.argv[2]][0]' "$RUN" | grep -qx failed; }
wait_for "the run failed in Airflow, as the service lists it" 300 afdone
json "$BASE/api/v1/jobs" | py '[j["dagId"] for j in d]' | grep -q "$DAG"
batch_failed() { call -b "$JAR/c" "$INGEST/ingest/v1/batches" | py '[b["status"] + "|" + (b["error"] or "") for b in d if (b["run_url"] or "").endswith(sys.argv[2])][0]' "$RUN" | grep -q '^failed|Create the SAP C4C connection'; }
wait_for "the pull recorded the run as failed, with its reason" 60 batch_failed
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/c" "$BASE/api/v1/jobs/not_a_dag/runs")
[ "$code" = "400" ]
# the run's own page says why, from Airflow's log (openspec/changes/run-error-details)
LOG=$(json "$BASE/api/v1/jobs/$DAG/runs/$ENC/log")
[ "$(echo "$LOG" | py 'd["task"], d["state"], d["log"]["error"]["type"], "Create the SAP C4C connection" in d["log"]["error"]["message"], len(d["log"]["error"]["trace"]) > 0, len(d["log"]["lines"]) > 0')" \
  = "('pull', 'failed', 'RuntimeError', True, True, True)" ] || { echo "FAILED: the failed run's log does not say why: $(echo "$LOG" | head -c 1500)"; exit 1; }
echo "   ok: the failed run is in Airflow's list and in the recorded runs with the missing settings named, its error and log answered"

echo "15. the C4C connection is made in the console's API: settings in Postgres, credentials only in OpenBao (ADR-0030)"
# Test values, labelled as such: a host under .invalid never resolves, so the check fails and says why
PW="e2e-only-$(date +%s)"
CONN=$(json -d "{\"kind\":\"c4c\",\"domain\":\"customer\",\"name\":\"E2E C4C\",\"baseUrl\":\"https://c4c.e2e.invalid\",\"pageSize\":100,\"username\":\"E2E_USER\",\"password\":\"$PW\"}" "$BASE/api/v1/connections" | py 'd["id"]')
[ -n "$CONN" ] || { echo "FAILED: no connection id"; exit 1; }
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/c" -H 'Content-Type: application/json' -d '{"kind":"c4c","domain":"customer","name":"twice","baseUrl":"https://c4c.e2e.invalid","username":"u","password":"p"}' "$BASE/api/v1/connections")
[ "$code" = "409" ] || { echo "FAILED: a second C4C customer connection gave $code"; exit 1; }
PG="$COMPOSE exec -T postgres psql -U ${REPOIO_DB_USER:-repoio} -d repoio -tAc"
[ "$($PG "SELECT count(*) FROM connection WHERE row_to_json(connection)::text LIKE '%$PW%'")" = "0" ] || { echo "FAILED: the password is in Postgres"; exit 1; }
[ "$($PG "SELECT count(*) FROM config_event WHERE coalesce(detail, '') LIKE '%$PW%'")" = "0" ] || { echo "FAILED: the password is in the audit trail"; exit 1; }
$COMPOSE exec -T openbao-init sh -c "BAO_ADDR=http://openbao:8200 BAO_TOKEN=\$(cat /tokens/airflow) bao kv get -mount=repoio -field=password connections/$CONN" | grep -qx "$PW" \
  || { echo "FAILED: the airflow token cannot read the credentials from OpenBao"; exit 1; }
call -b "$JAR/c" "$BASE/api/v1/connections/$CONN" | grep -q "$PW" && { echo "FAILED: the API returned the password"; exit 1; }
json -X POST "$BASE/api/v1/connections/$CONN/test" | py 'str(d["lastCheckOk"]) + "|" + d["lastCheckDetail"]' | tee "$JAR/test.txt"; echo
grep -q '^False|' "$JAR/test.txt" || { echo "FAILED: a check of an unreachable host did not fail"; exit 1; }
code=$(curl -s -o "$JAR/moved" -w '%{http_code}' -b "$JAR/c" -X PUT -H 'Content-Type: application/json' -d '{"baseUrl":"https://other.e2e.invalid"}' "$BASE/api/v1/connections/$CONN")
[ "$code" = "400" ] && grep -q credentials_required "$JAR/moved" || { echo "FAILED: a new address kept the old credentials ($code)"; exit 1; }
RUN2=$(json -d '{"maxRecords":5}' "$BASE/api/v1/jobs/$DAG/runs" | py 'd["dagRunId"]')
conn_used() { call -b "$JAR/c" "$INGEST/ingest/v1/batches" | py '[b["status"] + "|" + (b["error"] or "") for b in d if (b["run_url"] or "").endswith(sys.argv[2])][0]' "$RUN2" | grep '^failed|' | grep -vq 'Create the SAP C4C connection'; }
wait_for "the pull used the connection (and failed on the unreachable test host)" 300 conn_used
json -X DELETE "$BASE/api/v1/connections/$CONN" >/dev/null
$COMPOSE exec -T openbao-init sh -c "BAO_ADDR=http://openbao:8200 BAO_TOKEN=\$(cat /tokens/airflow) bao kv get -mount=repoio connections/$CONN" >/dev/null 2>&1 \
  && { echo "FAILED: the credentials outlived the connection"; exit 1; }
call -b "$JAR/c" "$BASE/api/v1/audit?area=setting" | grep -q 'connection:create'
echo "   ok: one C4C connection per domain, no secret in Postgres, the API or the audit, the pull reads it, delete removes it"

echo "16. Airflow keeps one Fernet key from OpenBao, so a recreated container still reads its Variables"
$COMPOSE exec -T airflow airflow variables set e2e_fernet_probe kept >/dev/null
$COMPOSE up -d --force-recreate --no-deps airflow >/dev/null
af_up() { $COMPOSE exec -T airflow airflow variables get e2e_fernet_probe >/dev/null 2>&1; }
wait_for "Airflow back after a recreate, reading the Variable it wrote before" 300 af_up
[ "$($COMPOSE exec -T airflow airflow variables get e2e_fernet_probe 2>/dev/null | tail -1)" = "kept" ] \
  || { echo "FAILED: a recreated Airflow cannot read its Variables"; exit 1; }
# the pull window lives in the control plane (V14): the e2e pulls recorded where they read from
[ "$($COMPOSE exec -T postgres psql -U ${REPOIO_DB_USER:-repoio} -d repoio -tAc "SELECT count(*) FROM ingest_batch WHERE channel = 'pull' AND pull_since IS NOT NULL")" -ge 1 ] \
  || { echo "FAILED: pulls do not record their window"; exit 1; }
echo "   ok: a recreated Airflow reads its Variables (Fernet key from OpenBao); pull windows in ingest_batch"

echo "17. A stream restart with the same model and flows stages nothing again (openspec/changes/stream-restart)"
SINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
$COMPOSE restart repoio-stream >/dev/null
merged_line() { $COMPOSE logs --since "$SINCE" repoio-stream 2>/dev/null | grep -o 'customer model or flows changed; [0-9]* raw records merged again' | tail -1; }
stream_back() { [ -n "$(merged_line)" ]; }
wait_for "the stream back after a restart, its model and flows read again" 600 stream_back
merged_line
[ "$(merged_line | grep -o '[0-9]*' | head -1)" = "0" ] || { echo "FAILED: a restart staged records again"; exit 1; }
echo "   ok: after a restart no raw record was staged again"
MSINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ)  # the restarted container only: the old one may have been stopped mid-run

echo "18. Table maintenance compacts the stream's tables and the pipeline keeps working (openspec/changes/table-maintenance)"
mlog() { $COMPOSE logs --since "$MSINCE" repoio-stream 2>/dev/null | grep -o 'repoio: maintenance .*'; }
maint_line() { mlog | grep -o 'maintenance staged.customer files [0-9]*->[0-9]*' | tail -1; }
maint_ran() { mlog | grep -q 'maintenance golden.customer_change_log '; }
wait_for "the first maintenance run after the restart" 600 maint_ran
MLOG=$(mlog); echo "$MLOG"
case "$MLOG" in *skipped*) echo "FAILED: a table was skipped"; exit 1;; esac
F=$(maint_line | grep -o '[0-9]*->[0-9]*'); [ "${F#*->}" -le "${F%->*}" ] || { echo "FAILED: staged has more files after maintenance"; exit 1; }
[ "$(sql "SELECT count(*) FROM lake.golden.customer")" -ge 1 ] || { echo "FAILED: golden records unreadable after maintenance"; exit 1; }
echo "   ok: staged files $F, every table maintained, golden records still read"

echo "19. Lake reads come from the cache while the tables are unchanged, and never older than the tables (openspec/changes/lake-read-cache)"
stats_total() { curl -sS --fail-with-body -b "$JAR/c" "$BASE/api/v1/goldenRecords/customer/stats" | python3 -c 'import json,sys; print(json.load(sys.stdin)["total"])'; }
same_total() { [ "$(stats_total)" = "$(sql "SELECT count(*) FROM lake.golden.customer")" ]; }
wait_for "the stats total to match the golden table" 120 same_total
curl -sS --fail-with-body -b "$JAR/c" -o /dev/null "$BASE/api/v1/goldenRecords/customer/stats"
H=$(curl -sS --fail-with-body -b "$JAR/c" -D - -o /dev/null "$BASE/api/v1/goldenRecords/customer/stats" | tr -d '\r' | grep -i '^server-timing:')
echo "   $H"
case "$H" in *cache\;desc=*) ;; *) echo "FAILED: the second read was not answered from the cache"; exit 1;; esac
echo "   ok: the stats total equals the golden table and a repeated read is a cache hit"

echo "20. The match profile reads the staged records: stopword suggestions and the cost of each key (openspec/changes/match-rules-in-model)"
V2=$(json "$BASE/api/v1/models/$MODEL" | python3 -c '
import json, sys
m = json.load(sys.stdin)
print(json.dumps({"repositoryId": m["repositoryId"], "name": "Customers rules", "attributes": m["attributes"], "sourcePriority": ["c4c"],
  "match": {"segmentBy": "account_type", "roles": {"name": {"role": "similar"}, "mobile1": {"role": "identifier"},
            "email": {"role": "identifier"}, "state_id": {"role": "agree"}}, "stopwords": {"name": ["مكتبه"]}}}))')
V2ID=$(json -d "$V2" "$BASE/api/v1/models" | py 'd["id"]')
PROFILE=$(json "$BASE/api/v1/models/$V2ID/match-profile?share=0.25")
echo "   $PROFILE" | cut -c1-400
STAGED=$(sql "SELECT count(*) FROM lake.staged.customer" < /dev/null)  # before the pipe: docker exec would read its stdin
echo "$PROFILE" | python3 -c '
import json, sys
p = json.load(sys.stdin)
staged = int(sys.argv[1])
assert p["total"] == staged, p
kinds = {(b["key"], b["kind"]) for b in p["blocks"]}
assert ("phones", "phone set") in kinds and ("email", "identifier") in kinds and ("name", "words") in kinds, kinds
assert all(b["pairs"] >= 0 and b["largest"] >= 0 for b in p["blocks"]), p["blocks"]
assert isinstance(p["stopwords"].get("name"), list), p["stopwords"]
' "$STAGED" || { echo "FAILED: the match profile"; exit 1; }
echo "   ok: the profile counts the staged records and reports the phone set, the e-mail and the name words"

echo "21. Publishing the rules model: the stream matches by the owner's roles (openspec/changes/match-rules-in-model)"
SINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
json -X POST "$BASE/api/v1/models/$V2ID/publish" | grep -q '"status":"published"' || { echo "FAILED: publishing the rules model"; exit 1; }
wait_for "the stream read the rules model" 600 stream_back  # merged_line from step 17, since the publish
{ head -1 "$FIXTURE"
  echo "E2E-1005,مدرسة المستقبل,05,01112223333,info@future.example,02,الجيزة,2000,10,02"
  echo "E2E-1006,مكتبة النور,02,01299998888,,04,أسيوط,1000,10,01"; } > "$JAR/rules.csv"
call -b "$JAR/c" -F "file=@$JAR/rules.csv;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID" >/dev/null
master_of() { sql "SELECT master_id FROM lake.golden.customer_xref WHERE source_key = 'c4c:$1'" < /dev/null; }
both_linked() { [ -n "$(master_of E2E-1005)" ] && [ -n "$(master_of E2E-1006)" ]; }
wait_for "the two new accounts linked" 600 both_linked
# the merge decision is recorded with the model version that made it: the rules model's
RULES_PAIR=$(sql "SELECT count(*) FROM lake.matched.customer_pairs WHERE model_version LIKE 'Customers rules-v%' AND decision = 'auto_merge' AND (left_uid = 'n:c4c:E2E-1005' OR right_uid = 'n:c4c:E2E-1005')" < /dev/null)
[ "${RULES_PAIR:-0}" -ge 1 ] || { echo "FAILED: no merge decision by the rules model for E2E-1005"; \
  sql "SELECT left_uid, right_uid, match_probability, decision, model_version FROM lake.matched.customer_pairs" < /dev/null; exit 1; }
# same mobile, same e-mail, a name the other contains: the same school
[ "$(master_of E2E-1005)" = "$(master_of E2E-1003)" ] || { echo "FAILED: E2E-1005 is not with E2E-1003"; exit 1; }
# the same name in another state: must agree keeps them apart
[ "$(master_of E2E-1006)" != "$(master_of E2E-1004)" ] || { echo "FAILED: E2E-1006 was merged across states"; exit 1; }
echo "   ok: identifiers merged the school, the must-agree state kept the two bookshops apart"

echo "22. Re-match with the rules model: a preview changes nothing live; applying gives the preview's counts"
live_state() { sql "SELECT concat(CAST(count(*) AS varchar), '|', CAST(max(changed_at) AS varchar)) FROM lake.golden.customer" < /dev/null
               sql "SELECT concat(CAST(count(*) AS varchar), '|', CAST(max(linked_at) AS varchar)) FROM lake.golden.customer_xref" < /dev/null; }
BEFORE=$(live_state)
json -X POST "$BASE/api/v1/models/$V2ID/rematch" | grep -q '"status":"queued"' || { echo "FAILED: starting the re-match preview"; exit 1; }
run_is() { json "$BASE/api/v1/models/$V2ID/rematch" | grep -q "\"status\":\"$1\""; }
run_failed() { json "$BASE/api/v1/models/$V2ID/rematch" | grep -q '"status":"failed"'; }
preview_done() { run_failed || run_is done; }  # a failed run ends the wait; the check below prints it
wait_for "the re-match preview finished" 900 preview_done
run_is done || { echo "FAILED: the re-match preview"; json "$BASE/api/v1/models/$V2ID/rematch"; echo; $COMPOSE logs --tail 80 repoio-runs repoio-stream; exit 1; }
[ "$(live_state)" = "$BEFORE" ] || { echo "FAILED: the preview changed the live golden tables"; echo "$BEFORE"; live_state; exit 1; }
RUN=$(json "$BASE/api/v1/models/$V2ID/rematch")
RUNID=$(echo "$RUN" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
AFTER=$(echo "$RUN" | python3 -c 'import json,sys; r=json.load(sys.stdin); t=r["summary"]["total"]; assert r["canApply"], r; print(t["after"])')
echo "   preview: $(echo "$RUN" | python3 -c 'import json,sys; print(json.load(sys.stdin)["summary"]["total"])')"
# one record of the preview, as the compare page reads it (openspec/changes/rematch-move-compare): its cluster and where
# the cluster's records are now; keys and counts only
SK=$(sql "SELECT source_key FROM lake.rematch.customer_xref ORDER BY source_key LIMIT 1" < /dev/null)
SKM=$(sql "SELECT master_id FROM lake.golden.customer_xref WHERE source_key = '$SK'" < /dev/null)
T0=$(date +%s%N); MOVE=$(json "$BASE/api/v1/rematch/$RUNID/moves?sourceKey=$SK&from=$SKM"); T1=$(date +%s%N)
echo "$MOVE" | python3 -c 'import json,sys; m=json.load(sys.stdin); t=m["together"]; assert m["cluster"] and t["total"] >= 1, m; assert t["total"] == t["fromTo"] + t["fromFrom"] + t["fromOther"] + t["unlinked"], m; assert any(x["sourceKey"] == m["sourceKey"] for x in t["members"]), m' \
  || { echo "FAILED: reading one move of the preview"; echo "$MOVE"; exit 1; }
echo "   ok: one move of the preview reads its cluster ($(echo "$MOVE" | python3 -c 'import json,sys; print(json.load(sys.stdin)["together"]["total"])') records together, read in $(( (T1 - T0) / 1000000 )) ms)"
json -X POST "$BASE/api/v1/rematch/$RUNID/apply" | grep -q '"status":"apply_requested"' || { echo "FAILED: applying the re-match"; exit 1; }
applied() { run_failed || run_is applied; }
wait_for "the re-match applied" 600 applied
run_is applied || { echo "FAILED: the re-match apply"; json "$BASE/api/v1/models/$V2ID/rematch"; echo; $COMPOSE logs --tail 80 repoio-stream; exit 1; }
! json "$BASE/api/v1/rematch/$RUNID/moves?sourceKey=$SK" >/dev/null 2>&1 || { echo "FAILED: an applied preview's moves are still read"; exit 1; }
GOT=$(sql "SELECT count(DISTINCT x.master_id) FROM lake.golden.customer_xref x JOIN lake.staged.customer s ON s.source_key = x.source_key" < /dev/null)
[ "$GOT" = "$AFTER" ] || { echo "FAILED: $GOT golden records after the apply, the preview said $AFTER"; exit 1; }
[ "$(master_of E2E-1005)" = "$(master_of E2E-1003)" ] || { echo "FAILED: the apply split E2E-1005 from E2E-1003"; exit 1; }
# a golden record carries its merge mark (openspec/changes/merged-golden-records): empty on a record not merged
json "$BASE/api/v1/goldenRecords/customer/$(master_of E2E-1003)" | python3 -c 'import json,sys; r=json.load(sys.stdin)["record"]; assert "mergedInto" in r and r["mergedInto"] is None, r' \
  || { echo "FAILED: the golden record has no merge mark field"; exit 1; }
echo "   ok: applied, $GOT golden records as previewed"

echo "22b. Three accounts joined through each other, two of them in different states: a chain for the stewards, not one golden record (openspec/changes/match-chains)"
{ head -1 "$FIXTURE"
  echo "E2E-2001,قرطاسية الواحة الكبرى,02,01277700011,,02,الجيزة,1000,10,01"
  echo "E2E-2002,قرطاسية الواحة الكبرى,02,01277700011,,,,1000,10,01"
  echo "E2E-2003,قرطاسية الواحة الكبرى,02,01277700011,,04,أسيوط,1000,10,01"; } > "$JAR/chain.csv"
call -b "$JAR/c" -F "file=@$JAR/chain.csv;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID" >/dev/null
all_linked() { [ -n "$(master_of E2E-2001)" ] && [ -n "$(master_of E2E-2002)" ] && [ -n "$(master_of E2E-2003)" ]; }
wait_for "the three accounts linked" 600 all_linked
masters_of_chain() { sql "SELECT count(DISTINCT master_id) FROM lake.golden.customer_xref WHERE source_key IN ('c4c:E2E-2001', 'c4c:E2E-2002', 'c4c:E2E-2003')" < /dev/null; }
[ "$(masters_of_chain)" = "3" ] || { echo "FAILED: the chain was merged into $(masters_of_chain)"; exit 1; }
CHAINS="$BASE/api/v1/stewardship/customer/chains"
listed() { json "$CHAINS" | py 'd["total"]' | grep -qx 1; }
wait_for "the chain listed" 60 listed || { json "$CHAINS"; $COMPOSE logs --tail 60 repoio-stream; exit 1; }
json "$CHAINS" | python3 -c '
import json, sys
c = json.load(sys.stdin)["items"][0]
key = [r["sourceKey"][-4:] for r in c["records"]]
group = {k: r["group"] for k, r in zip(key, c["records"])}
assert sorted(key) == ["2001", "2002", "2003"] and c["exact"] and len(c["pairs"]) == 2, c
assert group["2001"] != group["2003"] and group["2002"] in (group["2001"], group["2003"]), group
assert [l["weight"] for l in c["links"] if {key[l["a"]], key[l["b"]]} == {"2001", "2003"}] == [None], c["links"]
for p in c["pairs"]:
    print(p["pairId"], "confirm" if c["records"][p["a"]]["group"] == c["records"][p["b"]]["group"] else "reject")
' > "$JAR/split.txt" || { echo "FAILED: the split of the chain"; json "$CHAINS"; exit 1; }
while read -r P A; do json -d "{\"action\":\"$A\"}" "$BASE/api/v1/stewardship/customer/pairs/$P" >/dev/null < /dev/null; done < "$JAR/split.txt"
two_left() { [ "$(masters_of_chain)" = "2" ] && json "$CHAINS" | py 'd["total"]' | grep -qx 0; }
wait_for "the split applied" 240 two_left || { masters_of_chain; json "$CHAINS"; exit 1; }
echo "   ok: not merged alone, the best split suggested, accepted as ordinary decisions: two golden records"

echo "23. Training a draft's match weights from the data (openspec/changes/match-training)"
V3ID=$(json "$BASE/api/v1/models/$V2ID" | python3 -c '
import json, sys
m = json.load(sys.stdin)
print(json.dumps({"repositoryId": m["repositoryId"], "name": "Customers trained", "attributes": m["attributes"],
                  "sourcePriority": m["sourcePriority"], "match": m["match"]}))' | json -X POST "$BASE/api/v1/models" -d @- \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
json -X POST "$BASE/api/v1/models/$V3ID/train" | grep -q '"status":"queued"' || { echo "FAILED: starting the training"; exit 1; }
trained() { json "$BASE/api/v1/models/$V3ID/train" | grep -q '"status":"\(done\|failed\)"'; }
wait_for "the training finished" 600 trained
json "$BASE/api/v1/models/$V3ID/train" | python3 -c '
import json, sys
t = json.load(sys.stdin)
assert t["status"] == "done", t
w, q = t["result"]["weights"], t["result"]["quality"]
assert w["comparisons"] and all(lv["m"] is not None and lv["u"] is not None for c in w["comparisons"].values() for lv in c), w
print("   ok: weights for", ", ".join(sorted(w["comparisons"])), "on", t["records"], "records; decided pairs measured:", q.get("pairs"))
' || { echo "FAILED: the training"; json "$BASE/api/v1/models/$V3ID/train"; echo; $COMPOSE logs --tail 80 repoio-runs repoio-stream; exit 1; }
# thresholds suggested from the decided pairs (openspec/changes/threshold-suggestion): the trial has only a few
json "$BASE/api/v1/models/$V3ID/threshold-suggestion?wrongMerge=10&missed=5" | python3 -c '
import json, sys
s = json.load(sys.stdin)
# weights a training does not keep (seven records teach little) leave the version untrained
assert s["state"] == ("few_decisions" if sys.argv[1] == "True" else "not_trained") and "suggested" not in s, (s, sys.argv[1])
print("   ok: no thresholds suggested from", s.get("confirmed", 0) + s.get("rejected", 0), "decided pairs, and said why:", s["state"])
' "$(json "$BASE/api/v1/models/$V3ID/train" | py 'd["result"]["saved"]')" || { echo "FAILED: the threshold suggestion"; json "$BASE/api/v1/models/$V3ID/threshold-suggestion"; exit 1; }

echo "24. The unfiltered list and the statistics come from the stream's summary, with the same answers (openspec/changes/console-read-path §3)"
# total and active: a merge changes the second alone, and the summary follows it a moment later
summary_current() { [ "$(json "$BASE/api/v1/goldenRecords/customer/stats" | py '"%s|%s" % (d["total"], d["active"])')" = "$(sql "SELECT concat(cast(count(*) AS varchar), '|', cast(count_if(status = 'Active') AS varchar)) FROM lake.golden.customer" < /dev/null)" ]; }
wait_for "the summary to count the golden table" 120 summary_current
NEWEST=$(sql "SELECT master_id FROM lake.golden.customer ORDER BY changed_at DESC, master_id LIMIT 1" < /dev/null)
ACTIVE=$(sql "SELECT count(*) FROM lake.golden.customer WHERE status = 'Active'" < /dev/null)
json "$BASE/api/v1/goldenRecords/customer/stats" | python3 -c '
import json, sys
s = json.load(sys.stdin)
assert s.get("summaryAt"), s
assert s["active"] == int(sys.argv[1]), (s, sys.argv[1])
' "$ACTIVE" || { echo "FAILED: the statistics from the summary"; exit 1; }
json "$BASE/api/v1/goldenRecords/customer?limit=20&facet=account_type" | python3 -c '
import json, sys
p = json.load(sys.stdin)
assert p.get("summaryAt") and p["items"], p
assert p["items"][0]["masterId"] == sys.argv[1], (p["items"][0]["masterId"], sys.argv[1])
assert p["tabTotal"] == p["total"] and sum(p["bySource"].values()) >= 1 and "account_type" in p["facets"], p
' "$NEWEST" || { echo "FAILED: the unfiltered list from the summary"; exit 1; }
json "$BASE/api/v1/goldenRecords/customer?q=E2E&limit=5" | python3 -c '
import json, sys
p = json.load(sys.stdin)
assert "summaryAt" not in p, p
' || { echo "FAILED: a filtered list must read the table"; exit 1; }
echo "   ok: statistics and the unfiltered list from the summary, the newest record first; a search reads the table"

echo "25. Timed on 500,000 golden records: the unfiltered list and the statistics under 500 ms, guarded at one second on the shared runner (console-read-path §4)"
# written by Spark in the stream container, as the stream writes golden records: Spark follows the table's layout (step
# 18 set it: sorted by master ID, 32 MB files of 4 MB row groups, a bloom filter on master ID), so a lookup reads what
# it reads on the VM. Trino would write one file in its own sizes.
$COMPOSE exec -T repoio-stream sh -c 'cat > /tmp/synthetic_golden.py' <<'PY'
from pyspark.sql import SparkSession, functions as F
s = SparkSession.builder.getOrCreate()
t = s.table("lake.golden.customer")
i = F.col("id")
made = {"master_id": F.concat(F.lit("GR-C-9"), F.lpad(i.cast("string"), 6, "0")),
        # named, with a phone each, for the search of step 30
        "name": F.concat(F.lit("مكتبة تجريبية رقم "), i.cast("string")), "mobile1": F.concat(F.lit("+2010"), F.lpad(i.cast("string"), 8, "0")),
        "status": F.when(i % 20 == 0, F.lit("Deactivated")).otherwise(F.lit("Active")),
        "quality_score": (F.lit(60) + i % 40).cast("double"),
        "source_keys": F.array(F.concat(F.lit("syn:"), i.cast("string"))),
        "created_at": F.timestamp_seconds(F.lit(1767225600) + i), "changed_at": F.timestamp_seconds(F.lit(1767225600) + i)}
rows = s.range(1, 500001).select(*[(made[f.name] if f.name in made else F.lit(None)).cast(f.dataType).alias(f.name)
                                   for f in t.schema.fields])
rows.writeTo("lake.golden.customer").append()
PY
OUT=$($COMPOSE exec -T repoio-stream bash -c '. /opt/repoio/spark-args.sh; spark-submit --master "local[1]" --driver-memory 1g "${SPARK_ARGS[@]}" /tmp/synthetic_golden.py' \
  < /dev/null 2>&1) || { echo "FAILED: writing the synthetic records: $(echo "$OUT" | grep -v '^\s*at ' | tail -5)"; exit 1; }
[ "$(sql "SELECT count(*) FROM lake.golden.customer WHERE master_id LIKE 'GR-C-9%'" < /dev/null)" = "500000" ] \
  || { echo "FAILED: writing the 500,000 synthetic golden records"; exit 1; }
FILES=$(sql 'SELECT count(*) FROM lake.golden."customer$files"' < /dev/null)
SORTED=$($COMPOSE exec -T trino trino --execute "SHOW CREATE TABLE lake.golden.customer" 2>/dev/null < /dev/null | grep -c "sorted_by" || true)
echo "   golden.customer: $FILES data files, sort order declared: $SORTED"
wait_for "the summary to count the 500,000 records" 300 summary_current
# GitHub's shared runner is not a benchmark: the same read took 340 to 771 ms from one run to the next. So CI guards
# against a clear slowdown only (over a second, as the 911 ms of an unsorted table was), on the median of five reads
# that each miss the service's cache (another page size, another record); the 300 / 500 ms targets are measured on the
# VM (approved by the product owner 2026-12-16)
ms() { curl -sS --fail-with-body -b "$JAR/c" -o /dev/null -w '%{time_total}\n' "$1"; }
median() { sort -n | sed -n 3p | python3 -c 'import sys; print(round(float(sys.stdin.read()) * 1000))'; }
T_LIST=$(for k in 50 49 48 47 46; do ms "$BASE/api/v1/goldenRecords/customer?limit=$k"; done | median)
T_STATS=$(for k in 1 2 3 4 5; do ms "$BASE/api/v1/goldenRecords/customer/stats"; done | median)
T_REC=$(for k in 100001 200002 300003 400004 250000; do ms "$BASE/api/v1/goldenRecords/customer/GR-C-9$(printf %06d $k)"; done | median)
# the helicopter view (openspec/changes/ontology-helicopter-view): from the summary only
T_MAP=$(for k in 1 2 3 4 5; do ms "$BASE/api/v1/goldenRecords/customer/map"; done | median)
# a grouping the user picks is counted live over the golden table (a read the user starts): its own, wider guard
T_GROUP=$(for k in 1 2 3 4 5; do ms "$BASE/api/v1/goldenRecords/customer/map?custom=true&by=state_id&by=city&shared=mobile1&n=$k"; done | median)
T_HELD=$(for k in 1 2 3 4 5; do ms "$BASE/api/v1/stewardship/customer/quarantine?by=state_id&limit=150&n=$k"; done | median)
echo "   held records in their groups: ${T_HELD} ms (median of five)"
[ "$T_HELD" -le 2000 ] || { echo "FAILED: held records in groups took $T_HELD ms on the median (CI guard 2000 ms)"; exit 1; }
echo "   median of five uncached reads: list ${T_LIST} ms, statistics ${T_STATS} ms, a record ${T_REC} ms, the map ${T_MAP} ms, a regrouping ${T_GROUP} ms"
for t in "list $T_LIST" "statistics $T_STATS" "record $T_REC" "map $T_MAP"; do
  set -- $t
  [ "$2" -le 1000 ] || { echo "FAILED: the $1 took $2 ms on the median (CI guard 1000 ms)"; exit 1; }
done
[ "$T_GROUP" -le 5000 ] || { echo "FAILED: a regrouping took $T_GROUP ms on the median (CI guard 5000 ms)"; exit 1; }
# links the user picks (an attribute naming another golden record), resolved over every domain: a read the user starts
T_LINKS=$(for k in 1 2 3 4 5; do ms "$BASE/api/v1/goldenRecords/customer/links?field=account_type&n=$k"; done | median)
echo "   links resolved over every domain: ${T_LINKS} ms (median of five)"
[ "$T_LINKS" -le 5000 ] || { echo "FAILED: links took $T_LINKS ms on the median (CI guard 5000 ms)"; exit 1; }
# the stars of a page of 50 records, asked for after the page shows (openspec/changes/record-rating)
T_RATE=$(for k in 1 2 3 4 5; do ms "$BASE/api/v1/goldenRecords/customer/ratings?$(for i in $(seq 1 50); do printf 'id=GR-C-9%06d&' $((k * 90000 + i)); done)"; done | median)
echo "   the ratings of 50 records: ${T_RATE} ms (median of five)"
[ "$T_RATE" -le 1500 ] || { echo "FAILED: the ratings took $T_RATE ms on the median (CI guard 1500 ms)"; exit 1; }
echo "   ok: no slowdown on 500,000 records"

echo "26. Two source tables are linked: suggested, checked, saved on both (openspec/changes/source-table-model-view)"
python3 - "$JAR" <<'PY'
import csv, sys
def write(name, head, rows):
    with open(f"{sys.argv[1]}/{name}.csv", "w", newline="") as f:
        csv.writer(f).writerows([head] + rows)
write("people", ["EmployeeCode", "FullName"], [[f"E2E{100 + i}", f"Person {i}"] for i in range(12)])
write("teams", ["TeamNo", "ManagerCode"], [[f"T{i}", f"E2E{100 + i}"] for i in range(10)] + [["T98", "E2E999"], ["T99", ""]])
PY
call -b "$JAR/c" -F "file=@$JAR/people.csv;type=text/csv" "$INGEST/ingest/v1/employee/files?source=e2e_people&key=EmployeeCode" >/dev/null
call -b "$JAR/c" -F "file=@$JAR/teams.csv;type=text/csv" "$INGEST/ingest/v1/employee/files?source=e2e_teams&key=TeamNo" >/dev/null
raw_people() { [ "$(sql "SELECT count(DISTINCT source_key) FROM lake.raw.employee WHERE source_system IN ('e2e_people', 'e2e_teams')" < /dev/null)" = "24" ]; }
wait_for "both tables in raw.employee" 300 raw_people
SA="$BASE/api/v1/source-associations"
T_SUG=$(ms "$SA/suggestions?domain=employee&source=e2e_teams" | python3 -c 'print(round(float(input()) * 1000))')
json "$SA/suggestions?domain=employee&source=e2e_teams" | py '[(x["to"]["source"], x["fromColumn"], x["toColumn"]) for x in d][0]' \
  | grep -q "('e2e_people', 'ManagerCode', 'EmployeeCode')" || { echo "FAILED: the shared key is not the first suggestion"; json "$SA/suggestions?domain=employee&source=e2e_teams"; exit 1; }
LINK='{"from":{"domain":"employee","source":"e2e_teams"},"to":{"domain":"employee","source":"e2e_people"},"relation":"many_to_one","pairs":[{"from":"ManagerCode","to":"EmployeeCode","compare":"exact"}]}'
[ "$(json -d "$LINK" "$SA/check" | py '(d["sampled"], d["linked"], d["unmatched"], d["several"], d["empty"])')" = "(12, 10, 1, 0, 1)" ] \
  || { echo "FAILED: the check counts $(json -d "$LINK" "$SA/check")"; exit 1; }
json -d "$(printf '%s' "$LINK" | sed 's/"compare":"exact"/"compare":"fuzzy","minSimilarity":100/')" "$SA/check" | grep -q '"linked":10'
json -d "$LINK" "$SA" >/dev/null
[ "$(json "$SA?domain=employee&source=e2e_people" | py 'len(d)')" = "1" ] || { echo "FAILED: the link is not on its other table"; exit 1; }
# the columns the link brings (source-table-model-view §6): on the ten records with one manager, not on the others
json "$SA/columns?domain=employee&source=e2e_teams" | python3 -c '
import json, sys
d = json.load(sys.stdin)
l = d["links"][0]
assert (d["sampled"], l["state"], l["linked"], l["several"]) == (12, "ok", 10, 0), d["links"]
keys = [c["key"] for c in d["columns"]]
assert keys and all(k.startswith("e2e_people.employee.") for k in keys) and "e2e_people.employee.EmployeeCode" not in keys, keys
assert sum(1 for r in d["rows"] if any(r.get(k) for k in keys)) == 10, d["rows"][:3]
print("   ok: %d linked columns on the table, values on 10 of its 12 records" % len(keys))' || { echo "FAILED: the linked columns"; exit 1; }
T_LC=$(for k in 1 2 3 4 5; do ms "$SA/columns?domain=employee&source=e2e_teams&n=$k"; done | median)
echo "   linked columns read in ${T_LC} ms (median of five)"
[ "$T_LC" -le 3000 ] || { echo "FAILED: the linked columns took $T_LC ms on the median (CI guard 3000 ms)"; exit 1; }
T_SA=$(for k in 1 2 3 4 5; do ms "$SA?domain=employee&source=e2e_people"; done | median)
echo "   ok: suggested in ${T_SUG} ms, checked, saved; the page reads its links in ${T_SA} ms (median of five)"
[ "$T_SA" -le 1000 ] || { echo "FAILED: reading a table's links took $T_SA ms on the median (CI guard 1000 ms)"; exit 1; }

echo "27. A steward's reference list and template, a requester's request, a new golden record (openspec/changes/reference-data, request-templates)"
printf 'employee_id,name_ar,name_en,email,job_title_en,job_title_ar,team_id,manager_email\nE2E-%s-3,مراجع,Reviewer,rev.%s@example.com,,,,\n' "$TAG" "$TAG" > "$JAR/u2.csv"
R=$(call -b "$JAR/c" -H 'Content-Type: text/csv' --data-binary @"$JAR/u2.csv" "$BASE/api/v1/users/import?commit=true")
call -b "$JAR/c" -X PUT -H 'Content-Type: application/json' -d '{"roles":["STEWARD"]}' "$BASE/api/v1/users/$(echo "$R" | py 'd["rows"][0]["userId"]')/roles" >/dev/null
call -c "$JAR/t" -H 'Content-Type: application/json' -d "{\"username\":\"rev.$TAG@example.com\",\"password\":\"$(echo "$R" | py 'd["rows"][0]["temporaryPassword"]')\"}" "$BASE/api/v1/auth/signin" >/dev/null
# as <cookie jar> <curl arguments>: a JSON call by one of the users
as() { local who=$1; shift; call -b "$JAR/$who" -H 'Content-Type: application/json' "$@"; }
[ "$(as s "$BASE/api/v1/request-templates")" = "[]" ] || { echo "FAILED: a template shipped with the platform"; exit 1; }
LIST=$(as s -d "{\"nameAr\":\"المحافظات\",\"nameEn\":\"Governorates\",\"kind\":\"flat\",\"scope\":[{\"domain\":\"customer\",\"system\":\"c4c\"}],\"backup\":\"rev.$TAG@example.com\"}" "$BASE/api/v1/refdata/lists" | py 'd["code"]')
printf 'code,name_ar,name_en\n01,القاهرة,Cairo\n02,الإسكندرية,Alexandria\n' > "$JAR/gov.csv"
call -b "$JAR/s" -H 'Content-Type: text/csv' --data-binary @"$JAR/gov.csv" "$BASE/api/v1/refdata/lists/$LIST/upload?commit=true&file=gov.csv" | grep -q '"added":2'
BATCH=$(as s "$BASE/api/v1/refdata/lists/$LIST" | py 'd["list"]["open"]["id"]')
as t -d '{}' "$BASE/api/v1/refdata/lists/$LIST/batches/$BATCH/approve" >/dev/null
BODY="{\"en\":\"New customer\",\"ar\":\"عميل جديد\",\"target\":\"c4c\",\"sections\":[{\"id\":\"s1\",\"en\":\"Details\",\"ar\":\"التفاصيل\",\"fields\":[{\"path\":\"name\"},{\"path\":\"mobile1\",\"required\":true},{\"path\":\"governorate\",\"list\":\"$LIST\"},{\"path\":\"c:branches\",\"maxRows\":3,\"unique\":[\"gov\"]}]}],\"settings\":{\"matchCheck\":true,\"matchFields\":[\"name\",\"mobile1\"]},\"customFields\":[{\"key\":\"branches\",\"en\":\"Branches\",\"ar\":\"الفروع\",\"type\":\"array\",\"columns\":[{\"path\":\"gov\",\"en\":\"Governorate\",\"ar\":\"المحافظة\",\"type\":\"ref\",\"list\":\"$LIST\",\"required\":true},{\"path\":\"staff\",\"en\":\"Staff\",\"ar\":\"الموظفون\",\"type\":\"number\"}]}]}"
TPL=$(as s -d "{\"domain\":\"customer\",\"type\":\"create\",\"body\":$BODY}" "$BASE/api/v1/request-templates" | py 'd["template"]["id"]')
as s -X POST "$BASE/api/v1/request-templates/$TPL/submit" >/dev/null
as t -X POST "$BASE/api/v1/request-templates/$TPL/approve" >/dev/null
as s -X POST "$BASE/api/v1/request-templates/$TPL/publish" >/dev/null
CK="$BASE/api/v1/request-templates/$TPL/check"
# the same phone written another way is a possible duplicate; the request is refused until the requester says why not
as r -d '{"payload":{"name":"مدرسة جديدة","mobile1":"01001234567","governorate":"01"}}' "$CK" | tee "$JAR/dup.json" | grep -q '"fields":\["mobile1"\]' \
  || { echo "FAILED: the duplicate check: $(cat "$JAR/dup.json")"; exit 1; }
req() { curl -sS -b "$JAR/r" -H 'Content-Type: application/json' -d "{\"type\":\"Create\",\"repository\":\"customer-master\",\"template\":\"$TPL\",\"payload\":$1,\"custom\":${2:-{\}}}" "$BASE/api/v1/changeRequests"; }
req '{"name":"مدرسة جديدة","mobile1":"01001234567","governorate":"01"}' | grep -q possible_duplicate
req '{"name":"مدرسة جديدة","mobile1":"01555000111","governorate":"99"}' | grep -q invalid_payload
# a table of the request (openspec/changes/request-tables): each row checked, the right ones kept for the approver
NEWC='{"name":"مدرسة المستقبل الجديدة","mobile1":"01555000111","governorate":"02"}'
req "$NEWC" '{"branches":[{"gov":"01","staff":"4"},{"gov":"99"},{"gov":"01"}]}' | py 'sorted(x["rule"] for x in d["errors"])' | grep -qx "\['format', 'unique'\]" || { echo "FAILED: a bad row was not refused"; exit 1; }
CID=$(req "$NEWC" '{"branches":[{"gov":"01","staff":"4"},{"gov":"02"}]}' | py 'd["id"]')
[ "$(as s "$BASE/api/v1/changeRequests/$CID" | py '[r["gov"] for r in d["custom"]["branches"]]')" = "['01', '02']" ] || { echo "FAILED: the approver does not see the rows"; exit 1; }
as r -H 'If-Match: "1"' -X POST "$BASE/api/v1/changeRequests/$CID/submit" >/dev/null
# the steward's tray names the request, the requester's does not; a comment reaches the requester
has() { as "$1" "$BASE/api/v1/notifications" | py "sorted(set(x['kind'] for x in d if x['subject'] == '$2'))"; }
NR=$(as r "$BASE/api/v1/changeRequests/$CID" | py 'd["crNumber"]')
[ "$(has s "$NR")$(has r "$NR")" = "['request'][]" ] || { echo "FAILED: the trays hold $(has s "$NR") and $(has r "$NR")"; exit 1; }
as s -d '{"body":"is the phone checked?"}' "$BASE/api/v1/changeRequests/$CID/comments" >/dev/null
[ "$(has r "$NR")" = "['comment']" ] || { echo "FAILED: the comment did not reach the requester"; exit 1; }
T_TRAY=$(for k in 1 2 3 4 5; do ms "$BASE/api/v1/notifications"; done | median)
echo "   ok: the request and the comment are in the right trays, read in ${T_TRAY} ms (median of five)"
[ "$T_TRAY" -le 500 ] || { echo "FAILED: the tray took $T_TRAY ms on the median (CI guard 500 ms)"; exit 1; }
as s -H 'If-Match: "2"' -d '{"comment":"ok"}' "$BASE/api/v1/changeRequests/$CID/approve" >/dev/null
wait_for "the template's request Deployed" 600 deployed
NEW=$(sql "SELECT mobile1 || '|' || governorate FROM lake.golden.customer WHERE name = 'مدرسة المستقبل الجديدة'" < /dev/null)
[ "$NEW" = "+201555000111|02" ] || { echo "FAILED: the new golden record holds '$NEW'"; exit 1; }
ck() { curl -sS --fail-with-body -b "$JAR/r" -H 'Content-Type: application/json' -o /dev/null -w '%{time_total}\n' -d "{\"payload\":{\"name\":\"مدرسة $1\",\"mobile1\":\"0155500022$1\"}}" "$CK"; }
T_DUP=$(for k in 1 2 3 4 5; do ck $k; done | median)
echo "   ok: list approved, template published, duplicate held, the request is a golden record; the duplicate check on 500,000 records took ${T_DUP} ms (median of five)"
[ "$T_DUP" -le 3000 ] || { echo "FAILED: the duplicate check took $T_DUP ms on the median (CI guard 3000 ms)"; exit 1; }

echo "28. An announcement for the stewards, a post with a mention, and who sees what in Feeds (openspec/changes/feeds-announcements)"
FROM=$(date -u -d '1 minute ago' +%Y-%m-%dT%H:%M:%SZ)
as c -d "{\"type\":\"info\",\"titleEn\":\"E2E notice\",\"titleAr\":\"إعلان تجربة\",\"audience\":\"role\",\"role\":\"STEWARD\",\"from\":\"$FROM\",\"pinned\":true,\"publish\":true}" "$BASE/api/v1/announcements" >/dev/null
anns() { as "$1" "$BASE/api/v1/announcements/current" | py 'len(d)'; }
[ "$(anns s)$(anns r)" = "10" ] || { echo "FAILED: the announcement reaches $(anns s) of the stewards' and $(anns r) of the requesters' pages"; exit 1; }
FEED="$BASE/api/v1/feeds"
POST=$(as s -d "{\"domain\":\"customer\",\"body\":\"E2E post, @rev.$TAG@example.com please look\"}" "$FEED/posts" | py 'd["key"]')
[ "$(has t "$POST")" = "['feedMention']" ] || { echo "FAILED: the mention did not reach its person"; exit 1; }
[ "$(as r "$FEED?q=$NR" | py 'len(d["items"]) > 0')" = "True" ] || { echo "FAILED: a requester's own request is not in their feed"; exit 1; }
[ "$(as r "$FEED?type=match" | py 'd["items"]')" = "[]" ] || { echo "FAILED: a requester sees the stewards' decisions"; exit 1; }
# the golden record of step 10 changed by a request: its change shows once it is followed, and not before
FR="$FEED/records"
[ "$(as s "$FR")" = "[]" ] || { echo "FAILED: changes of records nobody follows"; exit 1; }
as s -X PUT -d "{\"domains\":[],\"records\":[\"$MID\"],\"saved\":[]}" "$FEED/preferences" >/dev/null
[ "$(as s "$FR" | py 'len(d) > 0 and all(x["record"] == "'"$MID"'" for x in d) and any(f["field"] == "email" for x in d for f in x["fields"])')" = "True" ] \
  || { echo "FAILED: the followed record's changes: $(as s "$FR" | head -c 600)"; exit 1; }
as s "$FR" | grep -q "steward@shorouk" && { echo "FAILED: a restricted value reached the feed"; exit 1; }
as c -X PUT -d "{\"domains\":[],\"records\":[\"$MID\"],\"saved\":[]}" "$FEED/preferences" >/dev/null
T_FR=$(for k in 1 2 3 4 5; do ms "$FR?n=$k"; done | median)
echo "   ok: changes of a followed record only, masked, read in ${T_FR} ms (median of five)"
[ "$T_FR" -le 1500 ] || { echo "FAILED: the followed records took $T_FR ms on the median (CI guard 1500 ms)"; exit 1; }
T_FEED=$(for k in 1 2 3 4 5; do ms "$FEED"; done | median)
echo "   ok: the announcement and the mention reached the right people, the feed read in ${T_FEED} ms (median of five)"
[ "$T_FEED" -le 500 ] || { echo "FAILED: the feed took $T_FEED ms on the median (CI guard 500 ms)"; exit 1; }

echo "29. A steward's data quality test holds what fails it, and is measured on 500,000 records (openspec/changes/data-quality-tests-m3)"
DQ="$BASE/api/v1/dq"
dqt() { printf '{"domain":"customer","level":"repository","column":"mobile1","check":"pattern","nameAr":"موبايل مصري","nameEn":"E2E mobile","params":{"regex":"[+]201[0-9]{9}"},"threshold":99,"severity":"%s","submit":%s}' "$1" "$2"; }
# tried on sample records by the stream's own engine; the attribute is confidential, so its examples are masked
as s -d "$(dqt quarantine false)" "$DQ/tests/preview" | tee "$JAR/try.json" | py 'd["sample"] > 0 and d["checked"] > 0 and all(x is None or "•" in x for x in d["examples"])' | grep -qx True \
  || { echo "FAILED: the preview: $(cat "$JAR/try.json")"; exit 1; }
trial() { curl -sS --fail-with-body -b "$JAR/s" -H 'Content-Type: application/json' -o /dev/null -w '%{time_total}\n' -d "$(dqt quarantine false)" "$DQ/tests/preview"; }
T_TRY=$(for k in 1 2 3 4 5; do trial; done | median)
echo "   ok: a test tried on sample records in ${T_TRY} ms (median of five)"
[ "$T_TRY" -le 5000 ] || { echo "FAILED: the preview took $T_TRY ms on the median (CI guard 5000 ms)"; exit 1; }
# it can hold records: another steward approves it, never its author
T=$(as s -d "$(dqt quarantine true)" "$DQ/tests"); TID=$(echo "$T" | py 'd["id"]')
[ "$(echo "$T" | py 'd["open"]["status"], d["live"]')" = "('inReview', None)" ] || { echo "FAILED: a test that holds records did not wait: $T"; exit 1; }
[ "$(has t "$TID")$(has s "$TID")" = "['dqTest'][]" ] || { echo "FAILED: the trays hold $(has t "$TID") and $(has s "$TID")"; exit 1; }
curl -sS -b "$JAR/s" -H 'Content-Type: application/json' -d '{"revision":1}' "$DQ/tests/$TID/approve" | grep -q own_work || { echo "FAILED: an author approved their own test"; exit 1; }
as t -d '{"revision":1}' "$DQ/tests/$TID/approve" >/dev/null
gate_has() { as s "$BASE/api/v1/stewardship/customer/quarantine?limit=1" | py '[r["nameEn"] for r in d["rules"] if r["id"] == "test_'"$TID"'"]' | grep -qx "\['E2E mobile'\]"; }
wait_for "the gate to take the approved test, named as its author named it" 120 gate_has
# a landline is no mobile: held by the test; the other account goes on
{ head -1 "$FIXTURE"; echo 'E2E-DQ-1,مكتبة الاختبار,02,0223456789,,01,القاهرة,1000,10,01'; echo 'E2E-DQ-2,مكتبة التجربة,02,01098765432,,01,القاهرة,1000,10,01'; echo 'E2E-DQ-3,,02,01077778888,,01,القاهرة,1000,10,01'; } > "$JAR/dq.csv"
call -b "$JAR/c" -F "file=@$JAR/dq.csv;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID" >/dev/null
held_by_test() { [ "$(sql "SELECT count(*) FROM lake.quarantine.customer WHERE source_key = 'c4c:E2E-DQ-1' AND status = 'open' AND contains(dq_failures, 'test_$TID')")" = "1" ]; }
wait_for "the failing record in Quarantine because of the test" 300 held_by_test
went_on() { [ "$(sql "SELECT count(*) FROM lake.staged.customer WHERE source_key = 'c4c:E2E-DQ-2'")" = "1" ]; }
wait_for "the record that passes, staged" 120 went_on
# no rule but the ones people set (openspec/changes/rules-by-users): without a name, and nobody asked for one, it is mastered
nameless() { [ "$(sql "SELECT count(*) FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-DQ-3') AND name IS NULL")" = "1" ]; }
wait_for "the record without a name, mastered" 300 nameless
[ "$(sql "SELECT count(*) FROM lake.quarantine.customer q CROSS JOIN UNNEST(q.dq_failures) f(id) WHERE q.source_key LIKE 'c4c:E2E%' AND f.id NOT LIKE 'test_%' AND f.id NOT LIKE '%_required'")" = "0" ] \
  || { echo "FAILED: a rule nobody set held a record"; exit 1; }
[ "$(as s "$DQ/tests/$TID/failing" | py 'd["held"]')" -ge 1 ] || { echo "FAILED: the test's page does not show what it holds"; exit 1; }
# corrected and run again (openspec/changes/held-record-correction): it passes, keeps the correction while the source says the same,
# and follows the source as soon as it says something else
HELD="$BASE/api/v1/stewardship/customer/quarantine"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/s" -H 'Content-Type: application/json' -d '{"action":"correct","comment":"x","values":{"fax":"1"}}' "$HELD/c4c:E2E-DQ-1")
[ "$code" = "400" ] || { echo "FAILED: a value for an attribute the model has not gave $code"; exit 1; }
as s -d '{"action":"correct","comment":"called the shop","values":{"mobile1":"01011112222"}}' "$HELD/c4c:E2E-DQ-1" >/dev/null
mobile_is() { [ "$(sql "SELECT mobile1 FROM lake.golden.customer WHERE contains(source_keys, 'c4c:E2E-DQ-1')")" = "$1" ]; }
wait_for "the corrected record mastered with its new mobile" 300 mobile_is +201011112222
[ "$(sql "SELECT max(status) FROM lake.quarantine.customer WHERE source_key = 'c4c:E2E-DQ-1'")" = "fixed" ] || { echo "FAILED: the corrected record is still held"; exit 1; }
upload_dq() { call -b "$JAR/c" -F "file=@$JAR/dq.csv;type=text/csv" "$INGEST/ingest/v1/customer/files?source=c4c&key=Account%20ID" >/dev/null; }
city_is() { [ "$(sql "SELECT city FROM lake.staged.customer WHERE source_key = 'c4c:E2E-DQ-1'")" = "$1" ]; }
sed -i 's/^\(E2E-DQ-1,.*\)القاهرة/\1حلوان/' "$JAR/dq.csv"; upload_dq
wait_for "the same mobile from the source, with another city" 300 city_is حلوان
mobile_is +201011112222 || { echo "FAILED: the correction was lost while the source did not change"; exit 1; }
sed -i 's/0223456789/01033334444/' "$JAR/dq.csv"; upload_dq
wait_for "the source's own fix takes over" 300 mobile_is +201033334444
echo "   ok: corrected, kept while the source says the same, given up when it says something else"
# measured over the whole table: 500,000 synthetic staged records, one in a hundred with a landline
$COMPOSE exec -T repoio-stream sh -c 'cat > /tmp/synthetic_staged.py' <<'PY'
from pyspark.sql import SparkSession, functions as F
s = SparkSession.builder.getOrCreate()
t = s.table("lake.staged.customer")
i = F.col("id")
n = F.lpad(i.cast("string"), 8, "0")
made = {"source_key": F.concat(F.lit("syn:"), i.cast("string")), "source_system": F.lit("syn"), "source_id": i.cast("string"), "name": F.concat(F.lit("Synthetic "), i.cast("string")),
        "mobile1": F.when(i % 100 == 0, F.concat(F.lit("+202"), n)).otherwise(F.concat(F.lit("+2010"), n)), "received_at": F.current_timestamp()}
s.range(1, 500001).select(*[(made[f.name] if f.name in made else F.lit(None)).cast(f.dataType).alias(f.name) for f in t.schema.fields]) \
    .writeTo("lake.staged.customer").append()
PY
OUT=$($COMPOSE exec -T repoio-stream bash -c '. /opt/repoio/spark-args.sh; spark-submit --master "local[1]" --driver-memory 1g "${SPARK_ARGS[@]}" /tmp/synthetic_staged.py' \
  < /dev/null 2>&1) || { echo "FAILED: writing the synthetic records: $(echo "$OUT" | grep -v '^\s*at ' | tail -5)"; exit 1; }
idle() { [ "$(as s "$DQ/tests/$TID" | py 'd["running"]')" = "False" ]; }
wait_for "the run made when the test started" 300 idle
as s -d "{\"tests\":[$TID]}" "$DQ/runs" >/dev/null
START=$(date +%s)
measured() { as s "$DQ/tests/$TID" | py 'bool(d["results"]) and d["results"][-1]["kind"] == "manual" and d["results"][-1]["checked"] >= 500000 and 98.9 < d["results"][-1]["passRate"] < 99.1' | grep -qx True; }
wait_for "the whole table measured" 420 measured || { as s "$DQ/tests/$TID" | py 'd["results"]'; $COMPOSE logs --tail 40 repoio-runs; exit 1; }
echo "   ok: 500,000 records measured within $(( $(date +%s) - START )) s of Run now: $(as s "$DQ/tests/$TID" | py '"%s failed of %s" % (d["results"][-1]["failed"], d["results"][-1]["checked"])')"
T_DQ=$(for k in 1 2 3 4 5; do ms "$DQ/tests"; done | median)
T_FAIL=$(for k in 1 2 3 4 5; do curl -sS --fail-with-body -b "$JAR/s" -o /dev/null -w '%{time_total}\n' "$DQ/tests/$TID/failing"; done | median)
echo "   ok: the tests listed in ${T_DQ} ms, the failing records read in ${T_FAIL} ms (median of five)"
[ "$T_DQ" -le 500 ] && [ "$T_FAIL" -le 3000 ] || { echo "FAILED: the test pages are slow (CI guards 500 and 3000 ms)"; exit 1; }

echo "30. The top bar's search: golden records by any spelling, phone or ID, and who finds what (openspec/changes/global-search)"
SE="$BASE/api/v1/search"
# look <user> <words> [more curl arguments]: type:id of what is found, the best first
look() { local who=$1 q=$2; shift 2; as "$who" -G --data-urlencode "q=$q" --data-urlencode "limit=20" "$@" "$SE" | py '" ".join(h["type"] + ":" + h["id"] for h in d["hits"])'; }
sees() { look "$@" | grep -q "$WANT"; }
indexed() { [ "$($PG "SELECT documents >= 500000 AND error IS NULL FROM search_index WHERE domain = 'customer'")" = "t" ]; }
wait_for "the 500,000 golden records in the index" 900 indexed || { $PG "SELECT * FROM search_index"; $COMPOSE logs --tail 40 repoio-search; exit 1; }
WANT=$(sql "SELECT master_id FROM lake.golden.customer WHERE mobile1 = '+201555000111' AND merged_into IS NULL")
[ -n "$WANT" ] || { echo "FAILED: the golden record of step 27 is gone"; exit 1; }
for q in 'مدرسه المُستقبل الجد' '+20 155 500 0111' '٠١٥٥٥٠٠٠١١١' "$WANT"; do sees s "$q" || { echo "FAILED: a steward does not find $WANT by '$q': $(look s "$q")"; exit 1; }; done
sees r 'مدرسه المستقبل الجديده' || { echo "FAILED: a requester does not find a record by its name"; exit 1; }
sees r '01555000111' && { echo "FAILED: a requester found a record by a sensitive phone"; exit 1; }
as s -G --data-urlencode "q=01555000111" "$SE" | grep -q '01555000111' && { echo "FAILED: a sensitive phone is shown in full"; exit 1; }
WANT="test:DQ-$TID"; sees s 'E2E mob' || { echo "FAILED: the test is not found"; exit 1; }
sees r 'E2E mob' && { echo "FAILED: a requester found a data quality test"; exit 1; }
WANT="request:$NR"; { sees r "$NR" && sees s "$NR"; } || { echo "FAILED: the request is not found"; exit 1; }
# a changed name is found in its new form
GID=$(sql "SELECT master_id FROM lake.golden.customer WHERE mobile1 = '+201555000111' AND merged_into IS NULL")
CID=$(as r -d "{\"type\":\"Change\",\"repository\":\"customer-master\",\"masterId\":\"$GID\",\"payload\":{\"name\":\"أكاديمية النجوم الزاهرة\"}}" "$BASE/api/v1/changeRequests" | py 'd["id"]')
as r -H 'If-Match: "1"' -X POST "$BASE/api/v1/changeRequests/$CID/submit" >/dev/null
as s -H 'If-Match: "2"' -d '{"comment":"ok"}' "$BASE/api/v1/changeRequests/$CID/approve" >/dev/null
wait_for "request Deployed" 240 deployed
WANT="golden:$GID"
wait_for "the new name in the search" 60 sees s 'اكاديميه النجوم'
T_SE=$(for k in 'مكتبه تجريبيه 4' 'تجريبية رقم 31' '01000123' 'GR-C-9400' 'مكتبة'; do curl -sS --fail-with-body -b "$JAR/s" -o /dev/null -w '%{time_total}\n' -G --data-urlencode "q=$k" "$SE"; done | median)
echo "   ok: found by spelling, phone and ID, each person their own; searched among 500,000 records in ${T_SE} ms (median of five)"
[ "$T_SE" -le 1000 ] || { echo "FAILED: the search took $T_SE ms on the median (CI guard 1000 ms)"; exit 1; }
# without the index the rest is still answered, and said
$COMPOSE stop opensearch >/dev/null 2>&1
[ "$(as s -G --data-urlencode "q=E2E mob" "$SE" | py 'd["goldenAvailable"], d["counts"]["test"] >= 1')" = "(False, True)" ] || { echo "FAILED: the search without its index"; exit 1; }
$COMPOSE start opensearch >/dev/null 2>&1
WANT="golden:$GID"; wait_for "the index again" 180 sees s 'اكاديميه النجوم'

echo "31. Who reviews which possible duplicate (openspec/changes/pair-assignment)"
G2=$(sql "SELECT master_id FROM lake.golden.customer WHERE master_id <> '$GID' AND merged_into IS NULL ORDER BY master_id LIMIT 1")
# a pair between the review and auto-merge thresholds, written as the matching writes it
sql "INSERT INTO lake.matched.customer_pairs (pair_id, left_uid, right_uid, match_probability, match_weight, decision, model_version, status, created_at) VALUES ('e2e-pair-1', 'g:$G2', 'g:$GID', 0.87, 2.7, 'review', 'e2e', 'open', current_timestamp)" >/dev/null
PAIRS="$BASE/api/v1/stewardship/customer/pairs"
has() { as "$1" "$PAIRS?assigned=$2&limit=500" | py '"e2e-pair-1" in [p["pairId"] for p in d["items"]] and d["total"] >= 1'; }
# a possible duplicate waiting on a record takes its star (openspec/changes/record-rating)
waits() { as s "$BASE/api/v1/goldenRecords/customer/ratings?id=$GID" | py "[f['met'] for f in d['ratings']['$GID']['factors'] if f['key'] == 'clear']" | grep -qx "\[False\]"; }
wait_for "the star of a record a pair waits on taken" 60 waits
wait_for "the pair in the queue of nobody" 90 sh -c "curl -sS -b '$JAR/s' '$PAIRS?assigned=none&limit=500' | grep -q e2e-pair-1"
T_NAME=$(as t "$BASE/api/v1/auth/me" | py 'd["user"]["username"]'); S_NAME=$(as s "$BASE/api/v1/auth/me" | py 'd["user"]["username"]')
as s -X PUT -d "{\"pairs\":[\"e2e-pair-1\"],\"assignee\":\"$S_NAME\"}" "$PAIRS/assignments" >/dev/null
as s -X PUT -d "{\"pairs\":[\"e2e-pair-1\"],\"assignee\":\"$T_NAME\",\"note\":\"your area\"}" "$PAIRS/assignments" >/dev/null
[ "$(has t me) $(has s me) $(has s none)" = "True False False" ] || { echo "FAILED: the pair is not in the right queue: $(has t me) $(has s me) $(has s none)"; exit 1; }
[ "$(as t "$PAIRS?assigned=me" | py '[(p["assignee"], p["owner"]) for p in d["items"] if p["pairId"] == "e2e-pair-1"][0] == (sys.argv[2], sys.argv[3])' "$T_NAME" "$S_NAME")" = "True" ] \
  || { echo "FAILED: the SLA did not stay with the first steward"; exit 1; }
as t "$BASE/api/v1/notifications" | grep -q '"kind":"pair"' || { echo "FAILED: the steward given the pair is not told"; exit 1; }
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/s" -X PUT -H 'Content-Type: application/json' -d '{"pairs":["e2e-pair-1","nope"],"assignee":null}' "$PAIRS/assignments")
[ "$code" = "409" ] || { echo "FAILED: an unknown pair among the others gave $code"; exit 1; }
as t -d '{"action":"reject","comment":"two shops"}' "$PAIRS/e2e-pair-1" >/dev/null
[ "$(has t me)" = "False" ] || { echo "FAILED: a decided pair still waits for its steward"; exit 1; }
echo "   ok: taken, handed on with its SLA kept, told in the tray, gone once decided"

echo "32. The streams report themselves (openspec/changes/stream-status)"
stream_is() { [ "$(as s "$BASE/api/v1/streams" | py '[sorted(p["state"] for p in x["parts"]) for x in d if x["domain"] == "customer"]')" = "$1" ]; }
stream_is "[['running', 'running']]" || { echo "FAILED: the customer stream does not report"; as s "$BASE/api/v1/streams"; exit 1; }
[ "$(as s "$BASE/api/v1/streams" | py '[(all(p["batchAt"] and p["records"] > 0 for p in x["parts"]), x["held"] >= 0, len(x["history"]) >= 1) for x in d if x["domain"] == "customer"]')" = "[(True, True, True)]" ] \
  || { echo "FAILED: the customer stream without its last batch, history or held records"; as s "$BASE/api/v1/streams"; exit 1; }
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/v1/streams")
[ "$code" = "401" ] || { echo "FAILED: the streams answered without a sign-in: $code"; exit 1; }
T_ST=$(for k in 1 2 3 4 5; do curl -sS --fail-with-body -b "$JAR/s" -o /dev/null -w '%{time_total}\n' "$BASE/api/v1/streams?n=$k"; done | median)
[ "$T_ST" -le 1000 ] || { echo "FAILED: the streams took $T_ST ms on the median (CI guard 1000 ms)"; exit 1; }
$COMPOSE stop repoio-stream >/dev/null 2>&1
wait_for "the stopped stream shown as stopped" 180 stream_is "[['stopped', 'stopped']]"
$COMPOSE start repoio-stream >/dev/null 2>&1  # the console's checks come next
wait_for "the started stream shown as running again" 240 stream_is "[['running', 'running']]"
echo "   ok: running with its last batch, stopped once it no longer reports, read in ${T_ST} ms (median of five)"

echo "33. A large file, compressed, loads after the answer (openspec/changes/large-uploads)"
python3 - "$JAR/large.csv.gz" <<'PY'
import gzip, sys
with gzip.open(sys.argv[1], "wt", encoding="utf-8") as f:
    f.write("ItemNo,Title\n")
    f.writelines(f"BIG-{i},Invented item {i}\n" for i in range(120000))
PY
large() { call -b "$JAR/c" -F "file=@$JAR/large.csv.gz;type=application/gzip" "$INGEST/ingest/v1/product/files?source=e2e_large&key=ItemNo&background=true$1" | py 'd["batchId"] if d["status"] == "running" else ""'; }
BIG=$(large "&replace=true")
[ -n "$BIG" ] || { echo "FAILED: the large file was not taken in the background"; exit 1; }
T_H=$(for _ in 1 2 3 4 5; do curl -sS --fail-with-body -o /dev/null -w '%{time_total}\n' "$INGEST/ingest/health"; done | median)
[ "$T_H" -le 1000 ] || { echo "FAILED: the ingest service took $T_H ms to answer while it loads a file"; exit 1; }
big_in() { call -b "$JAR/c" "$INGEST/ingest/v1/batches/$1" | py '" ".join(str(d[k]) for k in ("status", "records", "error"))' | grep -qx "published 120000 None"; }
wait_for "120,000 records sent" 300 big_in "$BIG" || { call -b "$JAR/c" "$INGEST/ingest/v1/batches/$BIG"; $COMPOSE logs --tail 40 repoio-ingest; exit 1; }
big_raw() { [ "$(sql "SELECT count(DISTINCT source_id) FROM lake.raw.product WHERE source_system = 'e2e_large'")" = "120000" ]; }
wait_for "120,000 records in raw" 600 big_raw || { $COMPOSE logs --tail 40 repoio-stream; exit 1; }
LOST=$(large "")
$COMPOSE restart repoio-ingest >/dev/null 2>&1
wait_for "ingest health" 120 curl -sS --fail-with-body "$INGEST/ingest/health"
call -b "$JAR/c" "$INGEST/ingest/v1/batches/$LOST" | py 'd["status"]' | grep -qx "failed\|published" || { echo "FAILED: a file the service was loading when it restarted still says it runs"; exit 1; }
echo "   ok: every record in raw, the service answering in ${T_H} ms meanwhile, a restart leaves no run open"

echo "trial e2e OK"
