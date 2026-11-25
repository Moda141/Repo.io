#!/usr/bin/env python3
"""Build the Repo.io documentation site (static HTML, no dependencies).

    python3 docs/site/build.py            # writes docs/site/_site/
    python3 -m http.server -d docs/site/_site 8000

Pages are HTML fragments in pages/<slug>.html; the first line may be a
comment with metadata:  <!-- title: Quick start | description: ... -->
The sidebar order comes from nav.json. The decision index is generated from
docs/decisions/ADR-*.md, so a new ADR appears without editing a page.
GitHub Pages deploys _site/ (.github/workflows/docs.yml).
"""
import html
import json
import os
import re
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, "_site")


def _asset_version():
    """Short hash of docs.css and docs.js, added to their URLs so browsers load the new files after a change."""
    import hashlib
    h = hashlib.sha256()
    for f in ("docs.css", "docs.js"):
        with open(os.path.join(HERE, "assets", f), "rb") as fh:
            h.update(fh.read())
    return h.hexdigest()[:10]


ASSET_V = _asset_version()
REPO = "https://github.com/Moda141/Repo.io"
BRANCH = "main"


def meta(src):
    m = re.match(r"\s*<!--(.*?)-->", src, re.S)
    out = {}
    if m:
        for part in m.group(1).split("|"):
            if ":" in part:
                k, v = part.split(":", 1)
                out[k.strip()] = v.strip()
        src = src[m.end():]
    return out, src


def slugify(t):
    t = re.sub(r"<[^>]+>", "", t).lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


def add_ids(body):
    toc, seen = [], set()

    def rep(m):
        tag, attrs, inner = m.group(1), m.group(2), m.group(3)
        if "id=" in attrs:
            hid = re.search(r'id="([^"]+)"', attrs).group(1)
        else:
            hid = slugify(inner)
            base, i = hid, 2
            while hid in seen:
                hid, i = "%s-%d" % (base, i), i + 1
            attrs = attrs + ' id="%s"' % hid
        seen.add(hid)
        toc.append((tag, hid, re.sub(r"<[^>]+>", "", inner)))
        return '<%s%s>%s<a class="anchor" href="#%s" aria-label="Link to this section">#</a></%s>' % (tag, attrs, inner, hid, tag)

    body = re.sub(r"<(h2|h3)([^>]*)>(.*?)</\1>", rep, body, flags=re.S)
    return body, toc


def adr_index():
    rows = []
    d = os.path.join(ROOT, "docs", "decisions")
    for f in sorted(os.listdir(d)):
        if not f.startswith("ADR-"):
            continue
        text = open(os.path.join(d, f), encoding="utf-8").read()
        title = re.search(r"^#\s*(.+)$", text, re.M).group(1)
        num, _, name = title.partition("—")
        st = re.search(r"Status:\s*\**([a-z]+)", text)
        status = st.group(1) if st else "—"
        rows.append('<tr><td class="mono">%s</td><td><a href="%s/blob/%s/docs/decisions/%s">%s</a></td><td><span class="pill %s">%s</span></td></tr>'
                    % (html.escape(num.replace("ADR-", "").strip()), REPO, BRANCH, f, html.escape(name.strip() or title), status, status))
    return '<table class="tbl"><thead><tr><th>ADR</th><th>Decision</th><th>Status</th></tr></thead><tbody>%s</tbody></table>' % "".join(rows)


GUIDES_SRC = os.path.join(ROOT, "repoio-ui", "design-reference", "openui5-prototype", "webapp", "model", "guides.json")
API_DOCS = []
METHOD_ORDER = ["get", "post", "put", "patch", "delete"]


