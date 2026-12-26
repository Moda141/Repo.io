# openspec

One folder per change: `changes/<name>/README.md`. It is written and approved before the code
([CONTRIBUTING.md](../CONTRIBUTING.md)). It holds:

1. A status line: **proposed**, **approved** (date, by whom), or **implemented** (date, how it was verified).
2. **Why**: the problem and who has it.
3. **What changes**: for the user, the API, the data. What is left out.
4. **Decisions needed**, if any.
5. **Acceptance**: what is checked, the refused cases too.

A change of architecture or technology also needs an ADR in `docs/decisions/`. The spec stays after the work, as the
record of what was agreed.
