# Change · How far a golden record can be trusted: its stars

Status: **approved** — Mohamed in chat, 2026-12-23 17:20: five checks, equal weight, one star each. Target: M4, row 49 (J2 step 7).

## Rules

A record earns one star per check it meets, 20 points each:

| Check | Met when |
|---|---|
| Quality | its quality score is 85% or more |
| Sources agree | of the attributes that two or more source systems fill, 80% or more hold the same value |
| Number of sources | two or more source systems hold it (a steward's correction is not a source) |
| Fresh | it changed in the last 90 days |
| Nothing open | no submitted change request and no possible duplicate waiting on it (a draft does not count) |

1. Active records only: a record that was merged, deactivated or left by its sources has no stars.
2. A record of one source system meets neither "sources agree" nor "number of sources": nothing confirms it.
3. Values are compared as standardised, without case and repeated spaces. A system may hold several source records of one
   golden record: two systems agree on an attribute when they share a value.
4. The stars explain themselves: the checks met and not met, on the button next to them.
5. Nothing is decided from the stars, and nobody sets them.

## Shape

- The stream writes one new measure with survivorship: `golden.<d>.source_agreement` (0 to 1, empty for one system). It is
  not an attribute: a change of it alone, or of the quality score alone, updates the record without a new version, history
  line or event. Until now such a quality change was not written at all. Records from before the column get it once.
- The service makes the rating when it is read: age, open requests and waiting pairs change without the record being
  rebuilt, so stored stars would be wrong the next day. `GET /api/v1/goldenRecords/{domain}/ratings?id=` for up to 200
  records. This replaces "computed by the pipeline" in `recordRating.json`; the 0.93 match probability of the prototype
  is replaced by the share of equal values, which a person can check in the record's sources.
- The console asks for the stars after the page of records is in, so the list opens as fast as before (rule 17). The
  repository page rates the newest records it lists and says how many.

## Acceptance

- Stream tests: agreement of one, two and three systems, a steward's value, spaces and case; the refresh without history.
- Service test: each check at its limit; stars and score.
- End to end: the vendor held by SAP and Excel is rated with both sources; a waiting pair takes its star; the ratings of
  50 records are timed on 500,000 (CI guard 1,500 ms).
