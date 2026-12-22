# Source table data model view

Status: approved by the owner 2026-12-22 ("start now"); in progress

## 1. Why

The source table page lists "Associations (0)" and nothing can fill it: the console passes a fixed empty list and no
table stores a link between source tables. The owner wants to link a source table to others in a **data model view**
(table cards, lines between columns), with smart suggestions.

## 2. What the user sees

Settled with the owner on 2026-12-22, after a first version drew the model inside the page:

- **Associations** on the source table page is a table: the linked table, the linked columns, the relation, who changed it
  and when, and an edit button; **Add link** and **Open data model** above it.
- **The data model is a window** over the page: on one side the tables and their columns with a search; the canvas, each
  table a small card with its rows and columns, each link an arrow with its comparison on it (= exact, ≈ fuzzy); below, the
  selected table's latest records (restricted values masked by the service). The selected table and those linked to it
  stand out, the others are muted. A dashed arrow is a suggestion.
- A link is made by dragging a card's dot onto another card, by **Add link** (the keyboard and touch path), or from a
  suggestion. An arrow opens the link: its column pairs (one to five), exact or fuzzy with a least similarity per pair,
  the relation, and the check. Save, or remove it after a confirmation.
- Cards are moved, the canvas panned and zoomed. English and Arabic.

## 3. Smart suggestions

- Computed by the service, from: the likeness of the column names, the value type and pattern, and the share of values
  both columns have in a sample. Each suggestion shows its confidence and why.
- A suggestion is never saved without the user. Confidence limits are settled by measuring on the real tables.
- Columns with fewer than five different values (a status, a type) are never suggested: they are found everywhere.
- **Check:** on the latest 300 records, the share linked, with no match, and with more than one match. It says it is a sample. A check that would
  compare with more than 20,000 rows is refused and asks for an exact pair.

## 4. Rules

- A link describes how two source tables relate. It never merges records: matching stays with Splink and the model's
  match rules. A fuzzy pair with more than one match stays unlinked.
- Raw data is never changed.
- Stewards and admins only, as the source tables themselves. When role to domain grants arrive (M5), a link needs a
  grant on **both** tables. Values are compared on the server; answers carry column names, shares and counts, never values.
- One link per two tables, with up to five column pairs that must all agree. A table is not linked to itself yet
  (a parent account): later, if asked for.
- The likeness of two texts here is a small Jaro-Winkler of its own, for suggesting and checking links; matching records
  stays Splink's.
- Every save and removal is audited.
- Opening the page reads saved links from Postgres only. Suggestions and the check run when asked, on a sample; the new
  read gets a timing in `scripts/e2e-trial.sh` (CLAUDE.md rule 17).

## 5. Design

- Postgres (new Flyway migration): `source_association` (id, from and to domain and source system, relation, pairs as
  JSONB with columns, compare and least similarity, author, times).
- Service: its own resource with a query class behind it; `SourceTableResource` does not grow. OpenAPI in the same change.
- Console: a control for the canvas and a controller of its own; `Table.controller.js` does not grow.

## 6. Later, decided separately

A column brought from the linked table (for example an employee's name beside the owner's code), computed at processing
time and usable in the data model. Open: which value wins when a record has several matches, and reprocessing when the
other table changes.

## 7. Acceptance

- A link saved on one table shows on both, after a reload.
- A user who is neither steward nor admin gets 403 (API test); the grant on both domains is tested with M5.
- Suggestions on two tables with a known shared key rank that pair first.
- Drag and the pop-up both create a link; both languages checked by screenshot before deployment.
