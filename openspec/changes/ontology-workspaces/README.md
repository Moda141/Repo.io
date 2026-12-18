# Ontology Explorer on the new plan: one page, the concept tells everything (layout now)

Status: layout implemented (2026-12-18). The owner asked for the ontology's look on the new plan ("look only; the
capabilities in their turn"), then for a simpler shape than one tab per capability (agreed the same day).

## What

- **One page, the map at its centre** (today's editor: concepts and records), with a **time** slider in its dock,
  off until capability 1 (the map as it was on a date).
- **The concept's details panel holds what the ontology knows about it**, each part with a line on what it will show
  and a pill "Ontology capability N · in its turn of the plan": its **definition for everyone** (7), its **business
  rules** and violations (4), **what follows from it** with the reasons (5), and **what uses it** (6: models,
  templates, reports, workflows, agents). One place, no tabs.
- **Where the other capabilities live:**
  - **Arabic matching vocabulary (3):** removed by the owner (2026-12-18); not built.
  - **Unusual networks (8):** suggestions in Match detection, among the stewards' other reviews (when built; no empty
    section there now).
  - **Ask in Arabic (2):** in the MCP server, for AI agents.
- **A home view, "Overview" (2026-12-18; the owner's reference was a domains overview with a summary panel, and he
  asked for the same spirit in Repo.io's own design, then picked "the data river"):** the page opens on one river —
  source systems → repositories → domains → the ontology. A band's width is the golden records it carries; a source's
  band is a thin moving line (the platform does not split a repository's golden records by source). Each column is
  headed by its figure (source systems feeding repositories; repositories and their golden records; domains with a
  published model; the ontology's concepts and relationship types). Picking a node lights its whole stream and opens a
  drawer under the river: its figures and what it connects to (a domain → its repositories and "Show its concepts"; a
  repository → its sources and "Open golden records"; a source → its last sync and the repositories it feeds). The
  review queue and admin open from the page bar. A dock switches Overview · Concepts · Records. Every figure is the
  platform's own (util/live); nothing the platform does not have (no query counts, contributors or usage until the
  ontology service and the MCP server record them). Mirrored in RTL. `control/DomainRiver.js` (plain SVG),
  `view/OntologyHome.fragment.xml`, `controller/OntologyHome.js` (mixin).
- No sample data anywhere (CLAUDE.md hard rule 2). Arabic and English, RTL checked.

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.
