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
  and the side panel as before"):** the page is the network and a side panel; the earlier concept explorer (tree,
  graph, records mode, details panel, time slider, concept panel) is removed. **The network is laid out on rings**, the
  same every time: the ontology at the centre, then the domains, their repositories, an opened repository's golden
  records, and the source systems on the outside; each domain owns a sector and everything of that domain sits in it,
  so nothing overlaps. Faint dashed rings carry their names. A node's size is its golden records; no published model
  → dashed. **The walk:** picking a domain moves the camera to it; picking a repository brings in its golden records on
  their ring — one page of 12 from `GET /goldenRecords/{domain}` (rule 17, never the whole table); picking a record
  brings in its source records (from its `sourceKeys`, no extra read), each with a dotted line to its source system.
  One repository and one record are open at a time; the camera glides to what was opened; a breadcrumb (the ontology
  › domain › repository › record › source record) walks back. Hovering a node shows its card. **The side panel**
  (Details · Review queue · Admin): with nothing opened, four figures (golden records; domains with a published
  model; repositories and the source systems feeding them; the ontology's concepts and relationship types) and the
  domains ranked by golden records; with a node opened, what it is, its figures, its action ("Open golden records",
  "Open golden record") and what it connects to, each a link to open it. Every figure is the platform's own; nothing
  the platform does not have. The concepts and their definitions, rules, inferences and impact come back on this same
  screen with the ontology track. `control/DomainNetwork.js` (plain SVG), `view/OntologyHome.fragment.xml`,
  `controller/OntologyHome.js`; `Ontology.controller.js` only starts it. (A "data river", a force-laid network with a
  figures strip and a bottom drawer were tried on 2026-12-18/19 and replaced at the owner's request.)
- No sample data anywhere (CLAUDE.md hard rule 2). Arabic and English, RTL checked.

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.
