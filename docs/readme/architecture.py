"""Repo.io architecture diagram, in the plain block-diagram style (white boxes, light-blue groups,
yellow data stores, green actors, labelled arrows).

Writes docs/readme/architecture.svg. Render it to WebP for the README and the docs site with
    python3 docs/readme/architecture.py && node docs/readme/render-architecture.js
Coordinates are hand-placed so no arrow crosses another or runs through a box.
"""
import os
from html import escape

W, H = 1600, 1100
INK, SUB, LINE = "#1f2328", "#57606a", "#3b4048"
BOX_FILL = "#ffffff"
GROUP_FILL, GROUP_LINE = "#e9effc", "#6e8fdc"
OUTER_FILL, OUTER_LINE = "#f5f6f8", "#c3c8d0"
STORE_FILL, STORE_LINE = "#fdf1d4", "#3b4048"
ACTOR_FILL, ACTOR_LINE = "#e8f4e6", "#4f8a4a"
FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif"

out = []
add = out.append


def text(x, y, s, size=14, weight=400, fill=INK, anchor="middle", italic=False):
    st = ' font-style="italic"' if italic else ""
    add(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}"{st}>{escape(s)}</text>')


def box(x, y, w, h, title, sub=""):
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{BOX_FILL}" stroke="{LINE}" stroke-width="1.5"/>')
    cx = x + w / 2
    if sub:
        lines = sub.split("\n")
        top = y + h / 2 - (len(lines) * 17) / 2 - 2
        text(cx, top + 4, title, 17, 700)
        for i, l in enumerate(lines):
            text(cx, top + 26 + i * 18, l, 13.5, 400, SUB)
    else:
        text(cx, y + h / 2 + 6, title, 17, 700)


def group(x, y, w, h, title, sub="", fill=GROUP_FILL, line=GROUP_LINE, ty=None, right=False):
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="{fill}" stroke="{line}" stroke-width="1.5"/>')
    ty = ty or y + 30
    tx, anchor = (x + w - 20, "end") if right else (x + 20, "start")
    add(f'<text x="{tx}" y="{ty}" text-anchor="{anchor}" font-size="17" font-weight="700" fill="{INK}">{escape(title)}'
        + (f'<tspan font-weight="400" fill="{SUB}" font-size="14"> {escape(sub)}</tspan>' if sub else "") + "</text>")


def store(x, y, w, h, title, sub=""):
    ry = 14
    rx = w / 2
    add(f'<path d="M{x},{y + ry} A{rx},{ry} 0 0 1 {x + w},{y + ry} V{y + h - ry} A{rx},{ry} 0 0 1 {x},{y + h - ry} Z" '
        f'fill="{STORE_FILL}" stroke="{STORE_LINE}" stroke-width="1.5"/>')
    add(f'<path d="M{x},{y + ry} A{rx},{ry} 0 0 0 {x + w},{y + ry}" fill="none" stroke="{STORE_LINE}" stroke-width="1.5"/>')
    cx, cy = x + w / 2, y + h / 2 + ry / 2
    lines = sub.split("\n") if sub else []
    top = cy - (len(lines) * 17) / 2
    text(cx, top, title, 17, 700)
    for i, l in enumerate(lines):
        text(cx, top + 22 + i * 18, l, 13.5, 400, SUB)


def actor(cx, y, w, label):
    add(f'<rect x="{cx - w / 2}" y="{y}" width="{w}" height="46" rx="23" fill="{ACTOR_FILL}" stroke="{ACTOR_LINE}" stroke-width="1.5"/>')
    text(cx, y + 29, label, 16, 700)


def arrow(points, label=None, at=None, dashed=False, lw=1.5):
    d = "M" + " L".join(f"{x},{y}" for x, y in points)
    dash = ' stroke-dasharray="7 5"' if dashed else ""
    add(f'<path d="{d}" fill="none" stroke="{LINE}" stroke-width="{lw}"{dash} marker-end="url(#ah)"/>')
    if label:
        lx, ly = at
        for i, l in enumerate(label.split("\n")):
            add(f'<text x="{lx}" y="{ly + i * 16}" font-size="13" fill="{INK}" text-anchor="middle" '
                f'paint-order="stroke" stroke="{OUTER_FILL}" stroke-width="5" stroke-linejoin="round">{escape(l)}</text>')


add(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}">')
add('<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">'
    f'<path d="M0,0 L10,5 L0,10 z" fill="{LINE}"/></marker></defs>')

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
box(740, 195, 200, 84, "MCP server", "per-user agent tools")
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

add("</svg>")
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "architecture.svg"), "w") as f:
    f.write("\n".join(out) + "\n")
print(os.path.join(here, "architecture.svg"))
