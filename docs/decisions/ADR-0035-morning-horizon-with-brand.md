# ADR-0035 — Console theme: Morning Horizon with the Repo.io brand layer

- Status: **accepted** (2026-12-24, Mohamed: "can we go back to the Morning Horizon (light) style, with our same theme").
- Supersedes: ADR-0031 (Quartz Light). Amends: ADR-0033 (the brand layer's base theme), CLAUDE.md §4 and §8.
- Does not change: OpenUI5 (Apache 2.0), the shell controls, the brand's colours, Arabic RTL and English LTR, no dark
  variant.

## Decision

1. The console runs on **`sap_horizon`** (Morning Horizon, light): rounded fields, cards and buttons, and SAP's current
   control design. It ships in the pinned OpenUI5 1.136.22 (`themelib_sap_horizon`).
2. The **brand layer stays** (ADR-0033) and is generated from Horizon's own files: its blues become the brand violets,
   the page background stays lightly tinted, and semantic, chart and avatar colours keep their values.
3. The **shell bar stays Ink** `#061235`. Horizon's own bar is light, so its dark texts, icons, search field and white
   buttons are restated for a dark bar in the same script (`SHELL`, `BAR_*`).

## Consequences

- `ui5.yaml` loads `themelib_sap_horizon`; `index.html` boots with `sap_horizon`; the mapping in
  `scripts/make-console-theme.py` maps Horizon's values. CI still fails if the generated file is not current.
- Selected rows in the console's own lists follow the theme's selection colour instead of a fixed blue.
