#!/usr/bin/env python3
"""Writes repoio-ui/console/webapp/css/theme-repoio.css: the Repo.io brand layer over sap_horizon (ADR-0033, ADR-0035).

Reads the compiled sap_horizon CSS of the libraries the console loads (from the console build, dist/resources) and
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
    "#0070f2": "#7c3aed",  # brand / emphasized buttons                   -> Violet
    "#0064d9": "#5b21b6",  # links, selected, button text, icons          -> Violet, deep (8:1 on white)
    "#006be8": "#6d28d9",  # hover of emphasized                          -> Violet, darker
    "#0058bf": "#6d28d9",
    "#0032a5": "#4c1d95",  # focus outline
    "#003e87": "#4c1d95",
    "#edf5ff": "#f3effe",  # selected button background                   -> Lavender Mist family
    "#d9eaff": "#e4dbfb",
    "#e3f0ff": "#efeafd",
    "#ebf8ff": "#efeafd",  # list selection
    "#dcf3ff": "#e4dbfb",  # list selection, hover
    "#b0d4ff": "#c4b5fd",
    "#a5cfff": "#c4b5fd",
    "#f5f6f7": "#f6f5fa",  # page background, lightly tinted
}
# Blues the theme writes with an alpha: hover and selection rings
RGBA = {"rgba(79,160,255,0.5)": "rgba(124,58,237,0.4)", "rgba(237,245,255,0.5)": "rgba(243,239,254,0.5)"}
# The shell on Ink: Horizon's bar is light, so its dark texts turn light with it
SHELL = {
    "--sapShellColor": "#061235", "--sapShell_Background": "#061235", "--sapShell_BackgroundImage": "none",
    "--sapShell_BorderColor": "#061235", "--sapShell_TextColor": "#ffffff", "--sapShell_InteractiveTextColor": "#e2d7fc",
    "--sapShell_InteractiveBackground": "#13204a", "--sapShell_InteractiveBorderColor": "#6b74a8",
    "--sapShell_Hover_Background": "#13204a", "--sapShell_Active_Background": "#1b2a5c", "--sapShell_Active_TextColor": "#ffffff",
    "--sapShell_Selected_Background": "#1b2a5c", "--sapShell_Selected_Hover_Background": "#1b2a5c", "--sapShell_Selected_TextColor": "#ffffff",
    "--sapShell_GroupTitleTextColor": "#ffffff", "--sapShell_GroupTitleTextShadow": "none", "--sapShell_SubBrand_TextColor": "#e2d7fc",
    "--sapShell_Navigation_Background": "#061235", "--sapShell_Navigation_TextColor": "#e2d7fc",
    "--sapShell_Navigation_Hover_Background": "#13204a", "--sapShell_Navigation_Active_Background": "#1b2a5c",
    "--sapShell_Navigation_Active_TextColor": "#ffffff", "--sapShell_Navigation_SelectedColor": "#e2d7fc",
    "--sapShell_Navigation_Selected_TextColor": "#e2d7fc",
}
# The brand's own choices: rating stars are gold
OWN = {"--sapContent_RatedColor": "#f0ab00"}
# The same for the literal colours of the tool header's own rules: by what the colour paints
BAR = re.compile(r"\.sapTntToolHeader(?!Overflow)")
BAR_ITSELF = re.compile(r"^\.sapTntToolHeader(:not\([^)]*\))?\.sapMTB(\.[A-Za-z]+)?$")
BAR_TEXT = {"#131e29": "#e2d7fc", "#0070f2": "#ffffff", "#556b82": "#e2d7fc", "#0032a5": "#c4b5fd"}
# Horizon's buttons are white with a border, which a white bar hides and Ink would show
BAR_BUTTONS = [
    (".sapTntToolHeader .sapMBarChild.sapMBtn .sapMBtnInner,.sapTntToolHeader .sapMMenuBtn .sapMBtn .sapMBtnInner,.sapTntToolHeader .sapMMenuBtn .sapMSB",
     "background:transparent;border-color:transparent;box-shadow:none;color:#e2d7fc"),
    (".sapTntToolHeader .sapMMenuBtn .sapMBtnContent,.sapTntToolHeader .sapMMenuBtn .sapUiIcon,.sapTntToolHeader .sapMMenuBtn.sapMMenuBtnRegular .sapMBtnInner.sapMBtnTransparent::after,"
     ".sapTntToolHeader .sapMMenuBtn.sapMMenuBtnRegular:hover .sapMBtnInner.sapMBtnTransparent::after", "color:#e2d7fc"),
    (".sapTntToolHeader .sapMBarChild.sapMBtn:hover:not(.sapMBtnDisabled)>.sapMBtnInner,.sapTntToolHeader .sapMMenuBtn .sapMBtn:hover:not(.sapMBtnDisabled)>.sapMBtnInner",
     "background:#13204a;border-color:#13204a"),
    (".sapTntToolHeader .sapMBarChild.sapMBtn>.sapMBtnInner.sapMBtnActive,.sapTntToolHeader .sapMMenuBtn .sapMBtn>.sapMBtnInner.sapMBtnActive,.sapTntToolHeader .sapMMenuBtn .sapMBtnInner.sapMToggleBtnPressed",
     "background:#1b2a5c;border-color:#1b2a5c"),
]
BAR_FILL = {"#ffffff": "#1b2a5c", "#eff1f2": "#13204a", "#556b81": "#6b74a8", "#bcc3ca": "#6b74a8", "#0064d9": "#6b74a8"}
# Parameters whose value stays even when it is in MAP: status, charts, avatars, accents, illustrations.
KEEP = re.compile(r"Informative|Information|Indication|Chart|Legend|Accent|Avatar|Illustrative|Shell_Category|"
                  r"Positive|Negative|Critical|Neutral|Success|Error|Warning|Assistant|Tile_IconColor", re.I)
HEX = re.compile(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b")


def norm(h):
    h = h.lower()
    return "#" + "".join(c * 2 for c in h[1:]) if len(h) == 4 else h


def swap(text):
    for a, b in RGBA.items():
        text = text.replace(a, b)
    return HEX.sub(lambda m: MAP.get(norm(m.group(0)), m.group(0)), text)


def bar(sel, prop, val):
    """A tool header colour on Ink."""
    if BAR_ITSELF.match(sel):
        return HEX.sub(lambda m: "#061235" if norm(m.group(0)) == "#ffffff" else m.group(0), val)
    table = BAR_TEXT if prop in ("color", "outline") else BAR_FILL
    return swap(HEX.sub(lambda m: table.get(norm(m.group(0)), m.group(0)), val))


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
        path = os.path.join(DIST, lib, "themes", "sap_horizon", "library.css")
        if not os.path.exists(path):
            sys.exit("missing %s — run `npm run build` in repoio-ui/console first" % path)
        per_lib.append(rules(open(path, encoding="utf-8").read()))
    # 1. parameters
    for rs in per_lib:
        for prelude, sel, decls in rs:
            if sel.startswith(":root"):
                for k, v in re.findall(r"(--sap[A-Za-z0-9_]+)\s*:\s*([^;]+)", decls):
                    if k in params or k in SHELL or k in OWN or KEEP.search(k):
                        continue
                    nv = swap(v.strip())
                    if nv != v.strip():
                        params[k] = nv
    params.update(SHELL)
    params.update(OWN)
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
            if BAR.search(sel):
                cd = [(k, bar(sel, k, v)) for k, v in color_decls(decls)]
                if cd:
                    restated.append((prelude, sel, ";".join("%s:%s" % x for x in cd)))
                    count += 1
                continue
            props = set().union(*[touched.get(c, set()) for c in subjects(sel)]) if subjects(sel) else set()
            if not props:
                continue
            cd = color_decls(decls, props)
            if not cd:
                continue
            restated.append((prelude, sel, ";".join("%s:%s" % (k, swap(v)) for k, v in cd)))
            count += 1
    lines = ["/* Repo.io brand layer over sap_horizon (ADR-0033, ADR-0035). GENERATED by scripts/make-console-theme.py — do not edit. */",
             "/* Theme parameters: the Fiori blue family becomes the brand violets; the shell becomes Ink. */",
             ":root:root {"]
    lines += ["\t%s: %s;" % (k, params[k]) for k in sorted(params)]
    lines += ["}", "/* The colour rules of elements the theme colours with literal blues, in the theme's order, brand values. */"]
    restated += [("", sel, decl) for sel, decl in BAR_BUTTONS]
    for prelude, sel, decl in restated:
        lines.append(("%s{%s{%s}}" % (prelude, sel, decl)) if prelude else "%s{%s}" % (sel, decl))
    open(OUT, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("wrote %s: %d parameters, %d rules" % (os.path.relpath(OUT, ROOT), len(params), count))


if __name__ == "__main__":
    main()
