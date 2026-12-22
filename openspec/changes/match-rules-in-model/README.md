# Change: match-rules-in-model

Author: Mohamed · Status: **approved 2026-12-10** · Target: M3 (matching), M4 (Models & rules screen)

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

### 1. Match roles per attribute, in the model and per segment

Each attribute of a repository's model gets one match role, chosen by its owner in Models & rules:

| Role | Meaning | Engine |
|---|---|---|
| Identifier | the same value means the same entity (phone, national ID, tax number, e-mail) | blocks on its value; exact comparison, strong weight |
| Similar text | compared by similarity (name, title) | blocks on its words that are not stopwords; Jaro-Winkler on the whole value |
| Must agree | records with different values are never the same (state, account type) | added to every blocking rule; pairs that differ are not scored |
| Evidence | raises or lowers the score (stage, subject, promotion type) | comparison only, never blocks |
| Not used | — | — |

- **Per segment** (decided 2026-12-10): a segment (Teachers, Retailers …) can set its own roles, as the C4C check does
  (teachers on stage and subject, retailers on their own fields); a segment without its own roles uses the model's.
  Thresholds per segment stay as they are. **Names and other similar text are compared only within a segment;
  identifiers (phone set, national ID, tax number, e-mail) are compared across the whole domain**, as the C4C check
  does: a teacher's mobile is checked against every customer, since it may belong to another one (fix to the engine
  of 54a0166, which still keeps every rule within the segment).
- **Required is separate** (decided 2026-12-10): whether an attribute is required stays the owner's choice in the
  model, as today; a match role does not make it required. A Must agree attribute left empty agrees with every value
  (the record is compared across them), so missing data never hides a duplicate.
- Attributes of type phone form **one phone set**: every phone attribute is compared with every other (mobile 1 vs
  WhatsApp), from the attribute's type, not its name.
- A model (or segment) must have at least one Identifier or Similar text attribute; publishing without one is refused.
- `config/<domain>.yaml` keeps standardisation and the defaults a new model starts from, not the rules.

### 1b. How values compare

The owner picks how an Evidence or Must agree attribute compares, from what its type allows:

| Comparison | Agrees when | Example |
|---|---|---|
| Exact | the values are equal | state |
| Overlap | the values, split on the **separator the owner sets for the attribute**, share at least one part | stage on "-": "ابتدائي" vs "ابتدائي - اعدادي"; promotion type on "/": "مدارس" vs "مدارس / دروس" |
| Similar | Jaro-Winkler at the owner's thresholds | street |

One comparison, overlap, covers both stage and promotion type; only the separator differs (decided 2026-12-10). There is
no group list in reference data for matching.

