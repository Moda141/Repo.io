# The ontology page as a helicopter view of every record

Status: in progress (2026-12-20). Asked by the product owner on 2026-12-20: "every customer visible; a search for a
customer, a product or anything; low quality in a different colour; the relationships between them visible; a mark,
like a location pin, on a shared mobile; a helicopter view". Grouping chosen by the owner: governorate, then city.
Timing: now (ahead of the working order).

## What

- **The whole domain at once.** The ontology page shows the chosen domain (customers by default) as the governorates,
  each a cluster holding **one dot per golden record**, and inside it its cities. A dot's colour is its quality: high
  (≥ 90), middle (80–89), low (< 80, the list's quality bands), unscored grey. A domain with no place attribute is one
  cluster.
- **Zoom in = read in.** Opening a governorate (or a city) reads its records — one page from the golden records list
  filtered on that place (`eq=<attribute>=<value>`, up to 500, a read the user starts, rule 17) — and draws them by name;
  the rest of the domain stays drawn from the counts.
- **Shared mobile = a pin.** A golden record whose mobile is also on another active golden record carries a pin, and
  the records sharing it are joined by a line (the relationship the data already has). Groups larger than 50 (a
  placeholder number such as 0100000000) are left out. Governed relationships (school ↔ teacher ↔ bookshop) join the same
  lines when the relationship builder exists (deferred).
- **Search.** A search box finds a record by name, ID or mobile (the golden records list search) and flies to it: its
  place opens, the record is picked and its card shows.
- **The side panel** stays: the domain's figures, then the picked place or record (quality, status, sources, open the
  golden record).

## How (no whole-table read on open)

- **Stream** — the domain summary (`golden.<d>_summary`, console-read-path §3) gains counts per place, read from the
  golden table it already caches: `place1` / `place2` (k = governorate, or governorate␟city; n = records, v = average
  quality), `placeLow1` / `placeLow2` (records below 80), `placeHigh1` / `placeHigh2` (90 or more), `placeNone1` /
  `placeNone2` (unscored), `placeShared1` / `placeShared2` (records with a shared mobile),
  and `shared` (k = master ID, n = its group number, v = the group's size). The place and mobile columns are the golden
  table's own (`state_id`|`governorate`|`region`, `city`|`district`|`area`, `mobile_1`|`mobile`|`phone`); none →
  none of these rows. Counts and master IDs only: no place is finer than a city, no mobile number leaves the table.
- **Service** — `GET /api/v1/goldenRecords/{domain}/map`: the places with their counts and the shared groups, from the
  summary (no table read); the same domain access as the list.
- **Console** — a canvas control draws the clusters and dots (hundreds of thousands of dots from the counts, no record
  read), the opened place's records by name, the pins and the lines; zoom, pan, search; Arabic and English.

## Not in this change

- Positions on a real map (the clusters are a schematic of the governorates, not geography).
- Governed relationships between records (relationship builder, deferred) and the knowledge-map time slider (ontology
  track, capability 1).

## Performance

Opening the page reads the summary only (one small table). A place's records are one filtered page. A new read path
gets a timing in `scripts/e2e-trial.sh` (rule 17): the map answer on 500,000 records.
