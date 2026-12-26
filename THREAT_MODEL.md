# Threat model

What we protect, from whom, and with what. It describes the design; a hole that is found and still open is handled in
private ([SECURITY.md](SECURITY.md)), not listed here. Reviewed with each milestone that changes an entry point.

**Protected:** personal data of customers, vendors and employees; the golden records' correctness; the credentials of
source systems; the audit trail.

**Entry points:** the console and API over HTTPS (the only public one) · uploaded files · the pull from C4C · the
deployment · later: AI agents (M5) and write-back (M9).

| Threat | Today | Planned |
|---|---|---|
| **Pretending to be someone** | Argon2id hashes, lockout, temporary passwords changed at first sign-in, `HttpOnly` `SameSite=Strict` session cookie, only its hash stored | Entra ID (M5) |
| **Changing data unseen** | roles checked on the server, version check on every edit, one writer per golden table, nobody approves their own request, change log per field | signed service identities (M6) |
| **Denying it** | audit of sign-ins, roles, settings, requests and decisions | audit that cannot be altered (M6) |
| **Reading what is not theirs** | masking on the server by the attribute's classification, credentials only in the secret store, private images | grants per domain and repository (M5), masking for agents by `prompt_shield` (M5) |
| **Stopping the service** | size limits on uploads, limits on memory and matching, health page | rate limits (M5), more than one server (M6) |
| **Gaining more rights** | roles read again on each call, the last administrator cannot be removed, source scripts never run in the services | Python steps in isolated workers (M8) |
| **A poisoned library or build** | pinned versions, a weekly scan of known vulnerabilities, deployment only of a tested commit | signed images (M6) |

**Accepted for the trial, not for production:** one server; service traffic inside it is not encrypted; Airflow and Trino
have no sign-in of their own and listen on the server's own address only.
