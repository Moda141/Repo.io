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


def page(nav, slug, title, desc, body, toc, prev, nxt, group):
    depth = slug.count("/") + (0 if slug == "index" else 1)
    up = "../" * depth
    href = lambda s: up + ("" if s == "index" else s + "/")
    side = []
    for g in nav:
        side.append('<p class="side-h">%s</p><ul>' % html.escape(g["title"]))
        for p in g["pages"]:
            cur = ' class="current" aria-current="page"' if p["slug"] == slug else ""
            tag = ' <span class="tag">%s</span>' % p["tag"] if p.get("tag") else ""
            side.append('<li><a href="%s"%s>%s%s</a></li>' % (href(p["slug"]), cur, html.escape(p["title"]), tag))
        side.append("</ul>")
    toc_html = "".join('<li class="%s"><a href="#%s">%s</a></li>' % (t, i, html.escape(x)) for t, i, x in toc)
    pn = ""
    if prev or nxt:
        pn = '<nav class="pn">%s%s</nav>' % (
            '<a class="prev" href="%s"><span>Previous</span>%s</a>' % (href(prev["slug"]), html.escape(prev["title"])) if prev else "<span></span>",
            '<a class="next" href="%s"><span>Next</span>%s</a>' % (href(nxt["slug"]), html.escape(nxt["title"])) if nxt else "")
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
<link rel="stylesheet" href="{up}assets/docs.css">
<script>try{{var t=localStorage.getItem('repoio-docs-theme');if(t)document.documentElement.dataset.theme=t}}catch(e){{}}</script>
</head>
<body>
<header class="top">
  <button class="menu" aria-label="Open navigation" aria-expanded="false" aria-controls="side">&#9776;</button>
  <a class="brand" href="{home}"><img class="logo light" src="{up}assets/logo.svg" alt="repo.io"><img class="logo dark" src="{up}assets/logo-on-dark.svg" alt="repo.io"><span class="docs">Docs</span></a>
  <span class="ver" title="The platform is in design; see Status and roadmap">Design preview</span>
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
<script src="{up}assets/docs.js"></script>
</body>
</html>
""".format(title=html.escape(title), desc=html.escape(desc), up=up, home=href("index"), repo=REPO, side="".join(side),
           group=html.escape(group), lead='<p class="lead">%s</p>' % desc if desc else "", body=body, pn=pn, src=src,
           toc_block=('<p class="side-h">On this page</p><ul>%s</ul>' % toc_html) if toc else "")


def main():
    nav = json.load(open(os.path.join(HERE, "nav.json"), encoding="utf-8"))
    flat = [dict(p, group=g["title"]) for g in nav for p in g["pages"]]
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(os.path.join(HERE, "assets"), os.path.join(OUT, "assets"))
    for i, p in enumerate(flat):
        m, body = meta(open(os.path.join(HERE, "pages", p["slug"] + ".html"), encoding="utf-8").read())
        body = body.replace("{{ADR_INDEX}}", adr_index()).replace("{{REPO}}", REPO).replace("{{BRANCH}}", BRANCH)
        body, toc = add_ids(body)
        depth = p["slug"].count("/") + (0 if p["slug"] == "index" else 1)
        body = body.replace('src="img/', 'src="%sassets/img/' % ("../" * depth)).replace('href="/', 'href="%s' % ("../" * depth))
        doc = page(nav, p["slug"], m.get("title", p["title"]), m.get("description", ""), body, toc,
                   flat[i - 1] if i else None, flat[i + 1] if i + 1 < len(flat) else None, p["group"])
        dest = os.path.join(OUT, "index.html" if p["slug"] == "index" else os.path.join(p["slug"], "index.html"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        open(dest, "w", encoding="utf-8").write(doc)
    open(os.path.join(OUT, ".nojekyll"), "w").close()
    print("built %d pages into %s" % (len(flat), os.path.relpath(OUT, ROOT)))


if __name__ == "__main__":
    main()
