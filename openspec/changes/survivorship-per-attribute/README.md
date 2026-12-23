# Change · Which source wins, per attribute

Status: **approved** by Mohamed in chat, 2026-12-23. Target: M3 (survivorship), M4 (Models & rules).

## Why

A repository fed by two systems trusts each for something else: the name and the tax number from SAP ERP, the mobile from
C4C. The model had one order of sources for the whole record. And that order was written once, when the model was created:
a source whose flow came later was never in it, so its values lost to every listed source and nobody could move it.

## Rules

1. **The general order** (`sourcePriority`) holds every source with a flow into the repository. A source not placed yet
   comes last, in the order the flows were created; the service and the stream complete it the same way.
2. **An attribute may have its own rule:** `priority` with the sources that come first (the others follow in the general
   order), or `recent`: the newest value, whatever its source. Without one it follows the general order.
3. **A group of attributes survives as one block:** governorate, city and address come from one source. The block is the
   first source, by the group's rule, that has a value in any of them; what it leaves empty stays empty, never filled
   from another source. An attribute is in one group at most, and a group has two attributes or more.
4. An empty value never wins outside a group: the next source gives it. A value a steward set always wins, in every rule.
5. The rules belong to the model version. Publishing merges what is in raw again, so golden values follow the new rules;
   every changed value is in the change log with its source and the version. Matching is not affected.
6. Removing an attribute from the model removes its rule and takes it out of its group; a group left with one is dropped.

## Shape

`data_model.survivorship` (V31), `DataModel.survivorship` in the API:

```json
{"attributes": {"mobile": {"rule": "priority", "sources": ["c4c"]}, "email": {"rule": "recent"}},
 "groups": [{"name": "Address", "attributes": ["governorate", "city"], "rule": "priority", "sources": ["sap"]}]}
```

## Screen

Models & rules → Survivorship: the general order; below it the attributes, each with *General order*, *Most recent* or
*‹source› first* and the resulting order in words; the groups, added and edited in a dialog. The golden record page and the
merge preview of a pair name the rule of each value.

## Acceptance

- Name from one source and mobile from another on one golden record, each with its source in the change log.
- A group never mixes two sources; an empty field of the winning block stays empty.
- A flow created after the model puts its source in the order, without a new model.
- Publishing refuses an unknown attribute or rule, an attribute in two groups and a group of one.
- Two sources end to end in `scripts/e2e-trial.sh`.

## Found while building it

A source that joined a golden record without changing any of its values was linked (`golden.<d>_xref`) but not written on the
record: `source_keys`, the source filter and the source icons went on without it, and so did the quality score. Joining or
leaving is now a change of the record, with its line in the change log (`source_keys`).
