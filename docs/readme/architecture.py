"""Repo.io architecture diagram, in the plain block-diagram style (white boxes, light-blue groups,
yellow data stores, green actors, labelled arrows).

Writes docs/readme/architecture.svg. Render it to WebP for the README and the docs site with
    python3 docs/readme/architecture.py && node docs/readme/render-architecture.js
Coordinates are hand-placed so no arrow crosses another or runs through a box.
"""
import os
from diagram_style import *  # noqa: F401,F403

W, H = 1600, 1100
begin(W, H)

# ---- people and systems that use the platform
actor(380, 22, 230, "Stewards · requesters")
actor(610, 22, 150, "Applications")
actor(840, 22, 130, "AI agents")
actor(1385, 22, 120, "BI tools")

# ---- the platform
group(230, 100, 1350, 980, "Repo.io platform", "(AKS · Istio ambient · Azure Key Vault)", OUTER_FILL, OUTER_LINE, ty=1064)

# Serving and governance
group(260, 150, 920, 280, "Serving & governance", right=True)
box(280, 195, 200, 84, "OpenUI5 console", "Discover · Workbench\nAdmin")
box(510, 195, 200, 84, "repoio-service", "REST · GraphQL\nrequests · templates")
box(740, 195, 200, 84, "MCP server", "per-user agent tools\nprompt_shield: PII → tokens")
box(970, 195, 200, 84, "Ontology", "Apache Jena · SPARQL")
box(280, 325, 200, 84, "Write-back", "C4C · S/4HANA adapters")
box(510, 325, 200, 84, "Flowable", "workflows · approvals")
box(740, 325, 200, 84, "OPA", "RBAC + ABAC · masking")

# Query engine and control plane
box(1220, 195, 330, 84, "Trino", "SQL · row filters · column masks")
store(1220, 305, 330, 160, "Postgres 15", "control plane: metadata,\nworkflow state, audit")

# Ingest
group(260, 480, 330, 270, "Ingest")
box(285, 525, 260, 84, "Scheduled pulls", "Airflow · ODP / CDS\nChange Tracking")
box(285, 635, 260, 84, "Push API", "FastAPI · file upload")

# Event bus
store(640, 495, 240, 230, "Apache Kafka", "one topic set per entity\nraw · staged · matched\ngolden · changes")

# Mastering engine
group(950, 480, 600, 270, "Mastering engine", "(Spark Structured Streaming)", ty=735)
box(972, 520, 160, 110, "Standardise", "clean · derive keys\nGreat Expectations")
box(1167, 520, 160, 110, "Match", "Splink scoring\nOR-Tools suggests")
box(1362, 520, 160, 110, "Survive", "one golden value\nper field")

# Data plane and search projection
store(640, 800, 240, 170, "OpenSearch", "search projection:\ndisplay fields only")
store(972, 800, 545, 200, "Apache Iceberg v3", "data plane: raw · staged · matched\ngolden · change_log · audit\nPolaris REST catalog")

# Two planes note
add(f'<rect x="260" y="800" width="330" height="240" rx="10" fill="#ffffff" stroke="{OUTER_LINE}" stroke-width="1.2" stroke-dasharray="4 4"/>')
text(282, 834, "Two planes", 16, 700, anchor="start")
for i, l in enumerate(["Iceberg holds every record: raw,", "staged, matched, golden, change", "log and audit.", "",
                       "Postgres holds metadata and", "workflow state, never golden", "records. OpenSearch holds display",
                       "fields only, to find a record."]):
    text(282, 862 + i * 21, l, 14, 400, SUB, anchor="start")

# ---- sources, outside the platform
for i, (t, s) in enumerate([("SAP C4C", "customers · CRM"), ("SAP S/4HANA", "vendors · products"),
                            ("SQL Server · REST", "HR · legacy · APIs"), ("Excel · CSV", "file uploads")]):
    store(24, 480 + i * 110, 180, 95, t, s)

# ---- arrows
for x in (380, 610, 840):
    arrow([(x, 68), (x, 195)])
arrow([(1385, 68), (1385, 195)])
arrow([(480, 237), (510, 237)])                        # console → service
arrow([(740, 237), (710, 237)])                        # MCP → service
arrow([(610, 279), (610, 325)], "start workflow", (667, 307))
arrow([(510, 367), (480, 367)])                        # Flowable → write-back
arrow([(280, 367), (114, 367), (114, 480)], "approved changes only", (176, 357), dashed=True)
arrow([(1180, 385), (1220, 385)])                      # serving → control plane
# sources → ingest (one bus)
for cy in (527, 637, 747, 857):
    add(f'<path d="M204,{cy} L245,{cy}" fill="none" stroke="{LINE}" stroke-width="1.5"/>')
add(f'<path d="M245,527 L245,857" fill="none" stroke="{LINE}" stroke-width="1.5"/>')
arrow([(245, 567), (285, 567)])
arrow([(245, 677), (285, 677)])
# ingest → Kafka → mastering
arrow([(545, 567), (640, 567)], "raw.<entity>", (592, 556))
arrow([(545, 677), (640, 677)])
arrow([(880, 575), (972, 575)], "consume", (926, 564))
arrow([(1132, 575), (1167, 575)])
arrow([(1327, 575), (1362, 575)])
arrow([(950, 695), (880, 695)], "publish", (915, 684), dashed=True)
# mastering → Iceberg, Kafka → search projection, Trino → Iceberg
arrow([(1245, 750), (1245, 800)], "MERGE · append", (1305, 780))
arrow([(760, 725), (760, 800)], "changes.<entity>", (825, 768))
arrow([(1550, 237), (1566, 237), (1566, 900), (1517, 900)], "SQL reads", (1515, 778))

end(os.path.join(os.path.dirname(os.path.abspath(__file__)), "architecture.svg"))
