# ADR-0031 — Console theme: Quartz Light (sap_fiori_3)

- Status: **superseded** by ADR-0035 (Morning Horizon, 2026-12-24); accepted (2026-12-08, Mohamed: "هنخلي style quartz light"); amended by ADR-0033 (Repo.io brand layer).
- Supersedes: ADR-0010 (Morning Horizon, `sap_horizon`).
- Amends: CLAUDE.md §4 and §8, `docs/ui-pages.md`, `docs/user-journey.md` J1, `docs/milestone-plan.md` M4,
  `docs/brand/README.md`, `repoio-ui/UI_AGENT_GUIDE.md`, `repoio-ui/console/README.md`.
- Does not change: OpenUI5 (Apache 2.0), not SAPUI5; the shell controls (`sap.tnt.ToolPage` + `ToolHeader` +
  `SideNavigation` with search); Arabic RTL and English LTR as first-class directions; no dark variant; brand colours are
  not injected into theme parameters.

## Decision

The console runs on **Quartz Light**, `sap_fiori_3`, the SAP Fiori 3 theme, as the product owner asked after seeing the
list pages on the grid table (openspec/changes/grid-lists).

## Verified

- `themelib_sap_fiori_3` ships with OpenUI5 1.136.22 (the pinned version): the build resolves it from the framework
  packages and the console's own controls (sap.m, sap.f, sap.tnt, sap.ui.table, sap.uxap) have their `sap_fiori_3` theme.
- The console's CSS uses theme parameters (`var(--sap…)`) with fallbacks, so it follows the theme; widths tuned for
  Horizon's 72 font were checked on the list pages (the golden records quality column widened).

## Consequences

- `ui5.yaml` loads `themelib_sap_fiori_3` instead of `themelib_sap_horizon`; `index.html` boots with `sap_fiori_3`.
- Morning Horizon is SAP's newer default theme; Quartz Light is the earlier Fiori 3 theme. If a later OpenUI5 upgrade
  drops `sap_fiori_3`, the theme is revisited in that upgrade's ADR, not changed silently.
