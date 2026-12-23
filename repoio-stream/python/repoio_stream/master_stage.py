"""Stage 2, master: staged.<d> topic → Splink match → survivorship → golden.<d>, its xref and change log,
matched.<d>_pairs; topic changes.<d>."""
from __future__ import annotations

import json
import time
import uuid

from pyspark.sql import DataFrame
from pyspark.sql import SparkSession
from pyspark.sql import functions as F
import pandas as pd

from . import chains
from . import rules as match_rules
from .domain import Domain
from .match import blocking_values
from .match import cluster
from .match import duckdb_connection
from .match import match_cols
from .match import pair_estimate
from .match import score
from .match import stop_values
from .presence import golden_status, merge_marks
from .rules_spark import golden_keys
from .settings import KAFKA, MAX_BLOCK, MAX_PAIRS, now
from .state import GOLDEN_LOCK, model_domain, setup
from .survivorship import changes
from .survivorship import remeasured
from .survivorship import survive
from .tables import _df

# ---------------------------------------------------------------- query 2: match + survivorship
def master_query(d: Domain):
    def run(batch: DataFrame, _batch_id: int) -> None:
        keys = sorted({r.k for r in batch.selectExpr("CAST(value AS STRING) AS k").collect()})
        st = setup(d.name)
        if keys and st is not None:
            with GOLDEN_LOCK:
                master(batch.sparkSession, model_domain(d, st), keys)
    return run


def _next_master(s: SparkSession, d: Domain) -> int:
    n = len(d.prefix) + 2
    return s.sql(f"SELECT max(CAST(substr(master_id, {n}) AS BIGINT)) AS m FROM lake.golden.{d.name}").collect()[0].m or 0


def golden_counts(s: SparkSession, d: Domain, new: pd.DataFrame) -> dict[str, dict]:
    """How many active golden records hold each of the batch's blocking values (one grouped read per key)."""
    out = {}
    for b, vals in blocking_values(new, d.cfg).items():
        rows = s.table(f"lake.golden.{d.name}").where("status = 'Active'").where(F.col(b).isin(vals)) \
            .groupBy(b).count().collect()
        out[b] = {str(r[0]): int(r[1]) for r in rows}
    return out


def _rules_candidates(s: SparkSession, d: Domain, keys: list[str], gold: DataFrame | None = None):
    """The owner's match rules (openspec/changes/match-rules-in-model): the batch, the golden records sharing a block
    key with it, the left-out shared keys and the pairs estimate. Golden keys are computed in Spark (rules_spark), the
    batch's in Python; only counts per batch key and the candidate golden rows come back to Python."""
    rules = d.cfg["match"]["rules"]
    types = {a["name"]: a["type"] for a in d.cfg.get("attributes") or []}
    staged = s.table(f"lake.staged.{d.name}")
    cols = [c for c in match_rules.rule_columns(rules, types) if c in staged.columns]
    new = staged.where(F.col("source_key").isin(keys)).select("source_key", *cols).toPandas()
    seg_col = rules.get("segmentBy")
    plans = match_rules.plans(rules, types, match_rules.segment_of(new, seg_col))
    batch = match_rules.batch_keys(new, rules, types)
    if gold is None:
        gold = s.table(f"lake.golden.{d.name}").where("status = 'Active'")
    empty = pd.DataFrame(columns=["master_id", *cols])
    if not batch:
        return new, empty, {}, 0, cols
    wanted = s.createDataFrame([(c, v) for c, v in batch], "col STRING, value STRING")
    held = golden_keys(gold, plans, seg_col, d.cfg["name_field"]).join(F.broadcast(wanted), ["col", "value"], "left_semi")
    held.persist()
    try:
        counts = {(r.col, r.value): int(r["count"]) for r in held.groupBy("col", "value").count().collect()}
        stops: dict[str, set] = {}
        est = 0
        for (c, v), n in batch.items():
            g = counts.get((c, v), 0)
            if n + g > MAX_BLOCK:
                stops.setdefault(c, set()).add(v)
            else:
                est += n * (n - 1) // 2 + n * g
        left = [(c, v) for (c, v) in batch if v not in stops.get(c, ())]
        if not left:
            return new, empty, stops, est, cols
        use = s.createDataFrame(left, "col STRING, value STRING")
        ids = held.join(F.broadcast(use), ["col", "value"], "left_semi").select("master_id").distinct()
        golden = gold.join(ids, "master_id", "left_semi").select("master_id", *cols).toPandas()
    finally:
        held.unpersist()
    return new, golden, stops, est, cols


