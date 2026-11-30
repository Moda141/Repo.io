#!/usr/bin/env bash
# Smoke test of M1 slice 1 against a running service (make dev): health, sign-in admin/admin, import two users,
# assign roles, create the customer repository and its model, create → submit → approve a customer request with two
# different people.
set -euo pipefail
BASE=${BASE:-http://localhost:8585}
ADMIN=${ADMIN:-http://localhost:8586}
JAR=$(mktemp -d)
trap 'rm -rf "$JAR"' EXIT
j() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }

echo "1. health"
for i in $(seq 1 60); do curl -fsS "$ADMIN/healthcheck" >/dev/null 2>&1 && break; sleep 2; done
curl -fsS "$ADMIN/healthcheck" | grep -q '"healthy":true'

echo "2. admin signs in (admin / admin)"
curl -fsS -c "$JAR/admin" -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin"}' \
  "$BASE/api/v1/auth/signin" | j 'd["mustChangePassword"]' | grep -q True

echo "3. import two users from CSV"
TAG=$(date +%s)
printf 'employee_id,name_ar,name_en,email,job_title_en,job_title_ar,team_id,manager_email\nS-%s-1,طالب,Requester,req.%s@example.com,,,,\nS-%s-2,أمين,Steward,stw.%s@example.com,,,,\n' \
  "$TAG" "$TAG" "$TAG" "$TAG" > "$JAR/users.csv"
REPORT=$(curl -fsS -b "$JAR/admin" -H 'Content-Type: text/csv' --data-binary @"$JAR/users.csv" \
  "$BASE/api/v1/users/import?commit=true")
REQ_ID=$(echo "$REPORT" | j 'd["rows"][0]["userId"]');  REQ_PW=$(echo "$REPORT" | j 'd["rows"][0]["temporaryPassword"]')
STW_ID=$(echo "$REPORT" | j 'd["rows"][1]["userId"]');  STW_PW=$(echo "$REPORT" | j 'd["rows"][1]["temporaryPassword"]')
curl -fsS -b "$JAR/admin" -X PUT -H 'Content-Type: application/json' -d '{"roles":["REQUESTER"]}' "$BASE/api/v1/users/$REQ_ID/roles" >/dev/null
curl -fsS -b "$JAR/admin" -X PUT -H 'Content-Type: application/json' -d '{"roles":["STEWARD"]}' "$BASE/api/v1/users/$STW_ID/roles" >/dev/null

echo "3b. admin creates the customer repository and publishes its model (the platform starts empty)"
REPO=$(curl -fsS -b "$JAR/admin" -H 'Content-Type: application/json' -d '{"name":"customer-master","domain":"customer","displayName":"Customer master"}' "$BASE/api/v1/repositories" | j 'd["id"]')
MODEL=$(curl -fsS -b "$JAR/admin" -H 'Content-Type: application/json' -d "{\"repositoryId\":\"$REPO\",\"name\":\"Customers\",\"attributes\":[\"name\",\"accountType\",\"mobile1\"]}" "$BASE/api/v1/models" | j 'd["id"]')
curl -fsS -b "$JAR/admin" -X POST "$BASE/api/v1/models/$MODEL/publish" | j 'd["status"]' | grep -q published

echo "4. requester creates and submits a customer request"
curl -fsS -c "$JAR/req" -H 'Content-Type: application/json' -d "{\"username\":\"req.$TAG@example.com\",\"password\":\"$REQ_PW\"}" "$BASE/api/v1/auth/signin" >/dev/null
CR=$(curl -fsS -b "$JAR/req" -H 'Content-Type: application/json' -d '{"type":"Create","repository":"customer-master","payload":{"name":"مكتبة الشروق","accountType":"02","mobile1":"01001234567","salesAreas":[{"salesOrg":"1000","distChannel":"10","division":"01"}]}}' "$BASE/api/v1/changeRequests")
ID=$(echo "$CR" | j 'd["id"]'); echo "   $(echo "$CR" | j 'd["crNumber"]')"
curl -fsS -b "$JAR/req" -H 'If-Match: "1"' -X POST "$BASE/api/v1/changeRequests/$ID/submit" | j 'd["state"]' | grep -q Submitted

echo "5. steward approves"
curl -fsS -c "$JAR/stw" -H 'Content-Type: application/json' -d "{\"username\":\"stw.$TAG@example.com\",\"password\":\"$STW_PW\"}" "$BASE/api/v1/auth/signin" >/dev/null
curl -fsS -b "$JAR/stw" -H 'If-Match: "2"' -H 'Content-Type: application/json' -d '{"comment":"OK"}' -X POST \
  "$BASE/api/v1/changeRequests/$ID/approve" | j 'd["state"]' | grep -q Approved

echo "6. golden read answers (503 without Trino, 404 with an empty golden table)"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/req" "$BASE/api/v1/goldenRecords/customer/GR-C-000184")
case "$code" in 503|404) ;; *) echo "unexpected $code"; exit 1;; esac

echo "smoke OK"
