# ADR-0014 — Global search in the top bar

- Status: **accepted** (2026-11-23, Mohamed). The search bar only, with no
  separate search page. Back end: option A with the guardrails in §4.
- Amends: `docs/ui-pages.md` (Global search, G5) and journey J2.
- Does not change:
  - Explore stays the record-discovery workspace (the Golden records list).
  - Golden-record detail is always read from the repository (Iceberg).
  - Every result is filtered server-side by role→domain grants.

## Context

The top bar search only filtered the navigation tree. Stewards and data
owners want to type anything they know, such as a name in Arabic or English,
an ID, a phone number, a table, a column or a test, and land on it. They want
to do this from the bar itself, without leaving the page they are on.

## Decision

### 1. One search field, results under it

- **Opening the panel:** typing opens a results panel under the field. `/`
  focuses the field from anywhere, `↓` moves into the results, Enter opens
  the highlighted result (from the field: the best match), and Esc closes the
  panel.
- **What the panel shows:**
  - the result count;
  - typed filters as removable chips (`type:`, `domain:`, `owner:`,
    `source:`, in English or Arabic, such as `نوع:جدول`);
  - type chips with counts: the four most relevant types, the rest under
    More;
  - a **best match** row on top;
  - the groups ordered by their best result, four per type, with a "Show
    all" link per type;
  - a **preview pane** next to the list, which follows the mouse or the
    keyboard. It has enough to tell same-name records apart: for a golden
    record, its phones, place, source records, quality and last change. It
    also has actions: Open, Lineage or Test cases, and Copy ID.
- **Empty field:** the panel shows this browser's recent searches (local only)
  and "browse by type".
- **Types searched:**
  - golden records and change requests;
  - domains and repositories;
  - source systems and tables;
  - data quality tests;
  - workflows and reports;
  - ontology concepts and their definitions (no separate glossary, ADR-0023 amended 2026-12-12);
  - people and console pages.
- **Matching:**
  - every word must match, as a prefix of a word in the name;
  - Arabic is normalised (hamza forms, taa marbuta, alef maqsura, diacritics,
    tatweel, Arabic-Indic digits);
  - code-like IDs match exactly or in part;
  - phone numbers match in any format (spaces, +20 or 0020).
- **Opening a result:** it goes to the object's own page. Any change still
  goes through that page's governed path.

### 2. API

`GET /search?q=&type=&limit=` returns hits grouped by type, with counts. It
is permission-filtered before ranking, so counts never reveal objects that the
user cannot open.

### 3. Back end (decided: option A)

Option A (chosen): **OpenSearch** (already in `repoio-shaded-deps`).
- **Metadata:** domains, repositories, sources, tables, columns, tests,
  workflows, reports, ontology concepts and definitions, and people. The data comes from the control
  plane.
- **Golden records:** a *search projection* of display fields only: name
  tokens, IDs, phones, city and segment. It is fed from `changes.<entity>` and
  can be rebuilt from Iceberg at any time.
- **Limits of the projection:**
  - it is used only to find a master ID, never to serve a record;
  - the record page always reads from the repository;
  - it is not the point-lookup path that the Iceberg Index is for (ARCHITECTURE.md §5).
- **Cost:**
  - one more index to operate;
  - seconds of lag after a merge, shown as "may take a few seconds to appear".

Option B: **no golden-record text index.**
- Golden records are found only by exact keys (master ID, source key,
  national ID, phone) through the Iceberg Index.
- Names go through a Trino query: slower, and not usable as you type.
- Metadata still goes in OpenSearch.

CLAUDE.md rule 12 forbids a secondary index for golden records without
raising it first. It was raised, and option A was chosen. Option B stays the
fallback if OpenSearch cannot be operated.

### 4. Guardrails for the golden-record search projection

1. **Discovery only.** A query returns master IDs and display fields. The
   record page, the REST and GraphQL APIs and MCP tools always read the
   record from the repository (Iceberg), and nothing serves or decides on a
   value from the index.
2. **Minimal fields.** These are indexed:
   - the business name (Arabic and English tokens);
   - the master ID and source keys;
   - phones (normalised);
   - the city or state, segment and domain.

   These are not indexed:
   - the national ID in clear (only a salted hash for exact match);
   - full addresses, emails or free text.
3. **Same feed.** The projection is written by a consumer of
   `changes.<entity>`, so there is no new pipeline. A full rebuild from the
   golden Iceberg table is a scheduled job and the recovery path, and it is
   reconciled by row count and checksum.
4. **Permissions in the query.** Role→domain grants are applied as a filter
   in the search query, before ranking and counting.
5. **Visible lag.** The target is that a change is searchable within 10 s.
   The UI says that a just-merged record may take a moment to appear, and the
   record page is always current.
6. **Arabic analysis.** The analyser normalises the same way as the
   prototype: hamza forms, taa marbuta, alef maqsura, diacritics, tatweel and
   Arabic-Indic digits. It matches on edge n-grams for as-you-type search.
   Phones are indexed as digits in the 01XXXXXXXXX form.
7. **Operations.** It is one cluster, pinned and in compose for dev and in
   Helm for M6. It is backed up through the rebuild job, not through
   snapshots of personal data.

## Consequences

- The prototype builds the index in the browser from sample data
  (`util/search.js`, a stand-in for `GET /search`).
- **M2:** OpenSearch pinned and in compose. Metadata is indexed from the control
  plane, and the analyser config is versioned.
- **M3:** the golden-record projection consumer on `changes.<entity>`, the
  rebuild job, and the lag and reconciliation checks.
- **M4:** the global search component in the shell (from the prototype) on
  `GET /search`.
- **Amends:**
  - CLAUDE.md rule 12 and the technology table;
  - ARCHITECTURE.md §5 (the projection is not the read path).

## Note · as built (2026-12-22, openspec/changes/global-search) — to confirm

OpenSearch holds the golden records only. The other types are read from Postgres at the moment of the search, not indexed
as §3 says: they are hundreds of rows, so there is no second copy to keep and no delay. The API is the one of §2, so
moving them into the index later changes nothing for its callers. The salted hash of the national ID (§4) is not built.
