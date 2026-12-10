# Change: match-rules-in-model

Author: Mohamed · Status: **proposed 2026-12-10**, for review · Target: M3 (matching), M4 (Models & rules screen)

## Why

On the 1M-customer trial the name blocking key, fixed per domain in `repoio-stream/config/<domain>.yaml` (first four
letters of the name + `block_field`), put 66,107 customers named محمد in one block and stopped the stream
(openspec/changes/match-block-limits holds the memory guards). A key written per domain cannot fit four domains and
every repository's own attributes (ADR-0028): a customer, a vendor, a book title and an employee need different keys,
and the people who know the data are the repository's owners. Their current practice (the C4C new-customer check)
compares within the same account type, state and territories, on every phone field against every other, on the
national ID, and on similar names; it never treats a common first name as evidence.

Product rule (Mohamed, 2026-12-10): **the user decides how records match; the ETL stays smooth whatever they decide.**
The approach follows SAP MDG's match profile (fields, weight, fuzziness, mandatory, thresholds, stopwords) for the
decision, and Databricks ARC's pair budget (blocking chosen within a maximum number of pairs) for the engine.

## What changes

### 1. Match roles per attribute, in the model

Each attribute of a repository's model gets one match role, chosen by its owner in Models & rules:

| Role | Meaning | Engine |
|---|---|---|
| Identifier | the same value means the same entity (phone, national ID, tax number, e-mail) | blocks on its value; exact comparison, strong weight |
| Similar text | compared by similarity (name, title) | blocks on its words that are not stopwords; Jaro-Winkler comparison |
| Must agree | records with different values are never the same (account type, state) | added to every blocking rule; pairs that differ are not scored |
| Evidence | raises or lowers the score (stage, subject, territory) | comparison only, never blocks |
| Not used | — | — |

- Attributes of type phone form **one phone set**: every phone attribute is compared with every other (mobile 1 vs
  WhatsApp), from the attribute's type, not its name.
- Weights and thresholds stay where they are today (comparisons on, auto-merge and review thresholds, segments).
- A model must have at least one Identifier or Similar text attribute; publishing without one is refused.
- `config/<domain>.yaml` keeps standardisation and the defaults a new model starts from, not the rules.

### 2. Stopwords, suggested from the data, decided by the user

- For each Similar text attribute the service profiles the repository's staged records: the words held by more than
  a share of records (default 0.5 %) are **suggested** as stopwords (محمد, احمد, مكتبة, شركة …) with their counts.
- The owner accepts, removes or adds words; the list is part of the model version (draft → published, immutable).
- A name whose words are all stopwords blocks on its whole normalised value.

### 3. A cost preview before publishing

Models & rules shows, from the staged data, per blocking rule the model would produce: the pairs it would compare and
its largest block, and warns when a rule exceeds the pair budget (`REPOIO_MATCH_MAX_PAIRS` per batch). The preview
suggests; it never changes the model (ADR-0013: optimisation suggests, people decide).

### 4. The guards stay (openspec/changes/match-block-limits)

Shared values over `REPOIO_MATCH_MAX_BLOCK` do not block and batches over the budget are split, so a wide rule makes
the stream slower, never down.

## Out of scope

- Estimating Splink's m/u weights from the data and from steward decisions (later change, with the M3
  precision/recall evaluation on labelled pairs).
- Choosing blocking rules automatically (OR-Tools blocking selection, ADR-0013): the preview of part 3 is its first
  step.

## Contract and data

- `repoio-spec`: the model schema gains `attributes[].matchRole` (`identifier | similar | agree | evidence | none`)
  and `stopwords{<attribute>: [..]}`; existing models default from the domain configuration.
- Control plane: the model JSON carries them (no new table). Service: `GET /api/v1/models/{id}/match-profile`
  (stopword suggestions and cost preview, computed with Trino on the staged table, permission-filtered).
- Stream: `effective()` builds blocking rules and comparisons from the roles; a model version change re-keys staged
  and golden match keys through the existing reprocess.

## Acceptance

- Tests: roles → blocking rules and comparisons; must-agree pairs are never scored; the phone set compares across
  attributes; stopwords leave a name's common words out of its keys; publishing without an identifier or similar
  attribute is refused.
- Trial: on the 1M customers the preview suggests محمد and احمد as stopwords, the published model masters every
  staged record without a stream restart, and the C4C check's known duplicates are found (by phone, national ID, or
  similar name within the same account type and state).

## Open questions for review

1. Must agree on an empty value: does a record without a state pair with records of every state (proposed: yes),
   or with none?
2. Stopword share: 0.5 % of records by default, or a count?
3. Should a segment (e.g. Teachers vs Retailers) be able to have its own roles, or roles per model only (proposed:
   per model; segments keep their own thresholds)?
