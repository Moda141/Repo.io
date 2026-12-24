# ADR-0028 — Attributes and their sensitivity are defined per repository

- Status: **accepted** (2026-11-30, Mohamed, from the v0.5.2 trial). Change: `openspec/changes/repository-attributes`.
- Amends: CLAUDE.md rule 5 (the contract is spec-first), for repository attributes only; ADR-0022 §2 (the
  classification of each field lives in `repoio-spec`).

## Context

The model-driven mastering change lets a user pick attributes from the domain's contract catalogue. In the trial
the user wanted to build the attribute list himself, starting empty, and to decide which attributes are sensitive.
Today the contract decides sensitivity, and the console keeps a copy of it.

## Decision

1. **A repository's attributes are user-defined.** They are stored as part of its versioned model in the control
   plane. They are created by the people allowed to create repositories in the domain, and checked on the server.
   The domain's contract fields are no longer offered as suggestions
   (Mohamed, 2026-12-24: "this list should not be there"): the owner names every attribute.
2. **Each attribute carries its sensitivity** (`none`, `confidential` or `restricted`) and a masking rule. Both
   are set by the same people, versioned with the model and audited, and lowering a level is recorded explicitly.
3. **The per-repository contract is generated from the published model** (`GET /repositories/{id}/schema`, JSON
   Schema with `x-classification`). `repoio-spec` stays the contract for the envelope (GoldenRecord, ChangeRequest,
   provenance), for the domain enum, and for the suggested attributes.
4. **Masking stays on the server** (ADR-0022 unchanged on this point): `repoio-service` masks from the published
   model, and in production Trino masks through OPA. The console never holds a classification list of its own.
5. **Golden tables evolve by adding columns** on publish. Columns are never removed.

## Consequences

- Templates (ADR-0015) and write-back field choice must read the repository schema for user-defined attributes.
  Until they do, they offer contract fields only.
- Data owners lose the guarantee that, for example, national ID is always restricted. It becomes a repository
  owner's decision. The publish confirmation and the audit log make a lowered level visible. If the data owner
  wants a floor (some suggestions may never be set below their contract level), add it as a follow-up rule.
