# Ontology Editor: the concepts and their relationships, drawn and edited

Status: proposed (2026-12-20), awaiting review. Asked by the product owner on 2026-12-20 with two references (an
"Ontology Editor" network of coloured concept nodes and labelled links, a toolbar on the right; a dense coloured
network with a "Node colors" legend): "a new Ontology Editor screen", on a white background like the rest of the
console. It brings forward the first items of the Ontology track (docs/milestone-plan.md) — the plan's working order
is changed only with the owner's word, which this spec asks for.

## What the screen is

- **Where:** a second view of the ontology page, `#/ontology/editor`, beside the helicopter view (records). The
  helicopter view answers "what records do we have"; the editor answers "what do our concepts mean and how are they
  related" (ARCHITECTURE.md §2.3; the skill's boundary: the ontology never mirrors entity tables or the catalog).
- **The graph:** one node per concept (class) — Customer, School, Teacher, Bookshop, Vendor, Product, Book, Employee,
  Territory, Governorate, KPI, … — coloured by its kind (entity class, reference concept, KPI, data asset), sized by
  how many links it has; labelled links between them for the relationship types (`teaches at`, `supplies`, `sells`,
  `located in`, `subtype of`), arrows showing the direction. A force layout on a white canvas with the console's
  dotted grid; a "Node colours" legend; zoom, pan, fit. Our own canvas control (no third-party library, like the
  helicopter view), Arabic and English labels.
- **Toolbar (right edge, as in the reference):** add concept · add relationship (drag from one node to another) ·
  edit the selected one · save draft · submit for review. A version picker (top start) shows the published version
  or a draft.
- **Side panel (as on the helicopter view):** the selected concept or relationship — its names (AR / EN), its
  definition for everyone (AR / EN, `skos:definition`), its kind, what it links to in the platform (the domain, the
  model attributes, reference lists, KPIs: links, never copies), its relationships; and the review queue.
- **Seeded, not empty:** the first draft is projected from what the platform already defines (ADR-0023): the domains
  and their published models' attributes become classes and properties; the reference lists become SKOS concept
  schemes. The steward then adds the business concepts and relationships the models do not hold.

## Governance

- Every change is a draft; a draft goes to review; the reviewer set on the ontology approves (one level, per the
  owner's rule for governed changes); approval publishes a new version. The published version is read-only.
- Each version keeps who, when and the diff; Turtle import / export round-trips without loss.
- Only stewards with the ontology grant edit; everyone with console access reads.

## Where the ontology is stored — decision needed

- **A. The architecture's path (recommended):** start the Ontology track's store now: `repoio-ontology` with Apache
  Jena (Fuseki + TDB2, pinned) behind `repoio-service`'s authentication; drafts and versions as named graphs; the
  service exposes `GET /ontology/graph`, `POST /ontology/drafts`, review and publish. Never an open Fuseki endpoint.
  More work up front (a new container in compose, CI and the VM), no rework later.
- **B. Editor first:** drafts and versions kept as Turtle in a Postgres control-plane table, loaded into Jena when the
  Ontology track starts. Faster to a working screen; needs an ADR because ARCHITECTURE.md names Jena as the store, and
  a migration later.

## Not in this change

- Reasoning, SHACL rules, SPARQL for users and agents, and the time slider (later Ontology track items).
- Relationships between records (governed relationships, the relationship builder: deferred).

## Verification

- A concept and a relationship added, saved as a draft, approved, published; the version's diff and audit entry exist.
- Turtle export → import → export gives the same file.
- A reader without the grant cannot change anything (checked at the API).
- The graph opens on the published version in under a second for 500 concepts (timing in `scripts/e2e-trial.sh`).