def md(text):
    """Small Markdown subset used in the OpenAPI descriptions: paragraphs, bullet lists, **bold**, `code`, > notes."""
    out = []
    for block in re.split(r"\n\s*\n", (text or "").strip()):
        lines = block.split("\n")
        inline = lambda t: re.sub(r"`([^`]+)`", r"<code>\1</code>", re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", html.escape(t, quote=False)))
        if all(l.strip().startswith(("- ", "* ")) for l in lines if l.strip()):
            out.append("<ul>%s</ul>" % "".join("<li>%s</li>" % inline(l.strip()[2:]) for l in lines if l.strip()))
        elif lines[0].startswith(">"):
            out.append('<div class="callout"><p>%s</p></div>' % inline(" ".join(l.lstrip("> ") for l in lines)))
        else:
            out.append("<p>%s</p>" % "<br>".join(inline(l) for l in lines))
    return "".join(out)


def screen_page(sc):
    guides = json.load(open(GUIDES_SRC, encoding="utf-8"))["guides"]
    g = guides.get(sc.get("guide", ""), {}).get("en", {})
    parts = ['<figure class="shot"><img src="img/screens/%s.webp" alt="%s screen with numbered callouts" loading="lazy"></figure>' % (sc["slug"], html.escape(sc["title"]))]
    if sc["highlights"]:
        parts.append('<h2>On this screen</h2><ol class="callouts">')
        for h in sc["highlights"]:
            parts.append("<li><b>%s</b><span>%s</span></li>" % (html.escape(h["n"]), html.escape(h["d"])))
        parts.append("</ol>")
    if sc.get("features"):
        parts.append("<h2>What you can do</h2><ul>%s</ul>" % "".join("<li>%s</li>" % html.escape(f) for f in sc["features"]))
    if g.get("do") or g.get("avoid"):
        parts.append('<h2>Good practice</h2><div class="dodont">')
        if g.get("do"):
            parts.append('<div class="do"><b>Do</b><ul>%s</ul></div>' % "".join("<li>%s</li>" % html.escape(x) for x in g["do"]))
        if g.get("avoid"):
            parts.append('<div class="dont"><b>Avoid</b><ul>%s</ul></div>' % "".join("<li>%s</li>" % html.escape(x) for x in g["avoid"]))
        parts.append("</div>")
    parts.append('<p class="route">Console route: <code>%s</code></p>' % html.escape(sc["route"]))
    return {"title": sc["title"], "description": sc["intro"]}, "".join(parts)


def ref_name(ref):
    return ref.rsplit("/", 1)[-1]


def schema_type(sc):
    if not isinstance(sc, dict):
        return ""
    if "$ref" in sc:
        n = ref_name(sc["$ref"])
        return '<a href="#schema-%s">%s</a>' % (slugify(n), html.escape(n))
    t = sc.get("type", "object")
    if isinstance(t, list):
        t = " or ".join(t)
    if t == "array":
        return "array of " + schema_type(sc.get("items", {}))
    if sc.get("enum"):
        return "%s: %s" % (t, ", ".join("<code>%s</code>" % html.escape(str(e)) for e in sc["enum"]))
    return html.escape(t + (" (%s)" % sc["format"] if sc.get("format") else ""))


def props_table(sc):
    props = (sc or {}).get("properties")
    if not props:
        return ""
    req = set(sc.get("required", []))
    rows = "".join('<tr><td class="mono">%s%s</td><td>%s</td><td>%s</td></tr>' % (
        html.escape(k), ' <span class="req">required</span>' if k in req else "", schema_type(v), html.escape(v.get("description", "")) if isinstance(v, dict) else "")
        for k, v in props.items())
    return '<table class="tbl"><thead><tr><th>Field</th><th>Type</th><th>Description</th></tr></thead><tbody>%s</tbody></table>' % rows


def api_page(d):
    info = d["info"]
    rest = re.split(r"\n\s*\n", info.get("description", "").strip(), maxsplit=1)
    parts = [md(rest[1]) if len(rest) > 1 else ""]
    srv = d.get("servers", [])
    if srv:
        parts.append('<table class="tbl"><tbody>%s<tr><th>Version</th><td>%s</td></tr><tr><th>Authentication</th><td>%s</td></tr></tbody></table>' % (
            "".join('<tr><th style="width:22%%">Base URL</th><td class="mono">%s</td></tr>' % html.escape(s_["url"]) for s_ in srv),
            html.escape(info.get("version", "")),
            ", ".join({"entra": "Entra ID (OAuth 2.0)", "pat": "Access token (Bearer)"}.get(k, k) for sec in d.get("security", []) for k in sec) or "—"))
    if d["x-repoio"].get("deprecated"):
        parts.append('<div class="callout warn"><b>Deprecated</b><p>Retired on %s. Move to the current version before then.</p></div>' % html.escape(str(d["x-repoio"].get("sunset"))))
    parts.append("<h2>Endpoints</h2>")
    ops = [(m, p, op) for p, v in d["paths"].items() for m, op in sorted(v.items(), key=lambda kv: METHOD_ORDER.index(kv[0]) if kv[0] in METHOD_ORDER else 9) if m in METHOD_ORDER]
    parts.append('<ul class="oplist">%s</ul>' % "".join('<li><a href="#%s"><span class="m %s">%s</span> <code>%s</code></a> %s</li>' % (
        slugify(m + " " + p), m, m.upper(), html.escape(p), html.escape(op.get("summary", ""))) for m, p, op in ops))
    for m, p, op in ops:
        parts.append('<section class="op"><h3 id="%s"><span class="m %s">%s</span> <code>%s</code></h3>' % (slugify(m + " " + p), m, m.upper(), html.escape(p)))
        parts.append('<p class="opsum">%s</p>%s' % (html.escape(op.get("summary", "")), md(op.get("description", ""))))
        if op.get("parameters"):
            parts.append('<h4>Parameters</h4><table class="tbl"><thead><tr><th>Name</th><th>In</th><th>Type</th><th>Description</th></tr></thead><tbody>%s</tbody></table>' % "".join(
                '<tr><td class="mono">%s%s</td><td>%s</td><td>%s</td><td>%s</td></tr>' % (html.escape(x["name"]), ' <span class="req">required</span>' if x.get("required") else "",
                html.escape(x.get("in", "")), schema_type(x.get("schema", {})), html.escape(x.get("description", ""))) for x in op["parameters"]))
        rb = op.get("requestBody")
        if rb:
            for ct, c in rb.get("content", {}).items():
                sc = c.get("schema", {})
                parts.append('<h4>Request body <span class="ct">%s</span></h4>' % html.escape(ct))
                parts.append(("<p>%s</p>" % schema_type(sc)) if "$ref" in sc else (props_table(sc) or "<p>%s</p>" % schema_type(sc)))
                if c.get("example") is not None:
                    parts.append('<pre data-lang="json"><code>%s</code></pre>' % html.escape(json.dumps(c["example"], ensure_ascii=False, indent=2)))
        parts.append('<h4>Responses</h4><table class="tbl"><thead><tr><th>Status</th><th>Description</th><th>Body</th></tr></thead><tbody>%s</tbody></table>' % "".join(
            '<tr><td class="mono">%s</td><td>%s</td><td>%s</td></tr>' % (html.escape(code), html.escape(r.get("description", "")),
            " ".join(schema_type(c.get("schema", {})) for c in r.get("content", {}).values())) for code, r in op.get("responses", {}).items()))
        for code, r in op.get("responses", {}).items():
            for c in r.get("content", {}).values():
                if c.get("example") is not None:
                    parts.append('<p class="exl">Example response (%s)</p><pre data-lang="json"><code>%s</code></pre>' % (html.escape(code), html.escape(json.dumps(c["example"], ensure_ascii=False, indent=2))))
        parts.append("</section>")
    schemas = d.get("components", {}).get("schemas", {})
    if schemas:
        parts.append("<h2>Schemas</h2>")
        for n, sc in schemas.items():
            parts.append('<h3 id="schema-%s">%s</h3>%s%s' % (slugify(n), html.escape(n), md(sc.get("description", "")), props_table(sc) or "<p>%s</p>" % schema_type(sc)))
    return {"title": info["title"] + " API", "description": (info.get("description", "").split("\n")[0])}, "".join(parts)


def api_index(apis):
    rows = "".join('<tr><td><a href="/api/%s/">%s</a></td><td>%s</td><td>%s</td></tr>' % (
        d["x-repoio"]["id"], html.escape(d["info"]["title"]), html.escape(d["x-repoio"].get("kind", "").upper()),
        html.escape(d["info"].get("description", "").split("\n")[0])) for d in apis)
    return '<table class="tbl"><thead><tr><th>API</th><th>Kind</th><th>What it is for</th></tr></thead><tbody>%s</tbody></table>' % rows


def path_of(slug):
    """URL directory of a page: index → "", console/index → "console/", others → slug + "/"."""
    if slug == "index":
        return ""
    return slug[:-5] if slug.endswith("/index") else slug + "/"


def page(nav, slug, title, desc, body, toc, prev, nxt, group):
    depth = path_of(slug).count("/")
    up = "../" * depth
    href = lambda s: up + path_of(s)
    side = []
    for g in nav:
        here = any(p["slug"] == slug for p in g["pages"])
        side.append('<details class="grp"%s><summary class="side-h">%s</summary><ul>' % (" open" if here else "", html.escape(g["title"])))
        for p in g["pages"]:
            cur = ' class="current" aria-current="page"' if p["slug"] == slug else ""
            tag = ' <span class="tag">%s</span>' % p["tag"] if p.get("tag") else ""
            side.append('<li><a href="%s"%s>%s%s</a></li>' % (href(p["slug"]), cur, html.escape(p["title"]), tag))
        side.append("</ul></details>")
    toc_html = "".join('<li class="%s"><a href="#%s">%s</a></li>' % (t, i, html.escape(x)) for t, i, x in toc)
    pn = ""
    if prev or nxt:
        pn = '<nav class="pn">%s%s</nav>' % (
            '<a class="prev" href="%s"><span>Previous</span>%s</a>' % (href(prev["slug"]), html.escape(prev["title"])) if prev else "<span></span>",
            '<a class="next" href="%s"><span>Next</span>%s</a>' % (href(nxt["slug"]), html.escape(nxt["title"])) if nxt else "")
    if slug.startswith("console/") and slug != "console/index":
        src = "%s/blob/%s/docs/site/screens.json" % (REPO, BRANCH)
    elif slug.startswith("api/") and slug != "api/index":
        src = "%s/blob/%s/docs/site/api/%s.json" % (REPO, BRANCH, slug[4:])
    else:
        src = "%s/blob/%s/docs/site/pages/%s.html" % (REPO, BRANCH, slug)
    return """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Repo.io Docs</title>
<meta name="description" content="{desc}">
<link rel="icon" href="{up}assets/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{up}assets/docs.css?v={ASSET_V}">
<script>try{{var t=localStorage.getItem('repoio-docs-theme');if(t)document.documentElement.dataset.theme=t}}catch(e){{}}</script>
</head>
<body>
<header class="top">
  <button class="menu" aria-label="Open navigation" aria-expanded="false" aria-controls="side">&#9776;</button>
  <a class="brand" href="{home}"><img class="logo light" src="{up}assets/logo.svg" alt="repo.io"><img class="logo dark" src="{up}assets/logo-on-dark.svg" alt="repo.io"><span class="docs">Docs</span></a>
  <div class="grow"></div>
  <input class="search" type="search" placeholder="Filter pages…" aria-label="Filter pages in the navigation">
  <a class="gh" href="{repo}">GitHub</a>
  <button class="theme" aria-label="Switch light or dark theme">&#9681;</button>
</header>
<div class="wrap">
  <aside class="side" id="side"><nav aria-label="Documentation">{side}</nav></aside>
  <main class="main">
    <p class="crumb">{group}</p>
    <h1>{title}</h1>
    {lead}
    <article class="prose">{body}</article>
    {pn}
    <p class="edit"><a href="{src}">Edit this page on GitHub</a></p>
  </main>
  <aside class="toc" aria-label="On this page">{toc_block}</aside>
</div>
<script src="{up}assets/docs.js?v={ASSET_V}"></script>
</body>
</html>
""".format(title=html.escape(title), desc=html.escape(desc), up=up, home=href("index"), repo=REPO, side="".join(side), ASSET_V=ASSET_V,
           group=html.escape(group), lead='<p class="lead">%s</p>' % desc if desc else "", body=body, pn=pn, src=src,
           toc_block=('<p class="side-h">On this page</p><ul>%s</ul>' % toc_html) if toc else "")


def load_nav():
    """nav.json groups; a group with "screens": "<section>" lists the console screens of that
    section (screens.json), and "api": true appends one page per OpenAPI document in api/."""
    nav = json.load(open(os.path.join(HERE, "nav.json"), encoding="utf-8"))
    screens = json.load(open(os.path.join(HERE, "screens.json"), encoding="utf-8"))
    apis = sorted((json.load(open(os.path.join(HERE, "api", f), encoding="utf-8")) for f in os.listdir(os.path.join(HERE, "api")) if f.endswith(".json")),
                  key=lambda d: d["x-repoio"]["order"])
    gen = {}
    for g in nav:
        if g.get("screens"):
            for sc in screens:
                if sc["section"] == g["screens"]:
                    slug = "console/" + sc["slug"]
                    g["pages"].append({"slug": slug, "title": sc["title"]})
                    gen[slug] = ("screen", sc)
        if g.get("api"):
            for d in apis:
                slug = "api/" + d["x-repoio"]["id"]
                g["pages"].append({"slug": slug, "title": d["info"]["title"]})
                gen[slug] = ("api", d)
    return nav, gen, apis


def main():
    nav, gen, apis = load_nav()
    global API_DOCS
    API_DOCS = apis
    flat = [dict(p, group=g["title"]) for g in nav for p in g["pages"]]
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(os.path.join(HERE, "assets"), os.path.join(OUT, "assets"))
    for i, p in enumerate(flat):
        if p["slug"] in gen:
            kind, data = gen[p["slug"]]
            m, body = (screen_page(data) if kind == "screen" else api_page(data))
        else:
            m, body = meta(open(os.path.join(HERE, "pages", p["slug"] + ".html"), encoding="utf-8").read())
        body = body.replace("{{ADR_INDEX}}", adr_index()).replace("{{API_INDEX}}", api_index(API_DOCS)).replace("{{REPO}}", REPO).replace("{{BRANCH}}", BRANCH)
        body, toc = add_ids(body)
        depth = path_of(p["slug"]).count("/")
        body = body.replace('src="img/', 'src="%sassets/img/' % ("../" * depth)).replace('href="/', 'href="%s' % ("../" * depth))
        doc = page(nav, p["slug"], m.get("title", p["title"]), m.get("description", ""), body, toc,
                   flat[i - 1] if i else None, flat[i + 1] if i + 1 < len(flat) else None, p["group"])
        dest = os.path.join(OUT, path_of(p["slug"]), "index.html")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        open(dest, "w", encoding="utf-8").write(doc)
    open(os.path.join(OUT, ".nojekyll"), "w").close()
    print("built %d pages into %s" % (len(flat), os.path.relpath(OUT, ROOT)))


if __name__ == "__main__":
    main()
