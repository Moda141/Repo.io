"""Prints how much of the Java code the tests run, per module and package, from the JaCoCo reports of `mvn verify`
(ADR-0036). A measure, not a gate: no number fails the build."""
import csv
from collections import defaultdict
from pathlib import Path

total = [0, 0]
for report in sorted(Path(".").glob("*/target/site/jacoco/jacoco.csv")):
    packages = defaultdict(lambda: [0, 0])
    for row in csv.DictReader(report.open(encoding="utf-8")):
        packages[row["PACKAGE"]][0] += int(row["LINE_COVERED"])
        packages[row["PACKAGE"]][1] += int(row["LINE_COVERED"]) + int(row["LINE_MISSED"])
    covered, lines = (sum(p[i] for p in packages.values()) for i in (0, 1))
    if not lines:
        continue
    total = [total[0] + covered, total[1] + lines]
    print(f"{report.parts[0]}: {covered / lines:.0%} of {lines} lines")
    for name, (c, n) in sorted(packages.items(), key=lambda p: p[1][0] / max(p[1][1], 1)):
        print(f"  {c / max(n, 1):5.0%}  {n:5}  {name}")
if not total[1]:
    raise SystemExit("no coverage report found: run mvn verify first")
print(f"Java line coverage: {total[0] / total[1]:.1%}")
