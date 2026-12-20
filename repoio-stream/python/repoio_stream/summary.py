"""The domain summary the console reads instead of every record (openspec/changes/console-read-path, step 3).

One small table per domain, golden.<d>_summary, rebuilt by the stream whenever one of the tables it counts has a new
snapshot: the totals by status, quality band and source, the average quality and the last change, the raw, quarantined
and matched-pair counts, and the newest records' change times. The service answers the golden records list without
filters and the statistics from it. Counts only, never attribute values: what a record holds stays in the golden table,
behind its column masks."""
from __future__ import annotations

NEWEST = 500  # the most records the console's unfiltered list reads from the newest end
SHARED_MAX = 50  # a mobile on more golden records than this is a placeholder (0100000000), not a relationship
# the golden table's own place and mobile columns, first one present (openspec/changes/ontology-helicopter-view)
PLACE1 = ("state_id", "governorate", "region")
PLACE2 = ("city", "district", "area")
PHONE = ("mobile_1", "mobile", "phone")


def map_columns(columns) -> dict:
    """The place and mobile columns a domain's map is drawn on, from its golden table's columns (None: not there)."""
    cols = set(columns)
    first = lambda names: next((c for c in names if c in cols), None)  # noqa: E731
    return {"place1": first(PLACE1), "place2": first(PLACE2), "phone": first(PHONE)}


def counted(name: str) -> list[str]:
    """The tables a domain's summary counts (namespace.table): a new snapshot on any of them means a rebuild."""
    return [f"golden.{name}", f"raw.{name}", f"quarantine.{name}", f"matched.{name}_pairs"]


def map_sql(g: str, place1: str | None, place2: str | None, phone: str | None) -> list[str]:
    """The helicopter view's rows (openspec/changes/ontology-helicopter-view), over the active golden records:

    place0                    k = '' (the whole domain)              n = records, v = average quality
    place1 / place2           k = governorate, or governorate␟city   n = records, v = average quality
    placeLow0..2              k as above                             n = records below 80 (the list's low band)
    placeHigh1 / placeHigh2   k as above                             n = records at 90 or more (the high band)
    placeNone1 / placeNone2   k as above                             n = records with no quality score
    placeShared1 / placeShared2  k as above                          n = records whose mobile is on another one
    shared                    k = master ID                          n = its group (one per mobile), v = the group's size
    sharedAt                  k = master ID␟governorate␟city          n = its group: where each such record is, so a
                                                                     place lists all of its own, not only a page read

    Counts and master IDs only: no place finer than a city, no mobile number."""
    act = "(status IS NULL OR status <> 'Deactivated')"
    null = "CAST(NULL AS TIMESTAMP)"
    out = []
    shared = None
    if phone:
        shared = (f"(SELECT master_id, grp, size FROM (SELECT master_id, dense_rank() OVER (ORDER BY ph) AS grp, "
                  f"count(*) OVER (PARTITION BY ph) AS size FROM (SELECT master_id, trim(CAST({phone} AS STRING)) AS ph FROM {g} "
                  f"WHERE {act} AND length(trim(CAST({phone} AS STRING))) >= 6)) WHERE size BETWEEN 2 AND {SHARED_MAX})")
        out.append(f"SELECT 'shared' AS kind, master_id AS k, grp AS n, CAST(size AS DOUBLE) AS v, {null} AS at FROM {shared}")
    if shared and place1:
        p2 = f"coalesce(CAST(g.{place2} AS STRING), '')" if place2 else "''"
        out.append(f"SELECT 'sharedAt', concat(s.master_id, '\u001f', coalesce(CAST(g.{place1} AS STRING), ''), '\u001f', {p2}), "
                   f"s.grp, CAST(NULL AS DOUBLE), {null} FROM {shared} s JOIN {g} g ON g.master_id = s.master_id")
    levels = [("0", "''")]  # the whole domain, so a domain with no place still shows its records and bands
    if place1:
        levels.append(("1", f"coalesce(CAST({place1} AS STRING), '')"))
        if place2:
            levels.append(("2", f"concat(coalesce(CAST({place1} AS STRING), ''), '\u001f', coalesce(CAST({place2} AS STRING), ''))"))
    for lvl, key in levels:
        by = "" if lvl == "0" else f" GROUP BY {key}"
        out.append(f"SELECT 'place{lvl}', {key}, count(*), avg(quality_score), {null} FROM {g} WHERE {act}{by}")
        for kind, cond in (("Low", "quality_score < 80"), ("High", "quality_score >= 90"), ("None", "quality_score IS NULL")):
            out.append(f"SELECT 'place{kind}{lvl}', {key}, count_if({cond}), CAST(NULL AS DOUBLE), {null} FROM {g} "
                       f"WHERE {act}{by}")
        if shared:
            out.append(f"SELECT 'placeShared{lvl}', {key}, count(*), CAST(NULL AS DOUBLE), {null} FROM {g} "
                       f"WHERE {act} AND master_id IN (SELECT master_id FROM {shared}) {by}")
    return out


