# Change · Customer production: the full cycle for one domain

Author: Mohamed · Status: **approved 2026-11-30** — scope and decisions by Mohamed ("هنبني الـ production على scale الـ
customer بس الـ full cycle، بعد ما نخلص الـ test على Docker"; write-back to C4C included; on-premises Kubernetes or
AKS; Entra ID from the start; decisions below).
Target: the Customer slices of M2, M3, M5, M6, M7 and M9.

## Goal

Run the Customer domain in production end to end, for real users, at the real volume (~950K C4C accounts):

```
SAP C4C (pull, as it is) → raw → Data sync mapping → model → match (trained) → golden records
   → stewards review pairs and quarantine → change requests (Entra ID users, roles) → approval
   → write-back to C4C (Write-back Task, asynchronous, idempotent) → the change comes back through the pull
```

The other five domains stay on the trial path until this cycle is in production.

## Entry gate (from the Docker test)

The test on Docker is done and its findings are fixed or accepted: the journey works, the C4C pull reads every
account, mapped fields are correct on a sample of known accounts, and the time and memory for the full volume are
measured.

## Scope, by track

1. **Match quality (M3, Customer).** Labelled pairs from C4C (known duplicates and known distinct accounts, chosen by
   the stewards); Splink weights trained on them, versioned with the model; precision and recall reported per model
   version, with the target agreed by the data owner before go-live; blocking tuned for common Arabic prefixes
   (مكتبة، مدرسة، دار) so blocks stay bounded.
2. **Scale (M2, Customer).** The full 950K pull and merge measured end to end; golden reads by master ID against the
   latency target (`docs/architecture/kpis.md`); the fallback is decided if the target is missed, not left open.
3. **Identity and access (M5, Customer).** Entra ID sign-in on the existing sign-in page (ADR-0026), claims → roles;
   roles on department, team or user (ADR-0009); the Customer domain grant enforced server-side; sensitive values
   unmasked only for users and teams with repository access (ADR-0022); a local break-glass admin only. The MCP
   server and `prompt_shield` are not in this change.
4. **Connection and secrets (M9, C4C).** The C4C connection created in the console (URL, technical user,
   certificate), its secret in the secret store (Azure Key Vault on AKS; the cluster's secret store on premises),
   never in the database (rule 13); health check from the server; `.env` no longer used in production.
5. **Write-back to C4C (M9 + the M7 engine).** Only through a workflow containing a Write-back Task (rule 13):
   the steward-approval flow runs on Flowable with a Write-back Task after approval; the C4C adapter writes the
   approved change asynchronously and idempotently, with retries and Failed / Conflict tasks (ADR-0021) and
   optimistic checks against the C4C version; nothing is written by a consumer of `changes.customer`.
6. **Production platform (M6).** Helm chart for Kubernetes (on premises or AKS, the same chart with per-environment
   values); staging and production; HTTPS ingress only; probes and resource limits; OpenTelemetry metrics and
   alerts (consumer lag, checkpoint failures, quarantine growth, write-back failures); backups of Postgres and the
   Iceberg object store with a **restore drill on staging**; images pinned by digest and scanned.
7. **Operations.** A runbook (start, stop, restore, re-run a pull, failed write-back), the steward and admin guides
   in the docs site, and a go-live checklist signed by IT, security and the data owner.

## Out

The other domains in production, the MCP server and AI agents, the workflow designer and custom workflows (M7
beyond the approval flow), write-back to ERP, analytics (M10), the ontology.

## Decisions (Mohamed, 2026-11-30)

1. **Both targets are supported** by the same Helm chart: on-premises Kubernetes (SeaweedFS for objects, the
   cluster's secret store) and AKS (Azure Blob / ADLS Gen2, Azure Key Vault). **Recommended for production: AKS**
   with Blob/ADLS, Key Vault and Entra ID workload identity — the identity and secrets are native there, storage and
   backups are managed, and the operational weight on the team is lower (CLAUDE.md §9). On premises stays a supported
   install for sites that need it. IT confirms against cost and data-residency policy.
2. **The fields Repo.io writes to C4C are chosen by the user in the write-back flow**, per flow, from the model's
   attributes; nothing else is written. IT provides a C4C technical user with write rights on accounts; its
   password lives in the secret store.
3. **The auto-merge and review thresholds are set by the user on the model** (Models & rules), as they are today.
   The platform reports the precision and recall each model version reaches on the labelled pairs, so the
   threshold is chosen on evidence.

## Needed from outside the code

People, not code, block these steps: IT for the cluster (AKS or on premises), the Entra ID app registration and Key
Vault access, and the C4C technical user with write rights; stewards to label C4C pairs (track 1). The tracks are
ordered so that the code waits on them as little as possible.

## Order

Tracks 1 and 2 start right after the test (they decide whether golden records can be trusted); tracks 3, 4 and 6
run in parallel once the platform choice is made; track 5 follows 3 and 4; track 7 closes. Each track gets its own
spec section under this change before its code, and its acceptance criteria come from `docs/milestone-plan.md`.
