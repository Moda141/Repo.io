# End-to-end test fixtures

Invented records used only by `scripts/e2e-trial.sh` in CI and on a local trial stack. They are **test
fixtures**, never loaded by the platform itself, and every source ID starts with `E2E-` so the test can
find (and an operator can delete) them.

| File | Domain | Known duplicates |
|------|--------|------------------|
| `c4c-accounts-trial.csv` | customer (C4C export) | E2E-1001 = E2E-1002 |
| `excel-vendors-trial.csv` | vendor (Excel) | E2E-V-1 = E2E-V-2 (same tax number, name spelled differently); E2E-V-1 has two bank rows |
| `excel-products-trial.csv` | product (Excel) | E2E-P-1 = E2E-P-2 (same ISBN written with and without dashes) |