def master(s: SparkSession, d: Domain, keys: list[str]) -> list[str]:
    t0 = time.monotonic()
    if d.cfg["match"].get("rules"):
        return _master_rules(s, d, keys, t0)
    cols = match_cols(d.cfg)
    new = s.table(f"lake.staged.{d.name}").where(F.col("source_key").isin(keys)).select("source_key", *cols).toPandas()
    counts = golden_counts(s, d, new)
    stops = stop_values(new, counts, d.cfg, MAX_BLOCK)
    est = pair_estimate(new, counts, stops, d.cfg)
    if est > MAX_PAIRS and len(keys) > 1:
        # Mastered in halves, one after the other: each half sees the golden records the previous one wrote
        # (openspec/changes/match-block-limits), so a large batch is slower, never killed.
        half = len(keys) // 2
        print(f"repoio: {d.name} batch of {len(keys)} would compare ~{est} pairs; mastered in halves", flush=True)
        return master(s, d, keys[:half]) + master(s, d, keys[half:])
    fixed = _fixed(s, d, keys)
    # Only the golden records that share a used blocking key value with the batch are read (Iceberg filters the
    # files): Splink could pair the batch with no other, so memory stays bounded by the batch, not by the golden table.
    values = blocking_values(new, d.cfg, stops)
    if values:
        cond = None
        for b, vals in values.items():
            c = F.col(b).isin(vals)
            cond = c if cond is None else cond | c
        golden = s.table(f"lake.golden.{d.name}").where("status = 'Active'").where(cond).select("master_id", *cols).toPandas()
    else:
        golden = pd.DataFrame(columns=["master_id", *cols])
    golden["uid"] = "g:" + golden["master_id"]
    new["uid"] = "n:" + new["source_key"]
    to_match = new[~new["uid"].isin(fixed)]
    pairs = score(to_match, golden, d.cfg, stops) if len(to_match) else pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    return _link(s, d, keys, new, golden, fixed, pairs, stops, est, t0)


def _fixed(s: SparkSession, d: Domain, keys: list[str]) -> dict[str, str]:
    return {f"n:{r.source_key}": r.master_id for r in s.table(f"lake.golden.{d.name}_xref")
            .where(F.col("source_key").isin(keys)).collect()}


def _master_rules(s: SparkSession, d: Domain, keys: list[str], t0: float) -> list[str]:
    new, golden, stops, est, _cols = _rules_candidates(s, d, keys)
    if est > MAX_PAIRS and len(keys) > 1:
        half = len(keys) // 2
        print(f"repoio: {d.name} batch of {len(keys)} would compare ~{est} pairs; mastered in halves", flush=True)
        return master(s, d, keys[:half]) + master(s, d, keys[half:])
    fixed = _fixed(s, d, keys)
    golden = golden.copy()
    golden["uid"] = "g:" + golden["master_id"].astype(str)
    new["uid"] = "n:" + new["source_key"]
    to_match = new[~new["uid"].isin(fixed)]
    rules = d.cfg["match"]["rules"]
    types = {a["name"]: a["type"] for a in d.cfg.get("attributes") or []}
    pairs = pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    if len(to_match):
        con = duckdb_connection()
        try:
            pairs = match_rules.score_domain(to_match, golden, rules, types,
                                             d.cfg["match"]["probability_two_random_records_match"],
                                             d.cfg["match"]["review_threshold"], con, rules.get("segmentBy"), stops)
        finally:
            con.close()  # one database per batch: its memory and spill files go with it

    def untangle(assignment, decisions):  # openspec/changes/match-chains
        con = duckdb_connection()
        try:
            return chains.untangle(assignment, decisions, pd.concat([new, golden], ignore_index=True), rules, types,
                                   d.cfg["match"]["probability_two_random_records_match"], con)
        finally:
            con.close()
    return _link(s, d, keys, new, golden, fixed, pairs, stops, est, t0, " by the model's rules", untangle)


