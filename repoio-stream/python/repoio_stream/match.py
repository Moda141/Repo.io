"""Incremental matching with Splink (Splink owns matching — CLAUDE.md §4): new staged records against golden records
and against each other, blocked on equality keys only (ADR-0011). Decisions by configured thresholds; golden records
are never merged with each other automatically."""
from __future__ import annotations

import os
import tempfile

import duckdb
import pandas as pd
import splink.comparison_library as cl
from splink import DuckDBAPI, Linker, SettingsCreator, block_on


def duckdb_connection() -> duckdb.DuckDBPyConnection:
    """The DuckDB database Splink scores a batch in. Without these settings DuckDB spills to ".tmp" in the working
    directory (/ in the image, not writable: every large batch failed and the stream restarted) and may take 80 % of the
    container's memory on top of the Spark driver. It spills to the stream's volume
    instead, within a bounded share of memory (openspec/changes/stream-memory-limit)."""
    tmp = os.environ.get("REPOIO_MATCH_TEMP_DIR", "/var/lib/repoio-stream/duckdb-tmp")
    try:
        os.makedirs(tmp, exist_ok=True)
    except OSError:  # outside the image (tests, a laptop): the system's temporary directory
        tmp = os.path.join(tempfile.gettempdir(), "repoio-duckdb")
        os.makedirs(tmp, exist_ok=True)
    return duckdb.connect(":memory:", config={
        "temp_directory": tmp,
        "memory_limit": os.environ.get("REPOIO_MATCH_MEMORY", "3GB"),
        # a batch that would spill more fails on its own instead of filling the VM's disk
        "max_temp_directory_size": os.environ.get("REPOIO_MATCH_MAX_SPILL", "10GB"),
        "threads": int(os.environ.get("REPOIO_MATCH_THREADS", os.environ.get("REPOIO_SPARK_CORES", "2"))),
        "preserve_insertion_order": False,
    })


def match_cols(cfg: dict) -> list[str]:
    """Columns the Splink model reads: its comparisons and its blocking keys."""
    cols = [c["column"] for c in cfg["match"]["comparisons"]] + list(cfg["match"]["blocking"])
    return list(dict.fromkeys(cols))


def _present(series: pd.Series) -> pd.Series:
    """A blocking column's values that can pair records: Splink's block_on is equality on a non-null key."""
    v = series.dropna().astype(str)
    return v[v != ""]


def blocking_values(new: pd.DataFrame, cfg: dict, stops: dict[str, set] | None = None) -> dict[str, list]:
    """The blocking key values of a batch: Splink only pairs records that share one of them (block_on is equality on a
    non-null key), so these are the only golden records the batch can be paired with. Values left out (stops) are not
    blocks, so their golden records are not read."""
    out = {}
    for b in cfg["match"]["blocking"]:
        if b in new:
            vals = sorted(set(_present(new[b])) - set((stops or {}).get(b, ())))
            if vals:
                out[b] = vals
    return out


def stop_values(new: pd.DataFrame, golden_counts: dict[str, dict], cfg: dict, limit: int) -> dict[str, set]:
    """Blocking values shared by more than `limit` records (golden records with the value plus the batch's): they
    tell little about identity and pair too many records, so they are not used to block
    (openspec/changes/match-block-limits)."""
    out = {}
    for b in cfg["match"]["blocking"]:
        if b in new:
            gc = golden_counts.get(b, {})
            out[b] = {v for v, n in _present(new[b]).value_counts().items() if n + gc.get(v, 0) > limit}
    return out


def pair_estimate(new: pd.DataFrame, golden_counts: dict[str, dict], stops: dict[str, set], cfg: dict) -> int:
    """An upper bound of the pairs Splink would compare for the batch: per blocking value, the batch's records with
    each other and with the golden records holding it (pairs found by two rules are counted twice)."""
    total = 0
    for b in cfg["match"]["blocking"]:
        if b in new:
            gc, skip = golden_counts.get(b, {}), stops.get(b, set())
            for v, n in _present(new[b]).value_counts().items():
                if v not in skip:
                    total += n * (n - 1) // 2 + n * gc.get(v, 0)
    return total


def candidates(golden: pd.DataFrame, values: dict[str, list]) -> pd.DataFrame:
    """Golden records sharing a blocking key value with the batch (the in-memory form of the job's Iceberg filter)."""
    if golden.empty or not values:
        return golden.iloc[0:0]
    keep = pd.Series(False, index=golden.index)
    for b, vals in values.items():
        keep |= golden[b].astype("object").map(lambda v: v is not None and str(v) in set(vals))
    return golden[keep]


