"""Re-match preview (openspec/changes/rematch-with-model): masters every staged record with a model version's
rules into shadow tables. Runs in the runs worker (openspec/changes/solid-refactor), never writes golden tables."""
from __future__ import annotations

import json
import time

from pyspark.sql import DataFrame
from pyspark.sql import SparkSession
from pyspark.sql import functions as F
import pandas as pd

from . import chains
from . import rematch as rm
from . import rules as match_rules
from .control import _db, _model_row, _version_domain
from .domain import Domain
from .match import cluster
from .match import duckdb_connection
from .settings import ENV, FORMAT_VERSION, MAX_BLOCK, MAX_PAIRS, PROPS

# ---------------------------------------------------------------- re-match (openspec/changes/rematch-with-model)
REMATCH_BATCH = int(ENV("REPOIO_REMATCH_BATCH", "20000"))
REMATCH_IN_MEMORY = int(ENV("REPOIO_REMATCH_IN_MEMORY", "2000000"))


def _run_status(run_id) -> str:
    with _db() as c:
        return c.execute("SELECT status FROM rematch_run WHERE id = %s", (run_id,)).fetchone()[0]


def _shadow_tables(s: SparkSession, n: str, fresh: bool) -> None:
    props = PROPS.format(v=FORMAT_VERSION)
    s.sql("CREATE NAMESPACE IF NOT EXISTS lake.rematch")
    if fresh:
        _drop_shadow(s, n)
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.rematch.{n}_xref (source_key STRING, cluster_id STRING, segment STRING) "
          f"USING iceberg TBLPROPERTIES ({props})")
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.rematch.{n}_pairs (left_uid STRING, right_uid STRING, match_probability DOUBLE, "
          f"match_weight DOUBLE, decision STRING) USING iceberg TBLPROPERTIES ({props})")
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.rematch.{n}_chains (chain_id STRING, detail STRING, pairs ARRAY<STRUCT<a: STRING, b: STRING>>) "
          f"USING iceberg TBLPROPERTIES ({props})")


def _drop_shadow(s: SparkSession, n: str) -> None:
    for t in ("xref", "pairs", "chains"):
        # no PURGE: Spark would sign the file deletes after the catalog dropped the table, and the REST signer refuses;
        # the catalog removes a dropped table's files itself
        s.sql(f"DROP TABLE IF EXISTS lake.rematch.{n}_{t}")


def _segments(staged: DataFrame, seg_col: str | None) -> dict[str, str]:
    col = F.col(f"`{seg_col}`").cast("string") if seg_col and seg_col in staged.columns else F.lit("")
    return {r.source_key: ("" if r.seg is None or not str(r.seg).strip() else str(r.seg))
            for r in staged.select("source_key", col.alias("seg")).collect()}


def _rows(s: SparkSession, n: str, keys: list[str], cols: list[str], table: pd.DataFrame | None = None) -> pd.DataFrame:
    """Staged records by source key: from the preview's copy in memory when it has one (read once, so the preview
    does not read the lake twice per batch beside the console's queries), otherwise a semi-join on a small frame."""
    if not keys:
        return pd.DataFrame(columns=["source_key", *cols])
    if table is not None:
        return table.loc[table.index.intersection(keys)].reset_index(drop=True)
    want = s.createDataFrame([(k,) for k in keys], "source_key STRING")
    return s.table(f"lake.staged.{n}").join(F.broadcast(want), "source_key", "left_semi").select("source_key", *cols).toPandas()


def _index(st: dict, rk: dict[str, set]) -> None:
    for sk, ks in rk.items():
        for k in ks:
            st["index"].setdefault(k, []).append(sk)


