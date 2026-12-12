# External dependencies — what we need from others

Working rule (Mohamed, 2026-12-12): **the code and production are finished without waiting on anyone outside the
team.** Whatever needs a person or system outside the team (a consultant, IT, Microsoft, a vendor) is built against
the documented interface with configuration placeholders, verified as far as it can be without them, reported
honestly as "not verified against <system>", and listed here. The list is handed over when the code is done.

| # | Needed from | What | Blocks verifying | Found |
|---|---|---|---|---|
| 1 | C4C consultant / admin | An integration (technical) user with create and change rights on accounts, contacts, sales data and relationships | C4C write-back (M9) | 2026-12-12 |
| 2 | C4C consultant / admin | A C4C test tenant for write-back tests (never the production tenant) | C4C write-back (M9) | 2026-12-12 |
| 3 | C4C consultant | The extension (KUT) fields — teacher classification, promotion type, stage, subject, territories, wholesaler and distributor IDs — writable through OData, not only readable | C4C write-back (M9) | 2026-12-12 |
| 4 | C4C consultant | Mandatory fields per account type (Z01, Z04, Z09, Z13, Z14 …), SDK validations, and whether C4C's duplicate check blocks or only warns on create | C4C write-back (M9) | 2026-12-12 |
| 5 | C4C consultant | The OData entity names and creation order for the account's parts: sales data, relationships (teacher–school, retailer–wholesaler), contacts, closing the originating task | C4C write-back (M9) | 2026-12-12 |
| 6 | C4C consultant | Whether lifecycle status (block / obsolete) can be changed through OData | Status requests (M9) | 2026-12-12 |
| 7 | C4C consultant | Request limits (throttling) on the tenant | Retry and batch settings (M9) | 2026-12-12 |
| 8 | C4C and ERP teams | Which services support ETag / If-Match and `$batch` change sets for the objects in scope (ADR-0021, still to confirm) | Conflict guard (M9) | 2026-11-26 |
| 9 | ERP (S/4HANA) team | A write user and a test system for business partner create and change; the customer number returned on create | ERP write-back (M9) | 2026-12-12 |
| 10 | IT / mail team | The corporate SMTP relay (host, port, sender address) for e-mail notifications — console only until then | E-mail (after the cycle) | 2026-12-12 |
| 11 | IT / Microsoft admin | An Entra ID app registration (tenant, client, redirect URIs, group claims) | Entra sign-in (M5) | 2026-12-12 |
| 12 | IT | The production targets: an Azure subscription and AKS, and / or on-prem servers, for the three setups (M6) | Production install (M6) | 2026-12-12 |
| 13 | IT | Storage off the VM for the daily backup (object storage bucket or a backup server) | Backup and restore test (resilience step) | 2026-12-12 |
| 14 | IT | A DNS name and a certificate for the console (today Caddy issues one for the bare IP) | HTTPS without warnings | 2026-12-12 |

Add a row the day a need is found; mark it done with the date it was received.
