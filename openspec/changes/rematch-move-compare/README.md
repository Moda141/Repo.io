# Re-match: compare one move before applying (and two console fixes)

Status: implemented (2026-12-17). Asked by the product owner on 2026-12-17.

## Why

The re-match results list sample records that move from one golden record to another (record · From · To). An owner
cannot tell from two master IDs whether the move is right. He asked for a **View** link per row that opens a page with
the two golden records side by side and the numbers of what will be merged, so checking a result is easy.

## What

1. **View** column in the "Records that move (sample)" table of the re-match results dialog (Models & rules). It
   opens the page **Re-match: compare a move** (route `rematchMove`, opaque link, ADR-0032).
2. The page, for one moving source record of a finished preview:
   - **Side by side:** each attribute of the repository's model in rows; columns **From** (the golden record it leaves),
     **To** (the golden record it joins; "a new golden record" when it starts one) and **The moving record** (its own
     source values). A row whose From and To values differ is marked; the record's value is marked where it agrees with
     To. Values come from the golden records API, masked by the server as everywhere (ADR-0022, ADR-0028).
   - **What will be merged:** records together after the move (the preview's cluster), how many of them are in To
     now, how many come from From with this record, how many from other golden records and how many are not linked
     yet; To's records now and how many stay; From's records now and how many leave with the record; the scores the
     preview gave this record (match probability and decision) against the cluster it joins and other candidates.
   - Links to open From and To in Golden records.
3. **API:** `GET /api/v1/rematch/{run}/moves?sourceKey=` (stewards and admins, as the rest of re-match). Reads the
   preview's shadow tables (`rematch.<d>_xref`, `rematch.<d>_pairs`) and the live cross-reference through Trino,
   side by side; answers keys, master IDs, counts and scores only, never record values. 409 when the preview is not
   available any more (applied, expired, cancelled). It is a read the user starts on one record (CLAUDE.md rule 17).
4. **Fixes in the same change**
   - *Side navigation:* opening or closing it slid for 0.3 s, narrowing the page in every frame, and the page's grids
     jumped once more after the slide. Now the side bar changes in one step; the page is hidden for that step and
     fades in once its new layout has settled (`util/sideNav.js`, `GridFit.refitAll`).
   - *Golden records filter values:* a filter field shown after the first page was asked for (a field the records carry
     that the model does not list, or the page's data read again in the background while the first page was on its
     way) got its values only after a browser refresh. The asked fields are now recorded only when the read goes out,
     and a shown field without values is asked for alone once the page is in (`_lateFacets`).

## Not in this change

- Approving or rejecting a single move: a preview is applied whole; a wrong move is fixed by changing the model's rules
  and previewing again, or by a steward after apply.
