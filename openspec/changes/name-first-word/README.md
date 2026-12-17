# Names are similar only with the same first word

Status: implemented (2026-12-17). Approved by the product owner on 2026-12-17 ("تمام نفذ").

## Why

A re-match preview merged "حسن" into "مها حسن": the name comparison's "one contains the other" level gave a high
weight whenever every word of one name was in the other, whatever the first name. The C4C new-customer script the
owner uses matches the first name exactly first (its `(first_name, state)` index), then compares the rest of the name.

## What

- `repoio-stream` `rules._text`: the levels of a similar-text attribute are now: equal; **with the same first word**:
  one contains the other as whole words, Jaro-Winkler ≥ 0.92, Jaro-Winkler ≥ 0.8; else. Different first words get no
  similarity weight. The same comparison serves consolidation, the re-match preview, training and the request check.
- Test `test_a_different_first_word_gets_no_name_similarity` (fails on the old levels, passes on the new).

## Consequences

- Weights learned before this change described the old levels: **train the draft again**, then run a new re-match
  preview; a preview made before this change is not applied.
- An abbreviated first name ("م. حسن") no longer meets "محمد حسن" by name; phones and identifiers still find them.
