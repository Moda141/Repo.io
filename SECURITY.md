# Security policy

Repo.io holds master data, including personal data of customers, vendors, authors and employees. Security rules are
set by ADR-0022 (RBAC + ABAC, masking, audit), ADR-0025 (personal data never reaches AI agents) and ADR-0026
(sign-in and local accounts).

## Reporting a vulnerability

Do not open a public issue. Report it privately to the project owner, the Data Management & Analytics Manager at
Nahdet Misr Publishing Group, or through a private GitHub security advisory on this repository. Include the affected
version, the steps to reproduce and the impact you observed. You get an answer within three working days; a fix is
planned by severity, and the report stays confidential until a fixed version is available.

## Supported versions

Only the latest release and `main` receive security fixes.

## Deployment hardening

- Never run the local Docker files outside a laptop: they use local-only passwords and bind to 127.0.0.1.
- In every other environment set `REPOIO_ENV` to a non-dev value; the service then refuses a weak bootstrap password,
  requires the first password change and marks the session cookie `Secure`.
- Secrets live in Azure Key Vault (ADR-0024); connection tokens are never stored in the database (CLAUDE.md rule 13).
