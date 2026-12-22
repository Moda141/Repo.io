# Change · Identity and access (M5)

Status: **proposed** — two points for Mohamed, at the end. Decisions it builds on: ADR-0009 (roles on department, team or
user), ADR-0022 (RBAC, masking), ADR-0025 (`prompt_shield`), ADR-0026 (one sign-in page). Built without waiting for Entra
ID (Mohamed, 2026-12-23: finish the code first, then arrange what others must give); what was not tried is listed.

## Today

Three fixed roles (Admin, Data Steward, Requester) for the whole platform: a steward of customers is a steward of employees
too. Sign-in is by local account. There is no way in for a program or an AI agent.

## Slices, in order, each deployed on its own

1. **Domains on a role.** An assignment names its domains, or all of them. Every read and write is checked on the server
   against the domain of the object, not of the page: golden records, map, links, requests, stewardship, models, flows,
   source tables, tests, lists, templates, feeds, search, tray, upload. An object of another domain answers 404, as if it
   did not exist; counts leave it out. Four eyes hold within the domain: the approver needs it too.
2. **Permissions and custom roles.** A fixed catalog of permissions defined by the server; the three delivered roles are
   sets of them, read only; an Admin copies one to make another. Roles on teams and departments, inherited (ADR-0009 §3-5).
   Never without an administrator.
3. **Entra ID on the same page.** OpenID Connect with PKCE; issuer, audience, signature, expiry and nonce checked; the
   account matched to a Repo.io user by its immutable object ID, linked the first time by e-mail; an account nobody made a
   user gets no access. Off until its three settings are there. Tested in CI against a real OpenID server in a container.
4. **API tokens and rate limits.** Made by an Admin for a named owner, shown once, only its hash kept, scoped, expiring,
   revocable; never more than the owner may do. Limits per token and per user.
5. **MCP server** (`repoio-mcp`): search, a golden record, its lineage, and a change request that takes the normal approval
   path. It acts as the person who asks; every response goes through `prompt_shield` and fails when that is down; every
   allowed and refused call is audited.
6. **Policy engine (OPA)** for the service and Trino, once the rules above are settled and tested, so it takes over known
   answers instead of defining them.

## Tests that close it

For each API, a user of one domain asks for an object of another by its ID, by a list, by a count and by a search, and gets
nothing. The test walks the API contract, so a new operation without its domain check fails the build.

## For Mohamed

1. **People who already have a role** keep it on all domains after the update, and an Admin narrows them. *Proposed*: the
   alternative, none until an Admin gives them, locks everyone out on the day of the update.
2. **A domain a person was not given** is hidden from them completely: no records, no counts, no name in the search.
   *Proposed*: the alternative shows the records read only with sensitive values masked.
