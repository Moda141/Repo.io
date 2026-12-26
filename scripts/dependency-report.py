"""Turns the scanner's JSON into a short table and fails on a serious vulnerability that has a fixed version (ADR-0036).
Serious: CVSS 7.0 or more. An accepted one is written in osv-scanner.toml with its reason and an end date."""
import json
import sys

rows, serious = [], 0
for result in json.load(open(sys.argv[1], encoding="utf-8")).get("results", []):
    source = result["source"]["path"].removeprefix("/src/").removeprefix("/scan/")
    for package in result["packages"]:
        p, details = package["package"], {v["id"]: v for v in package.get("vulnerabilities", [])}
        for group in package.get("groups", []):
            score = float(group.get("max_severity") or 0)
            fixed = sorted({e["fixed"] for i in group["ids"] for a in details.get(i, {}).get("affected", [])
                            if a.get("package", {}).get("name") == p["name"]
                            for r in a.get("ranges", []) for e in r.get("events", []) if "fixed" in e and r["type"] != "GIT"})
            rows.append((score, p["name"], p["version"], ", ".join(fixed) or "none yet", group["ids"][0], source))
            serious += score >= 7 and bool(fixed)
print(f"## {len(rows)} known vulnerabilities in the libraries, {serious} serious with a fixed version\n")
if rows:
    print("| CVSS | Library | Ours | Fixed in | Advisory | Where |\n|---|---|---|---|---|---|")
    for score, *rest in sorted(set(rows), key=lambda r: (-r[0], r[1:])):
        print(f"| {score or 'unrated'} | " + " | ".join(rest) + " |")
sys.exit(1 if serious else 0)
