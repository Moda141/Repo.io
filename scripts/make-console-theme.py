#!/usr/bin/env python3
"""Writes repoio-ui/console/webapp/css/theme-repoio.css: the Repo.io brand layer over sap_fiori_3 (ADR-0033).

Reads the compiled sap_fiori_3 CSS of the libraries the console loads (from the console build, dist/resources) and
1. maps the theme parameters (CSS custom properties) of the Fiori blue family to the brand violets, the shell to Ink;
2. restates, with brand values, the rules that colour states with those blues as literal values.
Semantic, chart, avatar, accent, legend and illustration colours keep their values, so status keeps its meaning.

Run after `npm run build` in repoio-ui/console:  python3 scripts/make-console-theme.py
CI re-runs it and fails if the committed file differs.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "repoio-ui", "console", "dist", "resources")
OUT = os.path.join(ROOT, "repoio-ui", "console", "webapp", "css", "theme-repoio.css")
LIBS = ["sap/ui/core", "sap/m", "sap/tnt", "sap/f", "sap/uxap", "sap/ui/layout", "sap/ui/table", "sap/ui/unified"]

# The brand mapping: Fiori value -> Repo.io value (docs/brand/README.md, Colour).
MAP = {
    "#0a6ed1": "#7c3aed",  # brand / links / emphasized buttons         -> Violet
    "#085caf": "#6d28d9",  # hover of the above                          -> Violet, darker
    "#0854a0": "#5b21b6",  # highlight, selected, button text, icons     -> Violet, deep (8:1 on white)
    "#074888": "#4c1d95",  # subtle links
    "#0961b9": "#6d28d9",
    "#ebf5fe": "#f3effe",  # light hover backgrounds                     -> Lavender Mist family
    "#e5f0fa": "#efeafd",  # list selection
    "#d8e8f7": "#e4dbfb",  # list selection, hover
    "#d3e8fd": "#e2d7fc",  # inverted link
    "#dcedfc": "#ebe4fd",
    "#91c8f6": "#c4b5fd",
    # shell (tool header, side navigation on dark)
    "#354a5f": "#061235",  # shell                                       -> Ink
    "#283848": "#13204a",  # shell hover
    "#23303e": "#1b2a5c",  # shell selected / active
    "#7996b4": "#6b74a8",
    "#d1e8ff": "#e2d7fc",
    "#b1d6fb": "#c4b5fd",
    "#f7f7f7": "#f6f5fa",  # page background, lightly tinted
}
# Parameters whose value stays even when it is in MAP: status, charts, avatars, accents, illustrations.
KEEP = re.compile(r"Informative|Information|Indication|Chart|Legend|Accent|Avatar|Illustrative|Shell_Category|"
                  r"Positive|Negative|Critical|Neutral|Success|Error|Warning|Assistant|Tile_IconColor", re.I)
HEX = re.compile(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b")


def norm(h):
    h = h.lower()
    return "#" + "".join(c * 2 for c in h[1:]) if len(h) == 4 else h


def swap(text):
    return HEX.sub(lambda m: MAP.get(norm(m.group(0)), m.group(0)), text)


def rules(css):
    """Top-level and @media rules as (prelude, selectors, declarations); comments dropped."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out, i, n, stack = [], 0, len(css), []
    buf = ""
    while i < n:
        c = css[i]
        if c == "{":
            head = buf.strip(); buf = ""
            if head.startswith("@"):
                stack.append(head)
            else:
                j = css.index("}", i)
                out.append((stack[-1] if stack else "", head, css[i + 1:j]))
                i = j
        elif c == "}":
            if stack:
                stack.pop()
            buf = ""
        else:
            buf += c
        i += 1
    return out


COLOR_PROPS = re.compile(r"^(color|background|background-color|background-image|border|border-(top|right|bottom|left|inline|block)"
                         r"(-(start|end))?(-color)?|border-color|outline|outline-color|box-shadow|text-shadow|fill|stroke|"
                         r"text-decoration-color|caret-color|-webkit-text-fill-color)$", re.I)