def summary_sql(name: str, golden_view: str, catalog: str = "lake", newest: int = NEWEST, place1: str | None = None,
                place2: str | None = None, phone: str | None = None) -> str:
    """The summary's rows (kind, k, n, v, at) in Spark SQL; golden_view is the golden table, read once and cached.

    total                     n = golden records
    status   k = status       n = records with it
    quality  k = high|mid|low n = records in the band (scored records only; bands as the list's quality filter)
    stats                     v = average quality, at = the last change
    source   k = system       n = golden records with a source key from it
    raw / quarantined / pairs / openPairs   n
    rawSource k = system      n = records (source keys), v = rows (every version), at = the last received
    newest   k = master ID    n = rank (1 = most recent change), at = its change time
    and, given the golden table's place and mobile columns, the helicopter view's rows (map_sql)
    """
    g, c = golden_view, catalog
    null = "CAST(NULL AS DOUBLE) AS v, CAST(NULL AS TIMESTAMP) AS at"
    return "\nUNION ALL\n".join([
        f"SELECT 'total' AS kind, '' AS k, count(*) AS n, {null} FROM {g}",
        f"SELECT 'status', coalesce(status, ''), count(*), {null} FROM {g} GROUP BY status",
        f"SELECT 'quality', CASE WHEN quality_score >= 90 THEN 'high' WHEN quality_score >= 80 THEN 'mid' ELSE 'low' END, "
        f"count(*), {null} FROM {g} WHERE quality_score IS NOT NULL "
        f"GROUP BY CASE WHEN quality_score >= 90 THEN 'high' WHEN quality_score >= 80 THEN 'mid' ELSE 'low' END",
        f"SELECT 'stats', '', count(*), avg(quality_score), max(changed_at) FROM {g}",
        f"SELECT 'source', split(sk, ':')[0], count(DISTINCT master_id), {null} FROM {g} LATERAL VIEW explode(source_keys) e AS sk "
        f"GROUP BY split(sk, ':')[0]",
        f"SELECT 'raw', '', count(*), {null} FROM {c}.raw.{name}",
        f"SELECT 'rawSource', source_system, count(DISTINCT source_key), CAST(count(*) AS DOUBLE), max(received_at) "
        f"FROM {c}.raw.{name} GROUP BY source_system",
        f"SELECT 'quarantined', '', count_if(status = 'open'), {null} FROM {c}.quarantine.{name}",
        f"SELECT 'pairs', '', count(*), {null} FROM {c}.matched.{name}_pairs",
        f"SELECT 'openPairs', '', count_if(status = 'open'), {null} FROM {c}.matched.{name}_pairs",
        f"SELECT 'newest', master_id, rn, CAST(NULL AS DOUBLE), changed_at FROM (SELECT master_id, changed_at, "
        f"row_number() OVER (ORDER BY changed_at DESC NULLS LAST, master_id) AS rn FROM {g}) WHERE rn <= {int(newest)}",
    ] + map_sql(g, place1, place2, phone))