BLOCK = "blk_"  # Splink blocks on copies of the blocking columns without the left-out values; comparisons read the originals


def _settings(cfg: dict, link_type: str) -> SettingsCreator:
    m = cfg["match"]
    comps = []
    for c in m["comparisons"]:
        if c.get("kind") == "jw":
            comps.append(cl.JaroWinklerAtThresholds(c["column"], c["thresholds"]).configure(
                m_probabilities=c["m"], u_probabilities=c["u"]))
        else:
            comps.append(cl.ExactMatch(c["column"]).configure(m_probabilities=c["m"], u_probabilities=c["u"]))
    return SettingsCreator(
        link_type=link_type,
        unique_id_column_name="uid",
        probability_two_random_records_match=m["probability_two_random_records_match"],
        comparisons=comps,
        blocking_rules_to_generate_predictions=[block_on(BLOCK + c) for c in m["blocking"]],
        retain_intermediate_calculation_columns=False,
    )


def score(new: pd.DataFrame, golden: pd.DataFrame, cfg: dict, stops: dict[str, set] | None = None) -> pd.DataFrame:
    """Pairs (uid_l, uid_r, match_probability, match_weight). uids are 'n:<source_key>' and 'g:<master_id>'.
    stops: blocking values not used to pair records (stop_values)."""
    if new.empty:
        return pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    cols = match_cols(cfg)
    tables = [new[["uid", *cols]].copy()]
    aliases = ["new"]
    if not golden.empty:
        tables.append(golden[["uid", *cols]].copy())
        aliases.append("golden")
    for t in tables:
        for c in cols:
            t[c] = t[c].astype("object").where(t[c].notna(), None)
        for b in cfg["match"]["blocking"]:
            skip = (stops or {}).get(b, set())
            t[BLOCK + b] = t[b].map(lambda v: None if v is None or str(v) == "" or str(v) in skip else v)
    # With no golden record yet there is one table: dedupe it (link_and_dedupe needs two inputs).
    link_type = "link_and_dedupe" if len(tables) > 1 else "dedupe_only"
    con = duckdb_connection()
    try:
        linker = Linker(tables if len(tables) > 1 else tables[0], _settings(cfg, link_type), db_api=DuckDBAPI(con),
                        input_table_aliases=aliases if len(tables) > 1 else aliases[0])
        pred = linker.inference.predict(threshold_match_probability=cfg["match"]["review_threshold"]).as_pandas_dataframe()
    finally:
        con.close()  # one database per batch: its memory and spill files go with it
    if pred.empty:
        return pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    # A batch is matched against golden records, not golden records against each other: two golden records already
    # met when the later one was created (and went to review then), so their pair is not raised again every batch.
    pred = pred[~(pred["uid_l"].str.startswith("g:") & pred["uid_r"].str.startswith("g:"))]
    return pred[["uid_l", "uid_r", "match_probability", "match_weight"]]


def cluster(new_uids: list[str], pairs: pd.DataFrame, fixed: dict[str, str], cfg: dict):
    """Assigns each new uid to an existing master, a new cluster, and lists pairs for steward review.

    fixed: new uid → master already linked to its source key (an update of a known source record).
    Returns (assignment uid → 'g:<master>' or 'c:<n>' for a new cluster, review pairs list, decisions per pair).
    """
    auto, review = cfg["match"]["auto_merge_threshold"], cfg["match"]["review_threshold"]
    parent: dict[str, str] = {u: u for u in new_uids}

    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    decisions = []
    for u, m in fixed.items():
        parent[find(u)] = find("g:" + m)
    for r in pairs.sort_values("match_probability", ascending=False).itertuples():
        a, b, p = r.uid_l, r.uid_r, float(r.match_probability)
        decision = "auto_merge" if p >= auto else "review" if p >= review else "distinct"
        if decision == "auto_merge":
            ra, rb = find(a), find(b)
            if ra != rb and ra.startswith("g:") and rb.startswith("g:"):
                decision = "review"  # two golden records: a person decides (never auto-merge goldens)
            elif ra != rb:
                parent[rb if ra.startswith("g:") else ra] = ra if ra.startswith("g:") else rb
        decisions.append((a, b, p, float(r.match_weight), decision))
    roots: dict[str, str] = {}
    assignment = {}
    for u in new_uids:
        r = find(u)
        if r.startswith("g:"):
            assignment[u] = r
        else:
            assignment[u] = roots.setdefault(r, f"c:{len(roots)}")
    return assignment, decisions
