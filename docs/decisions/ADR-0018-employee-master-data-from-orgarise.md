# ADR-0018 — Employee master data from Orgarise, with SAP SuccessFactors kept as an option

- Status: **accepted** (2026-11-24, Mohamed); the integration details are
  **open** until Orgarise's API or export is confirmed
- Amends:
  - ARCHITECTURE.md §3 (Employee row);
  - `docs/architecture/README.md` (entity table);
  - ADR-0017 §1a (example of a list held by several systems).
- Does not change:
  - ADR-0009 (the console's user directory, synced from Entra ID or
    SuccessFactors);
  - tokens live in the secret store; write-back only through a workflow
    with a Write-back Task.

## Decision

1. The **Employee** domain has two supported source systems:
   - **Orgarise**, the first customer's HR and payroll platform — the default;
   - **SAP SuccessFactors** Employee Central, kept for a company of the
     group that runs it.
   Both are mapped in the model (one source column per system), so a
   steward picks either one as an employee template's source system, and
   the employee reference lists carry codes for both.
2. Orgarise is reached through the Connections hub as a **custom REST API
   connection** (ADR-0016) with the system key `org`. Its resources are the
   source tables of the employee templates (ADR-0015 §1b) and of the
   reference lists it feeds (department, job title, location, contract
   type, status reasons — ADR-0017).
3. Until Orgarise's API (or a scheduled export) is confirmed:
   - the base URL is an environment placeholder (`${ORGARISE_BASE_URL}`) and
     the credential a secret-store reference;
   - the resource and column names (`employee`, `employee_job`,
     `employee_bank`) are **placeholders**, to be replaced with the real
     ones;
   - the connection stays **paused**.
   If Orgarise offers only file exports, the employee lists and records come
   through the file-upload connection instead, and this ADR is amended.

## Consequences

- The prototype's employee templates and workflows use Orgarise (`org`);
  SuccessFactors (`sf`) stays mapped and selectable. Orgarise's governorate
  codes are unknown, so the master code is assumed there.
- M9: the Orgarise connection, its health check and the employee write-back
  are built once the API is known.
