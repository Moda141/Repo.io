# Change · Only the rules people set

Status: **approved** by Mohamed in chat, 2026-12-24 11:47 ("the rules that were there and throw records into quarantine: we
want them removed; the user is the one who makes the rules"). Target: M3 (gate), M4 (Models & rules, Quarantine).

## What was there

Each domain shipped with its own checks: name present (held the record), and others that lowered the quality score or,
with *Hold records with a data-quality finding* on, held it too: contactable, account type present, mobile, e-mail, tax
number, national ID, ISBN and EAN formats. An e-mail attribute got a format check by itself, and a name attribute was
always required.

## Rules

1. The platform ships no data quality rule. A record is held or flagged only by:
   - a **test** a steward made (Data quality → Test cases), approved as before when it can hold records;
   - an attribute the model's owner marked **Required** (Models & rules → Attributes). The name is like any other
     attribute: required only when marked, off by default.
2. *Hold records with a data-quality finding* now concerns the stewards' tests only.
3. With no rule there is **no quality score**: it shows as "—", since nothing was measured. A record without a score does not
   earn the star for quality.
4. When this version starts, the stream checks every source record again with the rules that are left: what only a removed
   rule held goes on to matching by itself, and the scores follow.
5. A record without a name shows its master ID. Splink compares it on its other attributes.

Request forms still ask for a name when a person creates a record by hand.

## Acceptance

- Stream tests: without rules nothing is held or scored; a required name holds; the console's list of rules matches.
- End to end: a customer without a name is mastered; every held record of the trial failed a test or a required attribute.

Corrected 2026-12-24: Data sync still blocked a deploy when the name was not mapped; it now follows *Required* alone.
