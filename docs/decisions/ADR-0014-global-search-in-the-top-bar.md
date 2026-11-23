# ADR-0014 — Global search in the top bar

- Status: **proposed** (2026-11-23). The user experience is approved by
  Mohamed: the search bar only, with no separate search page. The search
  back end (§3) still needs the owner's decision.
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
  - type chips with counts, to narrow to one type;
  - the best four results of each type, with a "Show all" link per type;
  - for each result, the matched words highlighted, its ID and its path
    (domain › repository, or source › schema).
- **Empty field:** the panel shows this browser's recent searches (local only)
  and "browse by type".
- **Types searched:**
  - golden records and change requests;
  - domains and repositories;
  - source systems and tables;
  - data quality tests;
  - workflows and reports;
  - glossary concepts;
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

### 3. Back end (decision needed)

Option A (recommended): **OpenSearch** (already in `repoio-shaded-deps`).
- **Metadata:** domains, repositories, sources, tables, columns, tests,
  workflows, reports, glossary and people. The data comes from the control
  plane.
- **Golden records:** a *search projection* of display fields only: name
  tokens, IDs, phones, city and segment. It is fed from `changes.<entity>` and
  can be rebuilt from Iceberg at any time.
- **Limits of the projection:**
  - it is used only to find a master ID, never to serve a record;
  - the record page always reads from the repository;
  - it is not the point-lookup path that the Iceberg Index is for (README §5).
- **Cost:**
  - one more index to operate;
  - seconds of lag after a merge, shown as "may take a few seconds to appear".

Option B: **no golden-record text index.**
- Golden records are found only by exact keys (master ID, source key,
  national ID, phone) through the Iceberg Index.
- Names go through a Trino query: slower, and not usable as you type.
- Metadata still goes in OpenSearch.

CLAUDE.md rule 12 forbids a secondary index for golden records without
raising it first. That is why option A needs an explicit decision.

## Consequences

- The prototype builds the index in the browser from sample data
  (`util/search.js`, a stand-in for `GET /search`).
- M4: the global search component is in the shell. M2/M3: the index feed,
  under the option chosen.
