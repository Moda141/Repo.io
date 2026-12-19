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
- **One interactive screen (2026-12-19/20, the owner's requests: "one screen — Customers takes me to its
  repositories, a repository to its customers, and so on, interactive"; then "no panel at the bottom, an orderly view,
  and the side panel as before"):** the page is a tree and a side panel; the earlier concept explorer (tree,
  graph, records mode, details panel, time slider, concept panel) is removed. **One network of clusters** (then "just this, with the features we talked about", on a reference of coloured
  star clusters with a hover card): the ontology small at the centre; each domain a hub in its colour on a circle
  around it; its repositories fanned out on the side away from the centre and the sources feeding them beyond. Opening
  a repository brings its golden records around it (one page of 12 from `GET /goldenRecords/{domain}`, rule 17), and
  its sources step out beyond them; opening a record brings its source records (from its `sourceKeys`, no extra read),
  each with a dotted line to its source system. The same data always lands in the same place; the camera glides to
  what was opened and the rest steps back. A node's size is its golden records; no published model → dashed. A legend
  of the domains' colours, zoom and pan, and a dock at the bottom that goes up one level and shows the path back
  (Domains › domain › repository › record). Hovering a node shows its card. **The side panel**
  (Details · Review queue · Admin): with nothing opened, four figures (golden records; domains with a published
  model; repositories and the source systems feeding them; the ontology's concepts and relationship types) and the
  domains ranked by golden records; with a node opened, what it is, its figures, its action ("Open golden records",
  "Open golden record") and what it connects to, each a link to open it. Every figure is the platform's own; nothing
  the platform does not have. With the ontology track, on this same screen (owner, 2026-12-20):
  relationship lines between records and a time slider in the bottom dock (1); in the side panel, the definition
  first (7), then "Rules" with a red mark on nodes with violations (4), "What follows from it" (5) and "What uses it"
  (6). Unusual networks (8) stay in Match detection; asking in Arabic (2) in the MCP server. `control/DomainNetwork.js` (plain SVG), `view/OntologyHome.fragment.xml`,
  `controller/OntologyHome.js`; `Ontology.controller.js` only starts it. (A "data river", a force-laid network with a
  figures strip, a bottom drawer, a ring layout, a sideways tree and one-level bubbles were tried on 2026-12-18/20 and replaced at the owner's request.)
- No sample data anywhere (CLAUDE.md hard rule 2). Arabic and English, RTL checked.

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.
