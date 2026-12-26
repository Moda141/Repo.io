# bootstrap

> Status: **in-progress** · Milestone: M1 and later · Owner domain: entity-model

`sql/migrations/flyway/` holds the control plane's tables (Postgres only, never golden records). The service carries the
files and applies them when it starts.

A change is a **new** file, `V<next number>__<what>.sql`. An applied file is never edited. Existing rows must survive, and
the version before must still run on the new tables ([RELEASE.md](../RELEASE.md)).