CLASS = re.compile(r"\.([A-Za-z0-9_-]+)")


def subjects(sel):
    """The classes of the element each selector part styles (its last compound)."""
    out = set()
    for part in sel.split(","):
        last = re.split(r"[\s>+~]+", part.strip())[-1] if part.strip() else ""
        out.update(CLASS.findall(last.split(":")[0] if ":" in last and not last.startswith(":") else last))
    return out


def family(prop):
    """border-*, outline-* and background-* count as one family: a restated shorthand (border: solid #e5e5e5) must be
    followed by the longhands the theme set after it (border-width: 0 0 1px), or it resets them."""
    p = prop.lower()
    for f in ("border", "outline", "background"):
        if p == f or p.startswith(f + "-"):
            return f
    return p


def color_decls(decls, families=None):
    out = []
    for d in decls.split(";"):
        if ":" not in d:
            continue
        prop, val = d.split(":", 1)
        prop = prop.strip()
        if (families is None and COLOR_PROPS.match(prop)) or (families is not None and family(prop) in families):
            out.append((prop, val.strip()))
    return out


def main():
    params = {}
    per_lib = []
    for lib in LIBS:
        path = os.path.join(DIST, lib, "themes", "sap_fiori_3", "library.css")
        if not os.path.exists(path):
            sys.exit("missing %s — run `npm run build` in repoio-ui/console first" % path)
        per_lib.append(rules(open(path, encoding="utf-8").read()))
    # 1. parameters
    for rs in per_lib:
        for prelude, sel, decls in rs:
            if sel.startswith(":root"):
                for k, v in re.findall(r"(--sap[A-Za-z0-9_]+)\s*:\s*([^;]+)", decls):
                    if k in params or KEEP.search(k):
                        continue
                    nv = swap(v.strip())
                    if nv != v.strip():
                        params[k] = nv
    # 2. elements whose colour the theme sets with a literal blue
    touched = {}  # element class -> colour properties the theme sets with a literal blue
    for rs in per_lib:
        for prelude, sel, decls in rs:
            if sel.startswith(":root") or prelude.startswith(("@keyframes", "@font-face")):
                continue
            props = {family(k) for k, v in color_decls(decls) if "var(" not in v and swap(v) != v}
            for c in (subjects(sel) if props else ()):
                touched.setdefault(c, set()).update(props)
    # 3. every colour rule of those elements again, in the theme's own order, so a later state rule (selected, hover)
    #    still wins over an earlier base rule exactly as in the theme
    restated, count = [], 0
    for rs in per_lib:
        for prelude, sel, decls in rs:
            if sel.startswith(":root") or prelude.startswith(("@keyframes", "@font-face")):
                continue
            props = set().union(*[touched.get(c, set()) for c in subjects(sel)]) if subjects(sel) else set()
            if not props:
                continue
            cd = color_decls(decls, props)
            if not cd:
                continue
            restated.append((prelude, sel, ";".join("%s:%s" % (k, swap(v)) for k, v in cd)))
            count += 1
    lines = ["/* Repo.io brand layer over sap_fiori_3 (ADR-0033). GENERATED by scripts/make-console-theme.py — do not edit. */",
             "/* Theme parameters: the Fiori blue family becomes the brand violets; the shell becomes Ink. */",
             ":root:root {"]
    lines += ["\t%s: %s;" % (k, params[k]) for k in sorted(params)]
    lines += ["}", "/* The colour rules of elements the theme colours with literal blues, in the theme's order, brand values. */"]
    for prelude, sel, decl in restated:
        lines.append(("%s{%s{%s}}" % (prelude, sel, decl)) if prelude else "%s{%s}" % (sel, decl))
    open(OUT, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("wrote %s: %d parameters, %d rules" % (os.path.relpath(OUT, ROOT), len(params), count))


if __name__ == "__main__":
    main()
