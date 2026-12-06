# ADR-0029 — Four domains: customer, vendor, product, employee

- Status: **accepted** (2026-12-06, Mohamed, from the v0.5.10 trial). Change: `openspec/changes/p1-trial`.
- Amends: ARCHITECTURE.md §2.6 and §3 (the Entity list is the domain enum), CLAUDE.md §2 and rule 14.

## Context

Phase 1 listed six domains: customer, vendor, product, author, employee and store. Author and store have no
schema, no source and no owner in the trial. They also add a golden-record page and an empty domain to every list.

## Decision

1. The domain enum is **customer, vendor, product, employee**. Author and store are removed from:
   - the enum in `repoio-spec`;
   - the service, the ingest API, the stream job and the console;
   - the golden-record navigation.
2. A Flyway migration narrows the domain checks to the four. Rows for author or store are removed: they are the
   seeded repositories, which hold no data.
3. Bringing a domain back is a spec change. It adds the domain to the Entity list and to the enum in the same change.

## Consequences

- Authors stay reachable as product contributors (an attribute of a product), not as master records of their own.
- Store / outlet data stays in the source systems until a later phase decides on it.