def _shadow_batch(s: SparkSession, d: Domain, keys: list[str], st: dict) -> None:
    """Masters a batch of staged records into the shadow clusters. The block keys of the records already placed are
    kept in memory as the preview goes (rules.record_keys), so a batch reads only itself and the records sharing a key
    with it — not every placed record again. Scored by the version's rules, steward-rejected pairs left out, then
    clustered as the live stream does."""
    n = d.name
    rules = d.cfg["match"]["rules"]
    types = {a["name"]: a["type"] for a in d.cfg.get("attributes") or []}
    new = _rows(s, n, keys, st["cols"], st.get("table"))
    rk = match_rules.record_keys(new, rules, types)
    counts: dict[tuple, int] = {}
    for ks in rk.values():
        for k in ks:
            counts[k] = counts.get(k, 0) + 1
    stops: dict[str, set] = {}
    cand: set[str] = set()
    est = 0
    for k, nb in counts.items():
        held = st["index"].get(k, ())
        if nb + len(held) > MAX_BLOCK:
            stops.setdefault(k[0], set()).add(k[1])
        else:
            est += nb * (nb - 1) // 2 + nb * len(held)
            cand.update(held)
    if est > MAX_PAIRS and len(keys) > 1:
        half = len(keys) // 2
        _shadow_batch(s, d, keys[:half], st)
        _shadow_batch(s, d, keys[half:], st)
        return
    st["pairs"] = st.get("pairs", 0) + est
    t_read = time.monotonic()
    golden = _rows(s, n, sorted(cand), st["cols"], st.get("table"))
    st["read_s"] = st.get("read_s", 0.0) + time.monotonic() - t_read
    golden["master_id"] = golden["source_key"]
    golden["uid"] = "g:" + golden["source_key"].astype(str)
    golden = golden.drop(columns="source_key")
    new["uid"] = "n:" + new["source_key"]
    prior, found = d.cfg["match"]["probability_two_random_records_match"], []
    if len(new):
        con = duckdb_connection()
        try:
            pairs = match_rules.score_domain(new, golden, rules, types, prior, d.cfg["match"]["review_threshold"], con,
                                             rules.get("segmentBy"), stops)
            pairs = rm.to_clusters(rm.drop_rejected(pairs, st["rejected"], st["live"]), st["cluster_of"])
            assignment, decisions = cluster(list(new["uid"]), pairs, {}, d.cfg)
            seen = pd.concat([new, golden], ignore_index=True)
            seen["node"] = seen["uid"].map(lambda u: "g:" + st["cluster_of"][u[2:]] if u.startswith("g:") else u)
            assignment, decisions, found = chains.untangle(assignment, decisions, seen, rules, types, prior, con,
                                                           rm.kept_apart(st["rejected"], st["live"], seen))
        finally:
            con.close()
    else:
        assignment, decisions = {}, []
    fresh: dict[str, str] = {}
    rows = []
    for uid, target in assignment.items():
        if target.startswith("c:"):
            if target not in fresh:
                st["clusters"] += 1
                fresh[target] = f"r{st['clusters']}"
            cid = fresh[target]
        else:
            cid = target[2:]
        st["cluster_of"][uid[2:]] = cid
        rows.append((uid[2:], cid, st["segment"].get(uid[2:], "")))
    if rows:
        s.createDataFrame(rows, "source_key STRING, cluster_id STRING, segment STRING").writeTo(f"lake.rematch.{n}_xref").append()
    if found:
        s.createDataFrame([(c.id, c.detail(), [{"a": a, "b": b} for a, b in c.pairs]) for c in found],
                          "chain_id STRING, detail STRING, pairs ARRAY<STRUCT<a: STRING, b: STRING>>").writeTo(f"lake.rematch.{n}_chains").append()
        st["chains"] = st.get("chains", 0) + len(found)
    kept = [(a, b, p, w, dec) for a, b, p, w, dec in decisions if dec not in ("distinct", chains.KEPT_OUT)]
    if kept:
        s.createDataFrame(kept, "left_uid STRING, right_uid STRING, match_probability DOUBLE, match_weight DOUBLE, decision STRING") \
            .writeTo(f"lake.rematch.{n}_pairs").append()
    _index(st, rk)
    st["left_out"] += sum(len(v) for v in stops.values())


