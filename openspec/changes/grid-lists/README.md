# List pages on the grid table; golden records columns from the repository's model

Status: approved by Mohamed in chat, 2026-12-08 ("كل ال page اللي بتعرض list … تبقي grid ذي fiori", "ال golden recoreds …
كل recored يبقي في الداتا الخاصه بتاعت ال Repo بتاعه مش fiilds ثابته"). UI only: no API contract change.

## Why

- List pages mixed two tables: the grid (sap.ui.table, Fiori's grid table for large lists) on golden records, quarantine and
  match review, sap.m responsive tables elsewhere. An empty grid kept one row of height, so its "no data" message was clipped.
- The golden records list showed four fixed slots per kind of repository (util/goldenKinds.js), so a repository whose model
  has other attributes (ADR-0028) showed the wrong fields or none.

## What changes

1. `rc:Grid` (control/Grid.js), a sap.ui.table.Table (OpenUI5) with the list defaults: height follows the rows (up to 15,
   then it scrolls; an empty table keeps four rows of height for its illustrated "no data" message), row press (a click on a
   row, not on a link or button in it) with the row's context, `mode="MultiSelect"` and sap.m.Table's selection calls
   (`getSelectedItems`, `removeSelections`, `selectionChange`), so the pages' controllers keep their selection code.
2. These list tables move to it, cells unchanged: job runs, streams, data sync, workflows, connections, request templates,
   reports, DQ tests, DQ alerts (fired, rules), broadcasts, audit log, reference data, employees, users, API tokens and MCP
   tools. Kept on sap.m for now: open requests (row selection bound to the data) and the templates catalog (grouped).
   The existing grids keep four rows of height when empty.
3. Golden records (J2), Fiori List Report: the filter bar is open by default; the table's columns after the record (name and
   master ID) are the attributes of the repository's published model (the latest model when none is published; a repository
   without a model shows the attributes its records carry), labelled in the reader's language, nested attributes
   (`address.city`) included. The first six show; Columns chooses, kept per repository. The filter bar has a field for each
   attribute that is not sensitive (the server refuses the others), with the values the repository holds counted on the
   server; the first three show, Adapt Filters chooses. The two value cards of the visual filters are the first two
   attribute fields shown. Values are the API's, masked by the server where the reader may not see them (ADR-0022).

4. Golden records as a Fiori list report (the product owner's reference image): the variant is the page title, Share
   beside it; the filter fields end with a colon and Go follows them; the editing status is a filter, not tabs; the table
   sits on a card with its count, Create, the record actions, the filter view switch, columns and export; an icon per
   record, the master ID and the name in bold, a highlight for an open request, review, a record no source holds or low
   quality. A record opens beside the list (flexible column layout, as quarantine): `golden/{domain}?repo=&record=`, with
   previous / next, full screen and close in the record's title; the list keeps its first columns while a record is open.
   The record's own address (`golden-records/{repo}/{id}`) opens the list with the record beside it.

5. Field mapping (projection in data sync, write-back in the workflow designer; `control/FieldMapper.js`), asked for on
   2026-12-09 ("الشكل ده … و الscroll رخم"): two views of the same mapping, switched in its bar.
   - **Table** (default): one row per model field — the field (type, required, key), the source column picked from a
     searchable list of the source's columns, its transformation (fx), its value mapping and its state (mapped, required
     and missing in red). Only the model's fields are listed, however many columns the source has.
   - **Lines**: the source column of each mapped field sits on the row of its field, so every line is straight and none
     cross (a column feeding several fields keeps a free row for each); the columns not used are folded under "Other
     columns (n)", opened by a search that finds one; hovering a field or a column lights its lines and fades the others.
   - One scroll for the whole mapping (the column heads stay on top) instead of a long page; one search for both sides.
   The mapping itself, auto-map, fx and drag-and-drop are unchanged.

6. Golden records, as decided on 2026-12-09: the **list** has the same standard columns in every repository — image, master
   ID, name, sources, quality, rating, editing status, last change; the model's attributes stay available as optional
   columns (Columns), after the standard ones, and as filter fields. The **record page** shows the repository's own
   data: its fields are the attributes of the repository's model (labels, order, required, sensitivity), its header the
   first attributes with a value, instead of the fixed groups per kind (`util/modelAttrs.js` serves both).

7. List grids fill the page's height (`util/gridFit.js`, asked for on 2026-12-09): as many rows as fit between the
   table's top and the bottom of the window (one screen of the page's scroll for a table further down), never more than
   the data has; recounted with the data, the window and the page's scroll area; a first guess from the window so the
   first drawing is not redone. Detail pages with several tables (repository, table) keep up to 15 rows. When every
   column has a fixed width, the widest takes the rest of the row and gives way first when the row is too narrow.

8. Golden records list in the look of SAP's "Display Customer List" (asked for on 2026-12-10; the columns of item 6
   unchanged): compact rows (32 px), the table on the page instead of a card, its title "Golden records (n)", the ID
   and the name as links that open the record beside the list, sources as text, quality as a number, the editing status
   on one line, the last change with its author's avatar on one line; Go then Adapt Filters at the end of the filter
   bar; "Request a change" in the toolbar for the selected record instead of a button and an arrow on every row.

## Acceptance

- Every converted page opens without console errors; selection, row press and toolbar actions work; an empty list shows its
  message whole.
- Field mapping: picking or typing a source column in the table maps the field, emptying it unmaps it; in Lines every
  mapped pair is drawn as a straight line; both views in Arabic RTL and English LTR.
- A list page at 1600×900: the grid ends within one row of the window's bottom; the UI budget passes.
- Golden records: the columns and filter fields are the repository's model attributes (a vendor repository shows the vendor
  model's); an attribute filter narrows the list on the server; the UI budget (performance-baseline) passes.
