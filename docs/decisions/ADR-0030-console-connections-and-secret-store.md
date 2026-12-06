# ADR-0030 — Connections are created in the console; their secrets live in a secret store

- Status: **accepted** (2026-12-06, Mohamed, from the v0.5.10 trial). Change: `openspec/changes/p1-trial`.
- Brings forward part of M9 (the connections registry) for the C4C connection. It follows CLAUDE.md rule 13 and
  ADR-0024 (Azure Key Vault).

## Context

The C4C pull read its tenant address, user and password from environment settings (`.env`). Changing them meant
editing a file on the server and restarting Airflow. The trial wants the connection made and tested in the console.

## Decision

1. **Registry.** A `connection` table in the control plane holds each connection's:
   - kind (`c4c` first), domain and display name;
   - non-secret settings: the tenant address and the page size;
   - the status and result of its last test;
   - a **secret reference**. It never holds a user name, password or token.
2. **Secret store behind one interface.** `repoio-service` writes the credentials under the reference, and the pull
   reads them at run time.
   - **OpenBao** (KV v2, open source, API-compatible with HashiCorp Vault) runs in the stack on Local Docker and on
     the trial VM.
   - In production the same interface uses **Azure Key Vault** with workload identity.
   - The service writes with a write-only token; Airflow reads with a read-only token. Neither token is stored in a
     database.
3. **Who.** Admins create, edit, test and remove connections. Stewards see them and their status, never their
   secrets. A secret is write-only: the console shows that it is set and when it was changed, never its value.
4. **Test.** The service calls the source (for C4C, the OData service root) with the stored secret and records the
   result. The connection card shows it as "Last check". A pull run updates it too: a successful run is a
   successful check.
5. **Fallback.** Without a C4C connection, the pull still uses the `C4C_*` environment settings, so an existing stack
   keeps working.

## Consequences

- OpenBao is a new container on the trial VM. Its storage is a named volume, and it unseals itself at start from a
  key kept on the VM's disk. That is enough for the trial and not for production, where Key Vault replaces it.
- Every connection change and test is audited (`config_event`, kind `connection`).
