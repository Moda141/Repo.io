# Change · Large Excel and CSV uploads

Status: **approved** by Mohamed in chat, 2026-12-24 10:50 ("fix the upload"). Target: M2 (ingest), M4 (upload dialog).

## Why

An upload could end with "The service did not answer". Measured with an invented file of 150,000 rows and 25 columns
(15 MB as Excel):

- the console sends the sheet as CSV, 111 MB: over the server's 100 MB, so a file far under the stated limit was refused,
  and the connection could close before the reason arrived;
- the producer's queue holds 100,000 messages: a larger file could stop half way, with part of its records sent;
- the file was read and published in the request, on the service's only event loop: nothing else was answered meanwhile,
  the health check included, and a long file ran into the proxy's 300 seconds;
- messages still queued when the wait ended were not counted as failed;
- the list of IDs of a "replace" upload is one message, over the broker's 1 MB from about 100,000 records.

## Rules

1. The console sends the file **compressed** (gzip), built in pieces. The limit, 100 MB, is on what is sent; unpacked it
   may be 500 MB. Over either, the answer says the size and the limit.
2. With `background=true` the service keeps the file, checks its header and key, answers **202** with the batch, and
   loads it after the answer, one file at a time. Without it, it answers when done, as before (scripts, tests).
3. The batch shows its rows as they are sent. The dialog shows them too and can be closed: the run is in Data jobs.
4. A full queue makes the load **wait**. It fails only after 60 seconds without one record accepted, and says how many
   were not. Uploading the same file again adds nothing twice: a record has the same key each time.
5. A load the service lost (it restarted) is marked failed at its next start and says to upload again.
6. The list of IDs may be 32 MB; the topic is allowed the size when a list needs it.

7. The dialog takes the file dropped on it too: the operating system's file window can hang on a computer (seen by Mohamed
   on 2026-12-24, on uploads and downloads alike), and the upload must not depend on it.
8. The dialog offers every domain. It asked for a repository first, which `raw-before-repository` had already removed from
   the service; with no repository, nothing could be uploaded.

One ingest container is assumed, as now. More than one (M6, AKS) needs the loads owned per container.

## Acceptance

- Tests: a compressed file and a plain one give the same records; the unpacked limit; a full queue waits, a stuck one
  fails; messages left over count as failed.
- End to end: a compressed file of 120,000 rows loads in the background while the health check answers, and every record
  is in raw.
