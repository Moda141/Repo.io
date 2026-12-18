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
  - **Arabic matching vocabulary (3):** in Models & rules, on the Match tab, under the match rules it feeds — a
    section with its pill now, filled in its turn.
  - **Unusual networks (8):** suggestions in Match detection, among the stewards' other reviews (when built; no empty
    section there now).
  - **Ask in Arabic (2):** in the MCP server, for AI agents.
- No sample data anywhere (CLAUDE.md hard rule 2). Arabic and English, RTL checked.

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.
