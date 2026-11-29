# repoio-spec

> Status: **in-progress** — Customer, ChangeRequest and the M1 API contract are in place; Vendor and Product schemas follow in the next M1 slices.
> Milestone: M1
> Owner domain: entity-model

## Purpose

The API contract of Repo.io: entity JSON Schemas (draft 2020-12) and the OpenAPI 3.1 file that references them.
Packaged as a jar of resources so the service validates against exactly these files. Nothing else defines a field.

## Entry points

| Entry point | What it is |
|-------------|------------|
| `src/main/resources/json/schema/entity/customer.json` | Customer (with `salesAreas`, classification annotations) |
| `src/main/resources/json/schema/entity/changeRequest.json` | ChangeRequest |
| `src/main/resources/json/schema/type/*.json` | shared types: salesArea, customerAddress, phone, userRef, reference |
| `src/main/resources/json/schema/api/*.json` | problem details, field errors, validation report |
| `src/main/resources/openapi/repoio-api.yaml` | the OpenAPI 3.1 contract |

## Build

```bash
mvn -B -pl repoio-spec verify
```

## Test

`SpecContractTest`: every schema has a `$id`; the Customer schema accepts the example and rejects missing fields,
bad phones, tax numbers and national IDs, and unknown fields; every `$ref` in the OpenAPI file resolves.

## Contracts

- `$id` prefix `https://repoio.io/schemas/`, mapped to `classpath:json/schema/`.
- `x-repoio-classification` (personal, confidential, restricted) marks sensitive fields (ADR-0022); masking is
  enforced in M5. `x-repoio-unique` declares uniqueness the service enforces (sales areas).
- Breaking a contract needs an approved versioning decision (CLAUDE.md rule 5).

## Related specs

- `openspec/changes/entity-model-m1`.
