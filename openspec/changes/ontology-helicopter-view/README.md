# The ontology page as a helicopter view of every record

Status: in progress (2026-12-20); since the evening of 2026-12-20 the page is the network of §8 only (sections 1–7 describe the map it replaced). Asked by the product owner on 2026-12-20: "every customer visible; a search for a
customer, a product or anything; low quality in a different colour; the relationships between them visible; a mark,
like a location pin, on a shared mobile; a helicopter view". Grouping chosen by the owner: governorate, then city.
Timing: now (ahead of the working order). Widened the same day ("not only customers, every domain"; "the user picks the
groups in a side panel in the details; the user picks what marks a duplicate too"): §5.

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

## 5. Every domain, grouped the way the user picks

- **All domains on one screen.** Each domain with a published model is a cluster in its colour holding its groups; a
  domain with no grouping is one sunflower of its records (the summary's level 0: `place0`, `placeLow0`, …, the whole
  domain). The overview figures and the ranked list are per domain. The domain picker is gone.
- **The user picks the groups.** Picking a domain opens, in the Details panel, *Group by*, *Then by* (attributes of the
  domain's model that are single valued and not sensitive: their values become group names) and *Mark records sharing
  the same* (any single-valued attribute: only master IDs and counts come back, never its values). Apply asks
  `GET /goldenRecords/{domain}/map?custom=true&by=…&by=…&shared=…`, counted live over the active golden records in one
  scan (`GROUPING SETS`), with the same answer shape and groups of 2 to 50 for shared values (up to 50,000 master IDs
  listed). That is a read the user starts (rule 17); opening the page still reads the summaries only (customers by
  governorate and city with a shared mobile, every other domain as a whole). The choice holds for the session.
- **Search** runs the list search of every domain side by side; a result opens its group (one page) and flies to it,
  drawn first even when it is past the page.
- Far out, a group is drawn as its four quality discs (the same picture as its dots) so a domain of a million records
  draws at once; the dots come back when they are about two pixels apart.

## 6. Links between records, as the user picks

Asked the same day: "if there are relationships between customers, vendors or employees, show them". Governed
relationships (the relationship type catalog and builder) are still deferred, so the links shown today come from the
data: in the same panel the user picks *Link by*, an attribute whose value names another golden record — its master ID,
its source key (`c4c:1001`) or the source system's own ID (`1001`) — and `GET /goldenRecords/{domain}/links?field=…`
resolves it to the active golden records of every domain (master IDs only, at most 50,000; a read the user starts).
The overview draws a blue curve between two domains (a loop for links inside one) with the number of links; an opened
group draws a line from a record to the record it names when that one is drawn, a short dashed line toward its domain
when not, and a blue ring on linked records; a record's panel lists its links both ways and opens them. Governed
relationships join the same lines when the builder exists.

Changed the same day by the owner: links come from governed relationships only. The panel's *Link by* picker is gone;
it says there is no relation yet, and the lines appear when the relationship builder (deferred) records relationships.
`GET /goldenRecords/{domain}/links` stays in the service and the contract, unused by the console.

Added the same day: pressing "Records sharing a value" lists them. The map's `shared` entries carry each record's place
(`[group, size, place1, place2]`: the summary's `sharedAt` rows, `k` = master ID␟place1␟place2, or the live grouping's
keys), so a group lists all of its own records sharing a value, not only those in the page read.

## 7. Settings (2026-12-20, Mohamed)

A Settings tab in the side panel: colour by quality or source (the source is known for an opened group's records; counted
nodes stay grey), node size varied or the same, show only low quality / not scored / sharing a value / one source (the
rest fades; counted nodes know their quality band only), which domains show, and pins, names and the clusters' lines on
or off. The settings and the groupings the viewer applies are kept in this browser for this viewer (local storage, a
light per-viewer convenience). Opening the page never re-counts a saved grouping: a strip offers to apply them (rule 17).
Quality thresholds stay 90 / 80: the counts are made with them.

## 8. Network view — the one screen (2026-12-20, Mohamed: "what is duplicated, the problems, and how the customers relate — now, in the new look")

- **The page's one screen (owner, 2026-12-20: "keep one screen"):** the map of every domain (sections 1–7 above, the
  `DomainHelicopter` control, its grouping and settings) is removed; the domain map read stays as the source of shared
  values. The network shows one domain at a time (a domain picker in the top bar, the choice kept in this browser), on white, in the style of the
  owner's reference: coloured nodes, labelled links, a "Node colours" legend, a toolbar on the end edge.
- **What it draws, from three page reads side by side when it opens or the domain changes (rule 17):**
  - possible duplicates: the first 150 open pairs of Match review (highest probability first), a dashed link
    "97% duplicate" between the two records;
  - data problems: a diamond per data-quality rule with its full count (the quarantine's counts per rule) and the first
    80 held records linked to the rules they fail;
  - shared values: the 40 largest groups of golden records sharing a value (the domain's map, as on the Map view), a
    hub "Same mobile #n" linked to up to 12 of its records — the attribute, never the value;
  - the domain at the centre, every hub linked to it.
  The same record appears once: a golden record that is both in a pair and in a shared group is one node with both
  links. A record under 80% quality has a red ring.
- **Interaction:** a force layout settles over a few frames; drag a node; hover lights its neighbours and shows a card;
  pick a node to zoom to it and see it in the side panel — its quality, its possible duplicates, shared values and data
  problems, every link listed with why, and an action: open the golden record, open the pair in Match review, or open
  the record or the rule in Quarantine. The toolbar shows or hides each kind of link and the link labels, zooms, fits,
  lays out again and reads again. Labels never overlap (one left out instead).
- **Honest about the page:** the side panel gives the full totals (possible duplicates, records with problems, shared
  values) and says how many of each are drawn. No relationship between records is invented: governed relationships
  join this view when the relationship builder lands.
- **Search:** a record found in any domain is brought into the network (switching domain when needed), with its shared
  value when it has one, and picked.
- `control/RecordNetwork.js` (canvas), `controller/OntologyNet.js` and `controller/OntologyHome.js` (the frame, the
  search), mixed into `Ontology.controller.js`.

## 9. Every record, in groups (owner, 2026-12-22)

The network keeps its look and shows every golden record, not only those with problems:

- **One step at a time (owner, 2026-12-22):** the page opens on the domains around Repo.io. A domain pressed gives way to
  its repositories; a repository to its golden records in their groups; a group to its own records, itself at their heart
  (with its second-attribute groups when there are some). Only the step the user is on is drawn. **Back** returns one
  step, and the path over the network (All domains / Customer / repository / group) returns to any.
- **Groups:** by one attribute, then by a second one (sensitive attributes cannot group), chosen while a repository is
  open and kept in this browser; each group carries its full count and average quality. The 36 largest groups are drawn
  and the rest stay one node, listed when picked.
- **Records a page at a time:** the 300 newest when a repository opens; a group picked reads its first 200, then the next 200
  when asked, so every record can be reached. At most 1,200 are drawn: the group read longest ago gives its place.
- **Problems are a choice:** possible duplicates and shared values (section 8) are off at first; each is read and drawn
  over the records when turned on. Data problems are inside the groups (§10).
- **Rule 17:** opening the page reads nothing from the lake (the counts are the console's own). A repository opened by the
  user reads the domain summary, or counts the grouping they picked, and one list page.
- `controller/OntologyGroups.js` holds the groups and their records; `OntologyNet.js` what needs a steward.

## 10. A record with a data problem, inside its own group (owner, 2026-12-22)

"The customer with a problem shows in a different colour, and what the problem is, not on its own." The problem's own
node (a red diamond with its records around it) is gone:

- A record a data-quality rule holds is drawn beside the golden records of its group, in the problem's colour, with the
  problem in plain words on its card, under its name when close, and in the group's list (held records first).
- Each group's circle carries a badge: how many of its records have a problem, counted over the whole quarantine. A group
  with held records only still shows.
- **Top data problems** in the side panel: a problem pressed shows only its records; pressed again, all of them.
- The low-quality ring is amber, so red means one thing.
- On by default, off from the toolbar. Read when a repository or a group is opened (never on opening the page): one
  page of the quarantine (150) with `by` (the grouping) and, inside a group, `eq` (its values). `GET
  /stewardship/{domain}/quarantine` answers each record's `group` and the counts `byGroup`. Only attributes that are not
  sensitive may group, the same rule as the golden map (`GoldenMapQuery.groupable`).
- Held records are not golden records: a group's golden count does not include them.

## Not in this change

- Positions on a real map (the clusters are a schematic of the governorates, not geography).
- Governed relationships between records (relationship builder, deferred) and the knowledge-map time slider (ontology
  track, capability 1).

## Performance

Opening the page reads the summary only (one small table). A place's records are one filtered page. A new read path
gets a timing in `scripts/e2e-trial.sh` (rule 17): the map answer on 500,000 records, and a regrouping counted live
(guard 5 s; it is a read the user starts).