def rematch_preview(s: SparkSession, name: str, run_id, model_id) -> None:
    t0 = time.monotonic()
    with _db() as c:
        c.execute("UPDATE rematch_run SET status = 'running', started_at = now() WHERE id = %s", (run_id,))
    d = _version_domain(name, _model_row(model_id))
    rules = d.cfg["match"].get("rules")
    if not rules:
        raise ValueError("the model version has no match roles")
    _shadow_tables(s, name, fresh=True)
    staged = s.table(f"lake.staged.{name}")
    segment = _segments(staged, rules.get("segmentBy"))
    xref = s.table(f"lake.golden.{name}_xref").collect()
    live = {r.source_key: r.master_id for r in xref}
    linked_by_steward = {r.master_id for r in xref if r.method == "steward"}
    types = {a["name"]: a["type"] for a in d.cfg.get("attributes") or []}
    st = {"live": live, "segment": segment, "cluster_of": {}, "clusters": 0, "left_out": 0, "index": {},
          "cols": [c for c in match_rules.rule_columns(rules, types) if c in staged.columns],
          "rejected": rm.rejected_set((r.left_uid, r.right_uid) for r in s.table(f"lake.matched.{name}_pairs")
                                      .where("status = 'rejected'").select("left_uid", "right_uid").collect())}
    if len(segment) <= REMATCH_IN_MEMORY:  # read once; beyond, each batch reads its records (production runs elsewhere)
        st["table"] = staged.select("source_key", *st["cols"]).toPandas().set_index("source_key", drop=False)
    # a golden record a steward linked records into starts as one cluster: its records stay together
    seeds = [(sk, "s:" + m, segment[sk]) for sk, m in live.items() if m in linked_by_steward and sk in segment]
    if seeds:
        s.createDataFrame(seeds, "source_key STRING, cluster_id STRING, segment STRING").writeTo(f"lake.rematch.{name}_xref").append()
        st["cluster_of"].update({sk: c for sk, c, _ in seeds})
        seed_keys = [sk for sk, _, _ in seeds]
        for i in range(0, len(seed_keys), REMATCH_BATCH):  # steward-linked records are candidates from the start
            _index(st, match_rules.record_keys(_rows(s, name, seed_keys[i:i + REMATCH_BATCH], st["cols"], st.get("table")), rules, types))
    todo = sorted((k for k in segment if k not in st["cluster_of"]), key=lambda k: (segment[k], k))
    with _db() as c:
        c.execute("UPDATE rematch_run SET total_records = %s, done_records = %s WHERE id = %s", (len(segment), len(seeds), run_id))
    for i in range(0, len(todo), REMATCH_BATCH):
        if _run_status(run_id) == "cancel_requested":
            _drop_shadow(s, name)
            with _db() as c:
                c.execute("UPDATE rematch_run SET status = 'cancelled', finished_at = now() WHERE id = %s", (run_id,))
            print(f"repoio: {name} re-match preview cancelled", flush=True)
            return
        _shadow_batch(s, d, todo[i:i + REMATCH_BATCH], st)
        if (i // REMATCH_BATCH) % 10 == 9:
            print(f"repoio: {name} re-match preview at {len(seeds) + i + REMATCH_BATCH} of {len(segment)} records, "
                  f"{time.monotonic() - t0:.0f}s, ~{st.get('pairs', 0)} pairs, {st.get('read_s', 0):.0f}s reading candidates, "
                  f"in memory: {'table' in st}", flush=True)
        with _db() as c:
            c.execute("UPDATE rematch_run SET done_records = %s WHERE id = %s", (len(seeds) + min(i + REMATCH_BATCH, len(todo)), run_id))
    st.pop("table", None)
    st["index"].clear()
    order = {r.master_id: str(r.created_at) for r in s.table(f"lake.golden.{name}").select("master_id", "created_at").collect()}
    _, summary = rm.plan(st["cluster_of"], live, order, segment)
    summary["total"]["review"] = s.table(f"lake.rematch.{name}_pairs").where("decision = 'review'").count()
    summary["total"]["chains"] = st.get("chains", 0)
    summary["leftOut"], summary["seconds"] = st["left_out"], round(time.monotonic() - t0)
    with _db() as c:
        c.execute("UPDATE rematch_run SET status = 'done', finished_at = now(), expires_at = now() + interval '7 days', "
                  "summary = %s::jsonb WHERE id = %s", (json.dumps(summary), run_id))
    t = summary["total"]
    print(f"repoio: {name} re-match preview: {t['before']} golden records -> {t['after']}, {t['move']} records move, "
          f"{t['retire']} retire, {summary['seconds']}s", flush=True)
