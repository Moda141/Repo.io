# Change · Tables in the request form

Status: **approved** by Mohamed in chat, 2026-12-23 ("close M4"). Target: M4, rows 21 and 22 (ADR-0015 §1c, §3).

## Rules

1. A template's author adds a **request field of type "Repeating rows"** and defines its columns: names in Arabic and
   English, a type (text, number, date, yes / no, reference list), required or not. At most 20 columns.
2. The field's own settings tighten it: fewest and most rows, columns whose values may not repeat together, columns left out.
3. The requester adds and removes rows; the server checks every row again: required cells, formats, list values, limits,
   repeated rows, at most 200 rows. An error names the row and the column.
4. Rows are request data: kept with the request, shown to the approver, never written to the golden record (ADR-0015 §1c).
   Repeating groups of the model itself (sales areas) come when models have them (model-driven-mastering, Out).
5. A column of a reference list takes only lists that serve the template's domain and system.

Attachments wait for ADR-0034.

## Acceptance

- Service tests: a table's definition and its rows, each rule refused by name.
- End to end: a request with rows is refused for a bad row, accepted when right, and its rows come back for the approver.
