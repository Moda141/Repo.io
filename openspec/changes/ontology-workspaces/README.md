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
- **A home view, "Overview" (2026-12-18; the owner's references: a domains overview with a summary panel, then a
  network of coloured clusters with a hover card — "something like this", in Repo.io's own design):** the page opens
  on one network. The ontology sits at the centre; each domain is a hub in its own colour joined to it by a moving
  line; its repositories sit around it and the source systems feeding them on the outside (a source feeding two
  domains sits between them). A node's size is its golden records; a domain or repository without a published model
  is dashed. Hovering a node shows its card (type, name and figures); picking it lights its neighbourhood and opens a
  drawer under the network with its figures and what it connects to (a domain → its repositories and "Show its
  concepts"; a repository → its sources and "Open golden records"; a source → its last sync and the repositories it
  feeds). Four figures head the page (source systems; repositories and golden records; domains with a published
  model; the ontology's concepts and relationship types); the review queue and admin open from the page bar; a
  legend, zoom and a dock (Overview · Concepts · Records). Every figure is the platform's own (util/live); nothing the
  platform does not have (no query counts, contributors or usage until the ontology service and the MCP server record
  them). Arabic and English. `control/DomainNetwork.js` (plain SVG, a small seeded force layout),
  `view/OntologyHome.fragment.xml`, `controller/OntologyHome.js` (mixin). (A "data river" version was tried the same
  day and replaced at the owner's request.)
- No sample data anywhere (CLAUDE.md hard rule 2). Arabic and English, RTL checked.

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.
