# Repo.io console theme (brand layer on Quartz Light)

Status: approved 2026-12-15 (Mohamed). Decision: ADR-0033.

## Why
The console should look like Repo.io, not like an SAP product, before it is sold — without rebuilding screens.

## What
1. `scripts/make-console-theme.py` reads the pinned `sap_fiori_3` theme CSS of the libraries the console loads and
   writes `repoio-ui/console/webapp/css/theme-repoio.css`:
   - theme parameters mapped from the Fiori blue family to the brand violets; shell to Ink; background tinted;
   - rules that hard-code those blues restated with the brand values (LTR and RTL selectors alike);
   - semantic, chart, avatar, accent and illustration colours left as they are.
2. The manifest loads `theme-repoio.css` before `style.css`.
3. `style.css` and chart colours use theme parameters / the brand palette instead of literal blues.
4. CI: the docker-smoke job re-runs the script and fails if the file differs.

## Acceptance
- No Fiori blue (`#0a6ed1`, `#0854a0`, `#085caf`, `#0070f2`) left in the rendered console's key surfaces: shell,
  side navigation selection, buttons, links, tabs, list selection, focus on fields (checked by screenshot and by
  computed styles on Home, Golden records, a record page, Domain management, Models & rules, in EN and AR).
- Status colours unchanged.
- Console e2e and the UI budget pass.