Similar-text attributes (the name) compare on their normalised value at five levels: equal, one contains the other as
whole words (the C4C check's partial ratio), Jaro-Winkler ≥ 0.92, ≥ 0.8, else.

### 2. Stopwords, suggested from the data, decided by the user

- Matching works in two steps: **which records are compared** (blocking), then **how alike they are** (the score).
  Stopwords act on the first step only: a common word does not choose who is compared; the score still compares the
  whole value, stopwords included.
- For each Similar text attribute the service profiles the repository's staged records and **suggests** as stopwords
  the words held by at least a share of records (default 0.5 %; on 880,710 customers about 4,400), with their counts
  (محمد 66,107, احمد 39,831 …). The owner accepts, removes or adds words; the list is part of the model version
  (draft → published, immutable).
- **A name whose words are all stopwords** (محمد محمود) blocks on its first word **together with the Must agree
  attributes** of its segment (محمد + Cairo + Teachers), as the C4C check does (same first word, same state and
  territories), so two common names in the same state and segment still meet. The cost preview (part 3) shows how
  large these blocks are; the guards of match-block-limits still apply.

### Worked example (from the review)

"محمد محمود" (ابتدائي; مدارس; Cairo) and "محمد محمود محمد" (ابتدائي - اعدادي; مدارس / دروس; Cairo), Teachers segment,
no shared phone: both names are all stopwords, so they block on محمد + Cairo + Teachers and meet; one name contains
the other, state equal, stage overlaps on "-", promotion type overlaps on "/" → 0.90, a **review** pair for the
steward, not an automatic merge (tested: `test_rules.py`). With a shared phone the score rises to the owner's
auto-merge threshold.

### 3. A cost preview before publishing

Models & rules shows, from the staged data, per blocking rule the model would produce: the pairs it would compare and
its largest block, and warns when a rule exceeds the pair budget (`REPOIO_MATCH_MAX_PAIRS` per batch). The preview
suggests; it never changes the model (ADR-0013: optimisation suggests, people decide).

### 4. The guards stay (openspec/changes/match-block-limits)

Shared values over `REPOIO_MATCH_MAX_BLOCK` do not block and batches over the budget are split, so a wide rule makes
the stream slower, never down.

### 5. Gates before a pair is scored (Mohamed, 2026-12-21)

From the trial's re-match preview: two teachers with different names, or the same name and a different subject, were
proposed as one customer. The owner can now say what must hold before two records are compared at all:

- **Minimum similarity of a similar-text attribute** (a field next to the role, in %, 50–100, empty = none): two
  records whose normalised values (the name) are less alike than that are never compared — not within a segment, not
  across segments on a shared phone or ID. Jaro-Winkler on the normalised value; equal values always pass; a record
  with no value passes. 96 % means "محمد محمود" and "محمد محمود محمد" (one containing the other, about 94 %) are not
  compared. Applied in every blocking rule after its equality join (the join stays an equality join, ADR-0011), so it
  costs no extra comparisons.
- **An exact stage** is the existing Must agree role with the Exact comparison (§1, §1b); a subject the same way, as
  the owner chooses per segment.
- **Records with a data-quality finding are held** (a switch on the model's match rules, `holdFindings`): every data
  quality rule of the model holds instead of flags, so a record with any finding goes to Quarantine, is not compared
  and does not become a golden record until a steward fixes it there. Which values are findings ("غير محدد" as a
  subject) is the data-quality rules' business: the owner's rule editor is feature 26 (M4, not built yet); until then
  the rules are the domain's and the model's required attributes. The switch acts on records as they come in; records
  already mastered stay as they are until a re-stage or re-match.
- **What a held record failed, named (2026-12-21):** the stream writes the rules it applies (`dq_rule` in the control
  plane: rule, the columns it reads — being contactable is the phones and the e-mail —, what it expects, hold or flag)
  whenever it takes a published model; the quarantine API answers them with each held record's values of those columns,
  masked for the caller. Before, the page knew a rule's name only ("qa.sev.undefined", "(empty)").
- Contract: `MatchRole.minSimilarity` (number, 50–100), `MatchRules.holdFindings` (boolean). Checked by the service
  and the stream alike (similar-text roles only; within 50–100).

### 6. A pair shows both customers in full (Mohamed, 2026-12-22)

"When it says similar, show the customer's whole data and mark only what is similar." Match detection, a pair opened:

- Both records are read in full from the golden record API (`GET /goldenRecords/{domain}/{masterId}`, masked for the
  reader): one row per attribute of the repository's model, in its order and labels.
- What is the same, similar (words only, with a percentage) or shared (one value in common) is marked in green; the rest
  stays plain. **All / Matching / Not matching** filters the rows. Two numbers are the same or they differ, never similar;
  a masked value is never compared.
- The percentage is the least alike word's, so "منه محمود" and "منه محمد" read 95 %. It explains the pair to a person; the
  pair and its probability stay Splink's.
- The role each attribute has in the match rules stands beside it. The queue keeps a pair's total weight, not each
  comparison's, and the page says so instead of drawing an empty chart.
- The golden record after the merge is previewed from both records' source rows, in the survivorship job's order (source
  priority, then the newest).
- The queue is read on every visit; it was read once per sign-in, so pairs a re-match added showed only after a refresh.

### 6c. The least similarity is read word by word (Mohamed, 2026-12-22)

§5's gate compared the whole name, so a long shared
part hides a different word: "منه محمود / منه محمد" scores 97.8 % and "غاده ممدوح / غاده محمود" 97.0 %, both over a 96 %
gate. Read word by word, the least alike word (95.3 % and 76.0 %) decides and neither pair is compared. Two names
of different length are judged as a whole, and names that differ only in their spaces pass ("عبد الرحمن" / "عبدالرحمن").
Eight words are read one by one. It needs a new preview and apply on the customers.

## Out of scope

- Estimating Splink's m/u weights from the data and from steward decisions (later change, with the M3
  precision/recall evaluation on labelled pairs).
- Choosing blocking rules automatically (OR-Tools blocking selection, ADR-0013): the preview of part 3 is its first
  step.

## Contract and data

- `repoio-spec`: the model schema gains `match.roles{<attribute>: {role, compare}}` (`role`: `identifier | similar |
  agree | evidence | none`; `compare`: `exact | overlap | similar`, and `separator` for overlap), `segments[].match.roles` (the same, per
  segment) and `match.stopwords{<attribute>: [..]}`; a model without them defaults from the domain configuration.
- Control plane: the model JSON carries them (no new table). Service: `GET /api/v1/models/{id}/match-profile`
  (stopword suggestions and cost preview, computed with Trino on the staged table, permission-filtered).
- Stream: `effective()` builds blocking rules and comparisons from the roles; a model version change re-keys staged
  and golden match keys through the existing reprocess.
- Stream, as built: a batch's block keys (identifiers, the phone set, name words) are computed in Python
  (`rules.batch_keys`); the golden records' keys in Spark (`rules_spark.golden_keys`, tested to give the same keys), so
  only the golden records sharing a key with the batch are read, and a key held by more than `REPOIO_MATCH_MAX_BLOCK`
  records does not block. Golden name words come from the golden record's normalised name (`name_norm`): only the
  model's name attribute reads golden records by its words; another similar-text attribute still compares and blocks
  within the batch. A model without roles keeps the domain configuration.

## Acceptance

- Tests: roles → blocking rules and comparisons, per segment; must-agree pairs that differ are never scored and an
  empty value agrees; the phone set compares across attributes; stopwords leave a name's common words out of its keys
  and an all-stopword name blocks with the must-agree attributes; Overlap on the owner's separator; the worked
  example gives a review pair; publishing without an identifier or similar attribute is refused; the golden keys in
  Spark equal the batch keys in Python.
- e2e (step 21): publishing a rules model, a new account with the same mobile and e-mail and a contained name joins
  the existing golden record, and the same name in another state (must agree) does not.
- Trial: on the 1M customers the preview suggests محمد and احمد as stopwords, the published model masters every
  staged record without a stream restart, and the C4C check's known duplicates are found (by phone, national ID, or
  similar name within the same account type and state).

## Decisions (Mohamed, 2026-12-10)

1. Required or not is the owner's choice, independent of matching; an empty Must agree value agrees with all.
2. Roles per segment.
3. Common names block with the segment's Must agree attributes. One overlap comparison with a separator the owner
   sets per attribute ("/" for promotion type, "-" for stage); no reference-data groups.
4. Stopwords are suggested at 0.5 % of records by default; the owner edits the list before publishing.
