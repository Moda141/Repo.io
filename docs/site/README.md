# Documentation site

Static HTML documentation for Repo.io, published to GitHub Pages
(https://moda141.github.io/Repo.io/) by `.github/workflows/docs.yml` on every
push to `main` that touches `docs/`.

## Build and preview

```bash
python3 docs/site/build.py                        # writes docs/site/_site/
python3 -m http.server -d docs/site/_site 8000    # open http://localhost:8000
```

Python 3 only; no packages.

## Layout

| Path | Purpose |
|------|---------|
| `build.py` | Wraps each page in the layout, builds the sidebar, "On this page" and the ADR index |
| `nav.json` | Sidebar groups and page order |
| `pages/` | One HTML fragment per page; first line `<!-- title: … \| description: … -->` |
| `screens.json` | Console screen pages: route, intro, numbered highlights, features |
| `api/` | OpenAPI documents rendered as the API reference |
| `tools/` | `capture.js` (annotated screenshots), `to-webp.py`, `export-openapi.py` |
| `assets/` | `docs.css`, `docs.js`, logos and `img/` screenshots (from the console prototype) |

See the "Writing these docs" page for the building blocks and rules.

## One-time setup

Repository Settings → Pages → Source: **GitHub Actions**.
