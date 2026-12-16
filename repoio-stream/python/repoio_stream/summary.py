"""The domain summary the console reads instead of every record (openspec/changes/console-read-path, step 3).

One small table per domain, golden.<d>_summary, rebuilt by the stream whenever one of the tables it counts has a new
snapshot: the totals by status, quality band and source, the average quality and the last change, the raw, quarantined
and matched-pair counts, and the newest records' change times. The service answers the golden records list without
filters and the statistics from it. Counts only, never attribute values: what a record holds stays in the golden table,
behind its column masks."""
from __future__ import annotations

NEWEST = 500  # the most records the console's unfiltered list reads from the newest end


def counted(name: str) -> list[str]:
    """The tables a domain's summary counts (namespace.table): a new snapshot on any of them means a rebuild."""
    return [f"golden.{name}", f"raw.{name}", f"quarantine.{name}", f"matched.{name}_pairs"]


def summary_sql(name: str, golden_view: str, catalog: str = "lake", newest: int = NEWEST) -> str:
    """The summary's rows (kind, k, n, v, at) in Spark SQL; golden_view is the golden table, read once and cached.

    total                     n = golden records
    status   k = status       n = records with it
    quality  k = high|mid|low n = records in the band (scored records only; bands as the list's quality filter)
    stats                     v = average quality, at = the last change
    source   k = system       n = golden records with a source key from it
    raw / quarantined / pairs / openPairs   n
    rawSource k = system      n = records (source keys), v = rows (every version), at = the last received
    newest   k = master ID    n = rank (1 = most recent change), at = its change time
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
    ])
