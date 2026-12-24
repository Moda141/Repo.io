# ADR-0033 — Console theme: Repo.io brand on Quartz Light

- Status: **accepted** (2026-12-15, Mohamed: "تمام تقدر تنفذ موضوع ال theme ده دلوقت", after the review of the UI SDK
  for commercial sale).
- Amended by: ADR-0035 (the base theme is `sap_horizon`; the brand layer stays).
- Amends: ADR-0031 (the console stays on `sap_fiori_3`; its "brand colours are not injected into theme parameters" no
  longer holds), CLAUDE.md §4 and §8, `docs/brand/README.md`.
- Does not change: OpenUI5 (Apache 2.0), the shell controls, Arabic RTL and English LTR, no dark variant.

## Context

Repo.io is to be sold. A console that looks exactly like an SAP product reads as a copy of one; rebuilding it on another
design system (a Repo.io SDK, IBM Carbon) costs months and loses the patterns and the RTL support OpenUI5 has. A theme
change gives the product its own look without rebuilding a screen.

## Decision

The console keeps `sap_fiori_3` as its **base** theme (every control ships in it, ADR-0031) and carries a **Repo.io
brand layer** over it, `webapp/css/theme-repoio.css`:

1. **Theme parameters**: the Fiori blues become the brand violets (Violet `#7C3AED`, hover `#6D28D9`, selected and
   text `#5B21B6`, light tints from Lavender Mist), the shell becomes Ink `#061235`, the page background is lightly
   tinted. Semantic colours (positive, critical, negative, information) and chart palettes are not touched, so status
   keeps its meaning.
2. **Hard-coded rules**: a few libraries (`sap.tnt`, `sap.ui.unified`, parts of `sap.m`) colour some states with literal
   values instead of parameters; the same rules are restated with the brand values.
3. The layer is **generated** by `scripts/make-console-theme.py` from the pinned OpenUI5 theme files, so a UI5 upgrade
   re-runs the script instead of hand-editing CSS; CI checks the file is up to date.
4. The console's own CSS uses theme parameters instead of literal Fiori/Horizon blues, so it follows the brand.

## Consequences

- One mapping table (in the script) is the brand's definition for the console. Changing a brand colour is one line and a
  re-run.
- The 72 font stays (it ships in the Apache 2.0 theme package); the brand's Outfit for headings is a later step.
- Product names: "SAP" and "Fiori" are not used in Repo.io's name or marketing; "works with SAP C4C / ERP" is.
- A full compiled theme (a UI5 theme library with its own id) remains possible later; the brand layer is the step that
  needs no new build tooling.
