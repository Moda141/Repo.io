# Ontology Explorer: one workspace per capability (layout now, capabilities in their turn)

Status: layout implemented (2026-12-18). Asked by the product owner on 2026-12-18: "the ontology's look on the new plan —
look only; the capabilities in their turn of the plan".

## What

The Ontology Explorer gets a row of workspaces under its toolbar, one per capability recorded in the plan's Ontology
track (docs/milestone-plan.md, 2026-12-18):

| Tab | Capability | Now |
|---|---|---|
| Knowledge map | 1 | Today's editor (concepts / records graph), plus a **time** slider in its dock, disabled until capability 1 |
| Matching vocabulary | 3 | The five groups (synonyms, spellings, nicknames and titles, Arabic ↔ Latin, branch and parent) and the terms table |
| Business rules | 4 | Key figures (rules, violations, sent to stewards, last checked) and the rules table |
| Inference | 5 | Derived facts table with its "why" column |
| Impact | 6 | Concept picker (disabled), counts by kind (models, templates, reports, workflows, agents), what-uses-it table |
| Definitions | 7 | Definitions table (concept, definition, used by, owner, version) |
| Networks | 8 | Key figures and the suggestions table |

Each workspace has a header (icon, title, one line on what it does) and a pill "Ontology capability N · in its turn of
the plan". Every table is empty and says it fills in when its capability is built: **no sample data** (CLAUDE.md
hard rule 2). Arabic and English both, RTL checked.

Capability 2, asking in Arabic, has no workspace here: it lives in the MCP server for AI agents (the owner, 2026-12-18).

## Not in this change

The capabilities themselves: each gets its own spec under `openspec/changes/` before code, in its turn of the plan.

## Files

`view/Ontology.view.xml` (tabs, time slider, map-only parts), `view/OntologyWorkspaces.fragment.xml` (the six
layouts), `css/style.css`, i18n (en, ar).
