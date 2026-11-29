"""Shared drawing helpers for the plain block diagrams (architecture.py, mcp_shield.py)."""
from html import escape

INK, SUB, LINE = "#1f2328", "#57606a", "#3b4048"
BOX_FILL = "#ffffff"
GROUP_FILL, GROUP_LINE = "#e9effc", "#6e8fdc"
OUTER_FILL, OUTER_LINE = "#f5f6f8", "#c3c8d0"
STORE_FILL, STORE_LINE = "#fdf1d4", "#3b4048"
ACTOR_FILL, ACTOR_LINE = "#e8f4e6", "#4f8a4a"
FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif"

out = []
add = out.append


def begin(w, h):
    out.clear()
    add(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" font-family="{FONT}">')
    add('<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">'
        f'<path d="M0,0 L10,5 L0,10 z" fill="{LINE}"/></marker></defs>')


def end(path):
    add("</svg>")
    with open(path, "w") as f:
        f.write("\n".join(out) + "\n")
    print(path)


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


