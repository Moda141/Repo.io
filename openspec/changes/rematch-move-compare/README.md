# Re-match: compare one move before applying (and two console fixes)

Status: implemented (2026-12-17). Asked by the product owner on 2026-12-17.

## Why

The re-match results list sample records that move from one golden record to another (record · From · To). An owner
cannot tell from two master IDs whether the move is right. He asked for a **View** link per row that opens a page with
the two golden records side by side and the numbers of what will be merged, so checking a result is easy.

## What

1. **Preview** column in the "Records that move (sample)" table of the re-match results dialog (Models & rules). Its
   link opens a second popup over the results (changed from a page the same day, at the owner's request: "pop window,
   not a page"), so the owner checks one row and goes on to the next.
2. The popup, for one moving source record of a finished preview:
   - **What they have in common:** only the attributes both golden records have a value for (for a record that starts
     a new golden record: the record and From), in rows; columns **From** (the golden record it leaves), **To** (the one
     it joins) and **The moving record** (its own source values). A row whose From and To values differ is marked; the
     record's value is marked where it agrees with To. Values come from the golden records API, masked by the server as
     everywhere (ADR-0022, ADR-0028).
   - **What will be merged:** records together after the move (the preview's cluster) and where they are now (in To,
     from From with it, from other golden records, not linked yet); how many of From's records leave with it and
     whether From is left empty (Inactive); the preview's score for the record against the records it joins.
3. **API:** `GET /api/v1/rematch/{run}/moves?sourceKey=` (stewards and admins, as the rest of re-match). Reads the
   preview's shadow tables (`rematch.<d>_xref`, `rematch.<d>_pairs`) and the live cross-reference through Trino,
   side by side; answers keys, master IDs, counts and scores only, never record values. 409 when the preview is not
   available any more (applied, expired, cancelled). It is a read the user starts on one record (CLAUDE.md rule 17).
4. **Fixes in the same change**
   - *Side navigation:* opening or closing it narrowed the page in every frame of its slide, and the page's grids
     jumped once more after it. Now it moves as SAP Fiori's flexible column layout moves its columns (the owner's
     reference, 2026-12-18): the side bar slides (0.3 s) while the page keeps its width, clipped at its edge, so nothing
     inside it moves; the page takes its new width in one step when the slide ends, its grids refitted then
     (`util/sideNav.js`, `GridFit.refitAll`).
   - *Golden records filter values:* a filter field shown after the first page was asked for (a field the records carry
     that the model does not list, or the page's data read again in the background while the first page was on its
     way) got its values only after a browser refresh. The asked fields are now recorded only when the read goes out,
     and a shown field without values is asked for alone once the page is in (`_lateFacets`).

## Not in this change

- Approving or rejecting a single move: a preview is applied whole; a wrong move is fixed by changing the model's rules
  and previewing again, or by a steward after apply.
