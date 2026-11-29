# ADR-0025 — PII shield in the MCP layer: `prompt_shield` between agent tools and the model

- Status: **accepted** (2026-11-29, Mohamed).
- Builds on: ADR-0022 (classification, masking, sensitive data access per
  repository), ADR-0024 (OPA).
- Amends:
  - ARCHITECTURE.md (reference stack, `repoio-mcp`);
  - CLAUDE.md §4 (technology table) and §8 (decisions list);
  - `docs/milestone-plan.md` M5;
  - `.claude/skills/repoio-mcp-identity/SKILL.md`.
- Does not change: per-user scopes for agents, the role → tool grant
  matrix, OPA as the single policy decision point, the REST and GraphQL
  contracts, or what the console shows.

## Context

ADR-0022 masks classified fields before data leaves the platform, and
since its 2026-11-29 amendment a person sees confidential values only
with access to the repository. For AI agents two gaps remain:

1. **A value the user may see still reaches a language model.** When a
   steward with access asks an agent about a customer, the clear phone
   number, tax number or email enters the model's context, the agent
   client's history and the model provider's logs. The user is allowed
   to read it; the model does not need to.
2. **Free text is not classified.** Request reasons, comments, notes,
   discussion posts, addresses and imported descriptions can hold a
   phone number, a national ID or an email in Arabic or English. Field
   classification cannot catch them.

The team already built **`prompt_shield`**: an Arabic-aware library that
detects personal data and replaces it with tokens for LLM pipelines, and
that runs as an MCP server. It is used in the Book-to-Sales agent
pipeline.

## Decision

1. **Every MCP tool response passes through `prompt_shield`** after the
   policy check and masking, before it leaves `repoio-mcp`:
   authorize (OPA, per user) → read through `repoio-service` → mask by
   classification and repository access (ADR-0022) → **detect and
   tokenize** → return. The shield covers structured fields and free
   text, in Arabic and English.
2. **Tokens, not values.** Each detected value becomes a typed token,
   for example `⟦PHONE_3⟧`, `⟦NATIONAL_ID_1⟧`, `⟦EMAIL_2⟧`. The same
   value gets the same token for the whole agent session, so the agent
   can still compare and reason ("these two records share
   `⟦PHONE_3⟧`") without ever seeing the number.
3. **Values are restored on the server only.** When an agent passes a
   token back in a tool argument (search by `⟦PHONE_3⟧`, propose a change
   that keeps it), `prompt_shield` resolves it inside the pod, and the
   call goes on only if OPA allows that user to use the value. The model
   never receives a clear value, and a token is meaningless outside its
   session.
4. **Session vault.** The token ↔ value map lives in the shield's memory
   for one agent session (time-limited, at most the session's lifetime),
   encrypted with a session key; it is never written to Postgres,
   Iceberg, search or logs. The audit records which token types a tool
   call produced and how many — never the values.
5. **Deployment.** `prompt_shield` runs as a **sidecar container in the
   `repoio-mcp` pod**, reached over localhost, pinned to an exact version,
   with no outbound network. **Fail closed:** if the shield is down or
   times out, the tool call returns an error, never unshielded data.
6. **Configuration** is versioned with the role → tool grant matrix:
   which detectors run (phone, national ID, tax number, email, IBAN,
   address, person names in free text) and per-tool exceptions approved
   by an Admin. Read tools are always shielded; there is no
   "shield off" switch for a user or an agent.
7. **Scope.** The shield applies to MCP, where data goes to a language
   model. REST, GraphQL, Trino and the console return data under
   ADR-0022 without tokens: their readers are applications and people,
   not models.

## Consequences

- `repoio-mcp` gains the sidecar, its configuration and a latency budget;
  the added time per tool call is measured in M5 and reported with the
  platform KPIs.
- New M5 tests: no clear value of a classified field or of a detected
  free-text value appears in any MCP response; a token round-trips to the
  right value only in its own session and only for a user allowed to use
  it; the shield being unavailable makes the call fail; audit entries
  hold counts and types, not values.
- API management › MCP exposure shows the shield's status and its
  detectors (console, planned).
- `prompt_shield` is the team's own library: its version, detectors and
  test set are maintained with Repo.io's release process (CLAUDE.md
  rule 7).
