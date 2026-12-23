# ADR-0034 — Where the files attached to a request are kept

- Status: **proposed** (2026-12-23). Mohamed moved attachments to the production work (M6) the same day; the storage is
  confirmed then. Nothing is built from it before that.
- Needed by: the attachment field of a request template (ADR-0015 §1c, §3), and by the *sensitive data* request type,
  which requires one.

## Context

A requester attaches a document: a commercial register, a tax card, sometimes a scan of a national ID. The platform keeps
no user files today: an uploaded spreadsheet is read into raw and not kept.

These files are sensitive, they do not change, they are read rarely, and they must go with the request's audit. Postgres is
the control plane (metadata) and Iceberg holds tables, so neither is the place for the file itself.

## Proposal

1. The file goes to **object storage**, in a bucket of its own (`repoio-attachments`), apart from the lake: SeaweedFS on
   the trial VM (already running), Azure Blob in production, behind an `AttachmentStore` interface as `SecretStore` is.
2. Postgres keeps the facts: request, field, file name, type, size, SHA-256, who and when. The object's name is random.
3. PDF, JPEG and PNG only, checked by content and not by extension; **10 MB** a file, the limit ADR-0003 already has.
4. Files are read through the service only, by whoever may open the request; every download is audited; no public link.
5. Files are never deleted by the platform until a retention period is set with Legal (ADR-0022 §7).

## Alternatives

- **In Postgres (`bytea`)**: nothing new to run, but the control plane's size and backup grow with scans.
- **A link to SharePoint** typed by the requester: nothing to keep, but access, versions and audit leave the platform.

## Open questions

- A virus scan before a file can be opened needs one more service (ClamAV) with about 1 GB of memory. Now, or with production?
- How long are files kept after the request is closed?
