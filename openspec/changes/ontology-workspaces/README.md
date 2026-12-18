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
- **A home view, "Domains" (2026-12-18, the owner's reference: a domains overview with a summary panel, "same
  spirit, our own design"):** the page opens on the four governed domains orbiting the ontology core. Each domain is
  a bubble sized by its golden records, its repositories as moons on its ring (filled when published, dashed when a
  draft), a dashed bubble while the domain has no published model, and a line from the core that flows while it has
  one. Beside it, a summary panel: four figures (golden records; domains with a published model; repositories and the
  source systems feeding them; the ontology's concepts and relationship types), then tabs — **Details** (the domains
  ranked by golden records with their quality; a picked domain's repositories, and "Show its concepts" to the graph),
  **Review queue** (ontology versions in review) and **Admin** (namespace, prefix, version, validate, SPARQL). A dock
  switches Domains · Concepts · Records. Every figure is the platform's own (util/live); nothing is shown the platform
  does not have (no query counts, contributors or usage until the ontology service and the MCP server record them).
  `control/DomainOrbit.js` (plain SVG), `view/OntologyHome.fragment.xml`, `controller/OntologyHome.js` (mixin).
- No sample data anywhere (CLAUDE.md hard rule 2). Arabic and English, RTL checked.

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.
