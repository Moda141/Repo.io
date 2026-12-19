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
- **One interactive screen (2026-12-19, the owner's request: "one screen — Customers takes me to its repositories, a
  repository to its customers, and so on, interactive"):** the page is the network only; the earlier concept explorer
  (tree, graph, records mode, details panel, time slider, concept panel) is removed. The ontology sits at the centre;
  each domain is a hub in its own colour joined to it by a moving line; its repositories around it and the source
  systems feeding them outside. A node's size is its golden records; no published model → dashed. **The walk:**
  picking a domain moves the camera to it and opens its drawer (golden records, quality, model, its repositories);
  picking a repository brings in its golden records around it — one page of 12 from `GET /goldenRecords/{domain}`
  (rule 17, never the whole table) — and the drawer lists them; picking a record brings in its source records (from
  the record's `sourceKeys`, no extra read), each with a dotted line to its source system, and the drawer offers
  "Open golden record". One repository and one record are open at a time; nodes already placed stay put and new ones
  fan out from their parent; the camera glides to what was opened. A breadcrumb (the ontology › domain › repository ›
  record › source record) walks back. Hovering a node shows its card (type, name, figures). The review queue and admin
  open from the page bar. Every figure is the platform's own; nothing the platform does not have. The concepts and
  their definitions, rules, inferences and impact come back on this same screen with the ontology track.
  `control/DomainNetwork.js` (plain SVG, seeded force layout), `view/OntologyHome.fragment.xml`,
  `controller/OntologyHome.js`; `Ontology.controller.js` only starts it. (A "data river" and an earlier network with
  a figures strip were tried on 2026-12-18 and replaced at the owner's request.)
- No sample data anywhere (CLAUDE.md hard rule 2). Arabic and English, RTL checked.

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.
