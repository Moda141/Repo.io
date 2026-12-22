# Change · Global search in the top bar (M4)

Status: **approved** — the decision is ADR-0014 (accepted 2026-11-23); Mohamed asked for the code of every remaining slice
on 2026-12-22 ("write its code and finish it, and write down what was not tried"). This file says how it is built.

## What a person gets

The search field of the top bar finds golden records by name (Arabic or English, whatever the spelling of hamza, taa
marbuta or digits), master ID, source key or phone in any format, and change requests, repositories, source tables,
data quality tests, reference lists, request templates, people and pages. Results are grouped, the best first, with a
preview; typed filters (`type:`, `domain:`, `owner:`, `source:`) work in both languages.

## How

- **`GET /api/v1/search?q=&type=&domain=&source=&owner=&limit=`** answers hits by type with counts. What the caller may
  not open is left out before counting: a requester finds their own requests, published templates, and golden records
  as the golden list shows them; stewards and admins find the rest.
- **Golden records** come from OpenSearch, a projection used only to find a master ID (CLAUDE.md rule 12). A document
  holds the name, master ID, source keys, phones as digits, place, status, quality and time of change. An attribute
  the owner marked *restricted* is never written there. Phones are searched for stewards and admins only when they are
  sensitive, and shown masked. National IDs are not indexed: the salted hash of ADR-0014 §4 waits for a shared salt in
  the secret store.
- **`repoio-search`**, a small worker on the ingest image, follows `changes.<domain>`, reads those golden records from
  Iceberg through Trino and writes them. It builds a domain's index again, beside the one in use, when the published
  model changes, when the counts of the two differ, and once a day; the alias moves only when the new one is complete.
- **Everything else is read from Postgres** at the moment of the search. ADR-0014 wrote "metadata goes in OpenSearch";
  there are hundreds of rows, not hundreds of thousands, so reading them where they live needs no second copy, has no
  delay and cannot show an object that is gone. (Difference to confirm; the API does not change either way.)
- Without OpenSearch the search still answers everything else and says that golden records cannot be searched now.
- **Operations:** one node, no published port, security plugin off inside the platform's network as Kafka and Trino are
  there today (the mesh and its identities come with M6). No backup: it is rebuilt from Iceberg.

## Acceptance

- [ ] A golden record is found by part of its Arabic name with another spelling, by its phone with +20 and with spaces,
      by master ID and by source key; one changed by a request is found by its new name within a minute.
- [ ] A requester does not find another person's request, a test or a table, and cannot find a record by a sensitive phone.
- [ ] Timed in `scripts/e2e-trial.sh` on 500,000 golden records: the median under 300 ms (CI guard 1,000 ms).
- [ ] With the index stopped, the search answers the other types and says what is missing.
