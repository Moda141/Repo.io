"""Turns the scanner's JSON into two short tables, what runs on the server and what only builds or tests, and fails on a
serious vulnerability in the first that has a fixed version (ADR-0036). Serious: CVSS 7.0 or more. An accepted one is
written in osv-scanner.toml with its reason and an end date."""
import json
import sys
from collections import defaultdict

runs, builds = defaultdict(list), defaultdict(list)   # (library, version, where) -> [(score, fixed, advisory)]
for result in json.load(open(sys.argv[1], encoding="utf-8")).get("results", []):
    source = result["source"]["path"].removeprefix("/src/").removeprefix("/scan/")
    for package in result["packages"]:
        p, details = package["package"], {v["id"]: v for v in package.get("vulnerabilities", [])}
        only_build = bool({"dev", "test"} & set(package.get("dependency_groups") or []))
        for group in package.get("groups", []):
            fixed = {e["fixed"] for i in group["ids"] for a in details.get(i, {}).get("affected", [])
                     if a.get("package", {}).get("name") == p["name"]
                     for r in a.get("ranges", []) if r["type"] != "GIT" for e in r.get("events", []) if "fixed" in e}
            (builds if only_build else runs)[(p["name"], p["version"], source)].append(
                (float(group.get("max_severity") or 0), bool(fixed), group["ids"][0], sorted(fixed)))


def table(title, found):
    count = sum(map(len, found.values()))
    serious = sum(s >= 7 and f for v in found.values() for s, f, *_ in v)
    print(f"## {title}: {count} known vulnerabilities in {len(found)} libraries, {serious} serious with a fixed version\n")
    if found:
        print("| Highest CVSS | Library | Ours | How many | The worst one | Fixed in | Where |\n|---|---|---|---|---|---|---|")
        for (name, version, source), v in sorted(found.items(), key=lambda x: -max(s for s, *_ in x[1])):
            score, _, advisory, fixed = max(v)
            print(f"| {score or 'unrated'} | {name} | {version} | {len(v)} | {advisory} | {', '.join(fixed) or 'none yet'} | {source} |")
    print()
    return serious


bad = table("On the server", runs)
table("Only in building and testing", builds)
sys.exit(1 if bad else 0)