def _link(s: SparkSession, d: Domain, keys: list[str], new: pd.DataFrame, golden: pd.DataFrame, fixed: dict[str, str],
          pairs: pd.DataFrame, stops: dict[str, set], est: int, t0: float, how: str = "", untangle=None) -> list[str]:
    """Clusters the scored pairs, links each record to its golden record and recomputes the golden records touched."""
    assignment, decisions = cluster(list(new["uid"]), pairs, fixed, d.cfg)
    found = []
    if untangle is not None:
        assignment, decisions, found = untangle(assignment, decisions)
    mx, new_ids, links, t = _next_master(s, d), {}, [], now()
    for uid, target in assignment.items():
        if target.startswith("c:"):
            if target not in new_ids:
                mx += 1
                new_ids[target] = f"{d.prefix}-{mx:06d}"
            links.append((uid[2:], new_ids[target], "new", t))
        else:
            links.append((uid[2:], target[2:], "fixed" if uid in fixed else "match", t))
    if links:
        s.createDataFrame(links, "source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP") \
            .createOrReplaceTempView(f"xref_in_{d.name}")
        s.sql(f"MERGE INTO lake.golden.{d.name}_xref t USING xref_in_{d.name} s ON t.source_key = s.source_key "
              "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
    if decisions:
        rows = [(str(uuid.uuid4()), a, b, p, w, dec, d.cfg["match"]["model_version"],
                 "open" if dec == "review" else "decided", t, None, None) for a, b, p, w, dec in decisions]
        s.createDataFrame(rows, s.table(f"lake.matched.{d.name}_pairs").schema).writeTo(f"lake.matched.{d.name}_pairs").append()
        write_chains(s, d.name, [(c.id, c.pairs, c.detail()) for c in found], {(r[1], r[2]): r[0] for r in rows}, t)
    done = survive_masters(s, d, sorted({m for _, m, _, _ in links}), deactivate=set())
    left = sum(len(v) for v in stops.values())
    print(f"repoio: {d.name} mastered {len(keys)} records{how}: ~{est} pairs, {len(pairs)} scored, {left} shared values left "
          f"out, {len(golden)} golden read, {time.monotonic() - t0:.1f}s", flush=True)
    return done


def write_chains(s: SparkSession, name: str, found: list[tuple], pair_ids: dict[tuple, str], t) -> None:
    """The chains whose pairs were just sent to the stewards: (id, their (left, right) uids, detail)."""
    rows = []
    for chain_id, pairs, detail in found:
        ids = [i for a, b in pairs if (i := pair_ids.get((a, b)) or pair_ids.get((b, a)))]
        if ids:
            rows.append((chain_id, ids, detail, t))
    if rows:
        table = f"lake.matched.{name}_chains"
        s.createDataFrame(rows, s.table(table).schema).writeTo(table).append()
        print(f"repoio: {name}: {len(rows)} chains of possible duplicates sent to the stewards, not merged", flush=True)


def survive_masters(s: SparkSession, d: Domain, masters: list[str], deactivate: set[str],
                    merged: dict[str, str] | None = None) -> list[str]:
    """merged: a golden record merged into another one → that one (openspec/changes/merged-golden-records): the merged
    record keeps merged_into and its history says so; the one it joined records merged_from."""
    merged = merged or {}
    joined: dict[str, list[str]] = {}
    for a, b in merged.items():
        joined.setdefault(b, []).append(a)
    if not masters:
        return []
    xref = s.table(f"lake.golden.{d.name}_xref").where(F.col("master_id").isin(masters)).toPandas()
    staged = s.table(f"lake.staged.{d.name}").where(F.col("source_key").isin(list(xref["source_key"]))).toPandas() \
        if len(xref) else pd.DataFrame()
    old = {r["master_id"]: r for r in s.table(f"lake.golden.{d.name}").where(F.col("master_id").isin(masters))
           .toPandas().to_dict("records")}
    t, out, log, events = now(), [], [], []
    for m in masters:
        keys = set(xref[xref["master_id"] == m]["source_key"])
        sources = [dict(r, received_at=str(r["received_at"])) for r in staged[staged["source_key"].isin(keys)].to_dict("records")] \
            if len(staged) else []
        prev = old.get(m)
        if not sources and prev is None:
            continue
        status = golden_status(m in deactivate, prev.get("status") if prev is not None else None, bool(sources))
        if sources:
            g, prov = survive(sources, d.cfg, d)
        else:
            g, prov = {k: prev[k] for k in prev}, {}
        row = {**g, **d.match_keys(g), "master_id": m, "status": status, "rule_version": d.cfg["version"],
               "model_version": d.cfg["match"]["model_version"],
               "version": int(prev["version"]) + 1 if prev is not None else 1,
               "created_at": prev["created_at"] if prev is not None else t, "changed_at": t}
        row["merged_into"], marks = merge_marks(m, prev.get("merged_into") if prev is not None else None, status, merged, joined)
        diff = changes(prev, row, d)
        if prev is not None and prev.get("status") != status:
            diff.append(("status", prev.get("status"), status))
        diff += marks
        if prev is not None and not diff:
            if (same := remeasured(prev, row)) is not None:  # no version, history line or event (openspec/changes/record-rating)
                out.append(same)
            continue
        out.append(row)
        log += [(str(uuid.uuid4()), m, f, a, b, prov.get(f), d.cfg["version"], t) for f, a, b in diff]
        events.append((m, json.dumps({"entity": d.name, "masterId": m, "version": row["version"], "status": status,
                                      "changedFields": [x[0] for x in diff], "at": t.isoformat()})))
    if not out:
        return []
    _df(s, out, f"lake.golden.{d.name}").createOrReplaceTempView(f"golden_in_{d.name}")
    s.sql(f"MERGE INTO lake.golden.{d.name} t USING golden_in_{d.name} s ON t.master_id = s.master_id "
          "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
    if log:
        s.createDataFrame(log, s.table(f"lake.golden.{d.name}_change_log").schema) \
            .writeTo(f"lake.golden.{d.name}_change_log").append()
    if events:
        s.createDataFrame(events, "key STRING, value STRING").write.format("kafka") \
            .option("kafka.bootstrap.servers", KAFKA).option("topic", f"changes.{d.name}").save()
    return [r["master_id"] for r in out]
