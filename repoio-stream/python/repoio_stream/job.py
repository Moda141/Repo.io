"""The mastering job for every domain (M2 raw · M3 standardise → DQ → match → survivorship).

Per domain (config/<domain>.yaml), two streaming queries with their own checkpoints:
  1. ingest   raw.<d> topic → Iceberg raw.<d>; standardise + DQ gate → staged.<d> (or quarantine.<d>);
              accepted source keys → topic staged.<d>
  2. master   staged.<d> topic → Splink match → survivorship → golden.<d>, golden.<d>_xref, golden.<d>_change_log,
              matched.<d>_pairs; topic changes.<d>
and one timer query that applies approved change requests of every domain (steward input, highest priority) and
marks them Deployed. One writer per golden table (ADR-0020): only this job writes golden tables.
"""
from __future__ import annotations

import json
import math
import os
import copy
import threading
import time
import uuid
from datetime import datetime, timezone

import pandas as pd
from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from .domain import DOMAINS, Domain
from .dq import Gate
from . import rematch as rm
from . import rules as match_rules
from .match import blocking_values, cluster, duckdb_connection, match_cols, pair_estimate, score, stop_values
from .model import attributes, effective, extend, passes, to_record
from .model import model_domain as typed_domain
from .model import names as attribute_names
from .maintenance import calls as maintenance_calls
from .maintenance import layout_calls
from .maintenance import due as maintenance_due
from .maintenance import retain_until
from .maintenance import tables as maintained_tables
from .summary import counted as summary_counted, summary_sql
from .presence import absent_keys, golden_status
from .restage import filter_sql, stage_stamp
from .rules_spark import golden_keys
from .survivorship import changes, survive

ENV = os.environ.get
KAFKA = ENV("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
CHECKPOINTS = ENV("REPOIO_CHECKPOINTS", "/var/lib/repoio-stream/checkpoints")
FORMAT_VERSION = ENV("REPOIO_ICEBERG_FORMAT_VERSION", "3")
DB_DSN = ENV("REPOIO_DB_DSN", "")
CONFIG_DIR = ENV("REPOIO_PIPELINE_CONFIG_DIR", "/opt/repoio/config")
SYSTEM_USER = "00000000-0000-0000-0000-00000000c0de"
GOLDEN_LOCK = threading.Lock()  # the match queries and the request timer never write golden tables at once
# A raw batch and a publish never interleave: either the batch is in raw before the re-merge reads raw, or it sees the
# published model and stages itself (otherwise records landing during a publish would wait in raw until the next one)
RAW_LOCK = threading.RLock()
D: dict[str, Domain] = {}
# Per active domain, from the control plane (openspec/changes/model-driven-mastering): the published model's effective
# configuration, the deployed flows by source system, and a stamp that changes on every publish or deploy.
SETUP: dict[str, dict] = {}
PROPS = ("'format-version'='{v}', 'write.merge.mode'='merge-on-read', 'write.update.mode'='merge-on-read', "
         "'write.delete.mode'='merge-on-read'")


def now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _struct(d: Domain, col: str) -> str:
    return "ARRAY<STRUCT<" + ", ".join(f"{k}: STRING" for k in d.struct_keys(col)) + ">>"


def _value_cols(d: Domain) -> str:
    cols = [f"  {c} STRING" for c in d.scalar_cols]
    cols += [f"  {f['column']} ARRAY<STRING>" for f in d.lists]
    cols += [f"  {f['column']} {_struct(d, f['column'])}" for f in d.structs]
    return ",\n".join(cols)


def ddl(s: SparkSession, d: Domain) -> None:
    props = PROPS.format(v=FORMAT_VERSION)
    n = d.name
    for ns in ("raw", "staged", "quarantine", "matched", "golden"):
        s.sql(f"CREATE NAMESPACE IF NOT EXISTS lake.{ns}")
    # Records a replace upload left out (openspec/changes/upload-replace): current state, not history — raw keeps them
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.raw.{n}_absent (
  source_key STRING, source_system STRING, batch_id STRING, marked_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.raw.{n} (
  idempotency_key STRING, source_key STRING, source_system STRING, source_id STRING, batch_id STRING, channel STRING,
  received_at TIMESTAMP, record STRING, kafka_partition INT, kafka_offset BIGINT, loaded_at TIMESTAMP)
USING iceberg PARTITIONED BY (days(received_at)) TBLPROPERTIES ({props})""")
    counts = "".join(f", {f['column']}_count INT" for f in d.structs)
    staged = f"""source_key STRING, source_system STRING, source_id STRING, idempotency_key STRING, batch_id STRING,
  received_at TIMESTAMP,
{_value_cols(d)}{counts}, name_norm STRING, phone_key STRING, has_contact BOOLEAN, name_block STRING,
  dq_failures ARRAY<STRING>, quality_score DOUBLE, staged_at TIMESTAMP"""
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.staged.{n} ({staged}) USING iceberg TBLPROPERTIES ({props})")
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.quarantine.{n} ({staged}, status STRING, resolved_at TIMESTAMP, "
          f"resolved_by STRING) USING iceberg TBLPROPERTIES ({props})")
    # what decided the row (openspec/changes/stream-restart): a reprocess leaves a row with the same stamp alone
    for table in (f"lake.staged.{n}", f"lake.quarantine.{n}"):
        if "stage_stamp" not in {f.name for f in s.table(table).schema.fields}:
            s.sql(f"ALTER TABLE {table} ADD COLUMNS (stage_stamp STRING)")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.matched.{n}_pairs (
  pair_id STRING, left_uid STRING, right_uid STRING, match_probability DOUBLE, match_weight DOUBLE, decision STRING,
  model_version STRING, status STRING, created_at TIMESTAMP, decided_at TIMESTAMP, decided_by STRING)
USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n} (
  master_id STRING,
{_value_cols(d)},
  source_keys ARRAY<STRING>, quality_score DOUBLE, status STRING, name_norm STRING, phone_key STRING,
  name_block STRING, rule_version STRING, model_version STRING, version BIGINT, created_at TIMESTAMP,
  changed_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n}_xref (
  source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n}_summary (
  kind STRING, k STRING, n BIGINT, v DOUBLE, at TIMESTAMP, built_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n}_change_log (
  change_id STRING, master_id STRING, field STRING, old_value STRING, new_value STRING, source_key STRING,
  rule_version STRING, changed_at TIMESTAMP) USING iceberg PARTITIONED BY (days(changed_at)) TBLPROPERTIES ({props})""")


def _df(s: SparkSession, rows: list[dict], table: str) -> DataFrame:
    schema = s.table(table).schema
    pdf = pd.DataFrame(rows)
    for f in schema.fields:
        if f.name not in pdf:
            pdf[f.name] = None
    return s.createDataFrame(pdf[[f.name for f in schema.fields]], schema)


# ---------------------------------------------------------------- query 1: raw + standardise + DQ
def setup(name: str) -> dict | None:
    """The domain's published model and deployed flows, or None: then records stay in raw."""
    st = SETUP.get(name)
    return st if st and st.get("cfg") else None


def _gate(st: dict) -> Gate:
    if st.get("gate") is None:
        st["gate"] = Gate(st["cfg"])
    return st["gate"]


def model_domain(d: Domain, st: dict) -> Domain:
    """The domain with the model's configuration and attribute types (the tables keep every column ever added)."""
    return typed_domain(d, st["cfg"], st["cfg"]["attributes"])


def evolve(s: SparkSession, d: Domain) -> list[str]:
    """Adds the columns of new attributes to the staged, quarantine and golden tables (Iceberg schema evolution: a
    metadata change). Columns are never dropped (openspec/changes/repository-attributes, rule 7)."""
    added = []
    for table in (f"lake.staged.{d.name}", f"lake.quarantine.{d.name}", f"lake.golden.{d.name}"):
        have = {f.name for f in s.table(table).schema.fields}
        missing = [c for c in d.scalar_cols if c not in have]
        if missing:
            s.sql(f"ALTER TABLE {table} ADD COLUMNS ({', '.join(f'{c} STRING' for c in missing)})")
            added += [f"{table}.{c}" for c in missing]
    return added


def restrict(d: Domain, values: dict) -> dict:
    """Only the model's attributes reach golden records, whatever a request carries."""
    keep = set(d.cfg.get("model_columns") or [])
    for f in d.scalars:
        if f["column"] not in keep:
            values[f["column"]] = None
    for f in d.lists:
        if f["column"] not in keep:
            values[f["column"]] = []
    for f in d.structs:  # repeating groups are not in models yet (openspec/changes/model-driven-mastering, Out)
        values[f["column"]], values[f["column"] + "_count"] = [], 0
    return values


def stage(s: SparkSession, d: Domain, st: dict, items: list[tuple[dict, datetime]], loaded: datetime) -> int:
    """Raw records (source field names) → the model's record → standardise → DQ gate → staged or quarantine.
    Returns how many were staged; their keys go to staged.<d> for matching."""
    md, recs = model_domain(d, st), []
    for m, received in items:
        flow = st["flows"].get(m["sourceSystem"])
        if not flow or not passes(m["record"], flow.get("filters")):
            continue  # no flow for the source, or the flow's filters leave the record out (p1-trial)
        rec = to_record(d, m["record"], flow["mapping"], st["attributes"])
        out = md.standardise(rec)
        out.update(source_key=m["sourceKey"], source_system=m["sourceSystem"], source_id=m["sourceId"],
                   idempotency_key=m["idempotencyKey"], batch_id=m["batchId"], received_at=received, staged_at=loaded,
                   stage_stamp=(st.get("stage_stamps") or {}).get(m["sourceSystem"]))
        recs.append(out)
    if not recs:
        return 0
    df = _gate(st).run(pd.DataFrame(recs))
    held, passed = df[df["dq_hold"]], df[~df["dq_hold"]]
    if len(held):
        hk = list(held["source_key"])
        s.sql(f"DELETE FROM lake.quarantine.{d.name} WHERE status = 'open' AND source_key IN ({_in(hk)})")
        _df(s, held.assign(status="open").to_dict("records"), f"lake.quarantine.{d.name}") \
            .writeTo(f"lake.quarantine.{d.name}").append()
    if len(passed):
        sdf = _df(s, passed.to_dict("records"), f"lake.staged.{d.name}")
        sdf.createOrReplaceTempView(f"staged_in_{d.name}")
        s.sql(f"MERGE INTO lake.staged.{d.name} t USING staged_in_{d.name} s ON t.source_key = s.source_key "
              "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
        sdf.select(F.col("source_key").alias("key"), F.col("source_key").alias("value")).write.format("kafka") \
            .option("kafka.bootstrap.servers", KAFKA).option("topic", f"staged.{d.name}").save()
    return len(passed)


def _sql_lit(v: str) -> str:
    return "'" + str(v).replace("\\", "\\\\").replace("'", "\\'") + "'"


def _in(keys: list[str]) -> str:
    return ", ".join("'" + k.replace("'", "''") + "'" for k in keys) or "''"


def mark_absent(s: SparkSession, d: Domain, st: dict | None, mk: dict, loaded: datetime) -> int:
    """A replace upload: the source's other records stop contributing; raw keeps them, golden records left with no
    source become Absent. Returns how many keys were marked."""
    src = mk["sourceSystem"]
    seen = {r.source_key for r in s.table(f"lake.raw.{d.name}").where(F.col("source_system") == src)
            .select("source_key").distinct().collect()}
    gone = absent_keys(seen, src, mk.get("presentIds") or [])
    if not gone:
        return 0
    s.createDataFrame([(k, src, mk["batchId"], loaded) for k in gone], s.table(f"lake.raw.{d.name}_absent").schema) \
        .createOrReplaceTempView(f"absent_in_{d.name}")
    s.sql(f"MERGE INTO lake.raw.{d.name}_absent t USING absent_in_{d.name} s ON t.source_key = s.source_key "
          "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
    if st is None:
        return len(gone)  # nothing mastered yet; reprocess() skips them once a model is published
    masters = sorted({r.master_id for r in s.table(f"lake.golden.{d.name}_xref").where(F.col("source_key").isin(gone))
                      .select("master_id").distinct().collect()})
    s.sql(f"DELETE FROM lake.staged.{d.name} WHERE source_key IN ({_in(gone)})")
    if masters:
        with GOLDEN_LOCK:
            survive_masters(s, model_domain(d, st), masters, deactivate=set())
    return len(gone)


def ingest(d: Domain):
    def run(batch: DataFrame, _batch_id: int) -> None:
        s = batch.sparkSession
        rows = batch.selectExpr("CAST(value AS STRING) AS v", "partition", "offset").collect()
        if not rows:
            return
        loaded, raw, latest, markers = now(), [], {}, []
        for r in rows:
            m = json.loads(r.v)
            if m.get("type") == "replace":
                markers.append(m)
                continue
            received = datetime.fromisoformat(m["receivedAt"].replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
            raw.append((m["idempotencyKey"], m["sourceKey"], m["sourceSystem"], m["sourceId"], m["batchId"], m["channel"],
                        received, json.dumps(m["record"], ensure_ascii=False), int(r.partition), int(r.offset), loaded))
            latest[m["sourceKey"]] = (m, received)
        with RAW_LOCK:
            if raw:
                s.createDataFrame(raw, s.table(f"lake.raw.{d.name}").schema).createOrReplaceTempView(f"raw_in_{d.name}")
                s.sql(f"MERGE INTO lake.raw.{d.name} t USING raw_in_{d.name} s ON t.idempotency_key = s.idempotency_key "
                      "WHEN NOT MATCHED THEN INSERT *")
                # a record that comes back is no longer absent; it is staged again below (its staged row was removed)
                s.sql(f"DELETE FROM lake.raw.{d.name}_absent WHERE source_key IN ({_in(list(latest))})")
            st = setup(d.name)
            for mk in markers:
                mark_absent(s, d, st, mk, loaded)
            if st is None or not latest:  # no published model yet: the records wait in raw
                return
            existing = {r.source_key: r.idempotency_key for r in s.table(f"lake.staged.{d.name}")
                        .select("source_key", "idempotency_key").where(F.col("source_key").isin(list(latest))).collect()}
            stage(s, d, st, [v for k, v in latest.items() if existing.get(k) != v[0]["idempotencyKey"]], loaded)
    return run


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


MAX_BLOCK = int(ENV("REPOIO_MATCH_MAX_BLOCK", "500"))
MAX_PAIRS = int(ENV("REPOIO_MATCH_MAX_PAIRS", "2000000"))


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
    return _link(s, d, keys, new, golden, fixed, pairs, stops, est, t0, " by the model's rules")


def _link(s: SparkSession, d: Domain, keys: list[str], new: pd.DataFrame, golden: pd.DataFrame, fixed: dict[str, str],
          pairs: pd.DataFrame, stops: dict[str, set], est: int, t0: float, how: str = "") -> list[str]:
    """Clusters the scored pairs, links each record to its golden record and recomputes the golden records touched."""
    assignment, decisions = cluster(list(new["uid"]), pairs, fixed, d.cfg)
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
        s.createDataFrame([(str(uuid.uuid4()), a, b, p, w, dec, d.cfg["match"]["model_version"],
                            "open" if dec == "review" else "decided", t, None, None) for a, b, p, w, dec in decisions],
                          s.table(f"lake.matched.{d.name}_pairs").schema).writeTo(f"lake.matched.{d.name}_pairs").append()
    done = survive_masters(s, d, sorted({m for _, m, _, _ in links}), deactivate=set())
    left = sum(len(v) for v in stops.values())
    print(f"repoio: {d.name} mastered {len(keys)} records{how}: ~{est} pairs, {len(pairs)} scored, {left} shared values left "
          f"out, {len(golden)} golden read, {time.monotonic() - t0:.1f}s", flush=True)
    return done


def survive_masters(s: SparkSession, d: Domain, masters: list[str], deactivate: set[str]) -> list[str]:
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
        diff = changes(prev, row, d)
        if prev is not None and prev.get("status") != status:
            diff.append(("status", prev.get("status"), status))
        if prev is not None and not diff:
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
    s.createDataFrame(events, "key STRING, value STRING").write.format("kafka") \
        .option("kafka.bootstrap.servers", KAFKA).option("topic", f"changes.{d.name}").save()
    return [r["master_id"] for r in out]


# ---------------------------------------------------------------- timer: approved change requests
def apply_requests(batch: DataFrame, _batch_id: int) -> None:
    if not DB_DSN:
        return
    import psycopg
    s = batch.sparkSession
    with psycopg.connect(DB_DSN) as conn:
        crs = conn.execute("SELECT id, cr_number, domain, type, master_id, payload::text, version FROM change_request "
                           "WHERE state = 'Approved' AND domain = ANY(%s) ORDER BY updated_at LIMIT 200",
                           (list(D),)).fetchall()
        by_domain: dict[str, list] = {}
        for cr in crs:
            by_domain.setdefault(cr[2], []).append(cr)
        for name, items in by_domain.items():
            if setup(name) is None:  # applied once the domain has a published model
                continue
            d, t = model_domain(D[name], setup(name)), now()
            with GOLDEN_LOCK:
                mx = _next_master(s, d)
                staged, links, deactivate, done_map = [], [], set(), {}
                for cr_id, nr, _dom, typ, master_id, payload, version in items:
                    key = f"steward:{nr}"
                    if typ == "Create":
                        mx += 1
                        master_id = f"{d.prefix}-{mx:06d}"
                    if typ in ("Create", "Change"):
                        values = restrict(d, d.standardise(json.loads(payload)))
                        if typ == "Change":  # only the changed fields are steward values; the rest stays empty
                            given = set(json.loads(payload))
                            values = {c: (values.get(c) if f.get("json") in given or f.get("parent") in given else
                                          ([] if c in d.union_cols else None))
                                      for c, f in [(x["column"], x) for x in d.scalars + d.lists + d.structs]} | \
                                     {k: values[k] for k in d.derived_cols if k in values}
                        staged.append({**values, "source_key": key, "source_system": "steward", "source_id": nr,
                                       "idempotency_key": key, "received_at": t, "dq_failures": [], "staged_at": t})
                        links.append((key, master_id, "steward", t))
                    else:
                        deactivate.add(master_id)
                    done_map[cr_id] = (master_id, version)
                if staged:
                    _df(s, staged, f"lake.staged.{name}").createOrReplaceTempView(f"staged_cr_{name}")
                    s.sql(f"MERGE INTO lake.staged.{name} t USING staged_cr_{name} s ON t.source_key = s.source_key "
                          "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
                if links:
                    s.createDataFrame(links, "source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP") \
                        .createOrReplaceTempView(f"xref_cr_{name}")
                    s.sql(f"MERGE INTO lake.golden.{name}_xref t USING xref_cr_{name} s ON t.source_key = s.source_key "
                          "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
                known = {r.master_id for r in s.table(f"lake.golden.{name}").select("master_id").collect()}
                targets = sorted({m for m, _ in done_map.values()} & (known | {l[1] for l in links}))
                survive_masters(s, d, targets, deactivate)
                known = {r.master_id for r in s.table(f"lake.golden.{name}").select("master_id").collect()}
            for cr_id, (master_id, version) in done_map.items():
                if master_id in known and conn.execute(
                        "UPDATE change_request SET state = 'Deployed', master_id = coalesce(master_id, %s), version = version + 1, "
                        "updated_at = now() WHERE id = %s AND state = 'Approved' AND version = %s",
                        (master_id, cr_id, version)).rowcount:
                    conn.execute("INSERT INTO change_request_event (change_request_id, actor_id, from_state, to_state, comment) "
                                 "VALUES (%s, %s, 'Approved', 'Deployed', %s)", (cr_id, SYSTEM_USER, f"Applied to {master_id}"))
            conn.commit()


# ---------------------------------------------------------------- timer: steward decisions (pairs, quarantine)
def _master_of(s: SparkSession, d: Domain, uid: str) -> str | None:
    if uid.startswith("g:"):
        return uid[2:]
    rows = s.table(f"lake.golden.{d.name}_xref").where(F.col("source_key") == uid[2:]).select("master_id").collect()
    return rows[0].master_id if rows else None


def apply_steward_actions(batch: DataFrame, _batch_id: int) -> None:
    """Decisions stewards recorded in the control plane (steward_action): confirm or reject a possible duplicate pair,
    release or discard a quarantined record. This job is the one writer of the golden tables (ADR-0020)."""
    if not DB_DSN:
        return
    import psycopg
    s = batch.sparkSession
    with psycopg.connect(DB_DSN) as conn:
        acts = conn.execute("SELECT a.id, a.domain, a.kind, a.target, a.action, coalesce(a.comment, ''), u.username FROM steward_action a "
                            "JOIN app_user u ON u.id = a.actor_id WHERE a.applied_at IS NULL AND a.domain = ANY(%s) ORDER BY a.at LIMIT 100",
                            (list(D),)).fetchall()
        for act_id, name, kind, target_raw, action, _comment, who_raw in acts:
            if setup(name) is None:
                continue
            d, t, outcome = model_domain(D[name], setup(name)), now(), action
            target, who = target_raw.replace("'", "''"), who_raw.replace("'", "''")  # SQL string literals
            try:
                with GOLDEN_LOCK:
                    if kind == "pair":
                        p = s.table(f"lake.matched.{name}_pairs").where(F.col("pair_id") == target_raw).collect()
                        if not p or p[0].status != "open":
                            outcome = "skipped: pair not open"
                        elif action == "reject":
                            s.sql(f"UPDATE lake.matched.{name}_pairs SET status = 'rejected', decided_at = current_timestamp(), "
                                  f"decided_by = '{who}' WHERE pair_id = '{target}'")
                            outcome = "kept apart"
                        else:
                            a, b = _master_of(s, d, p[0].left_uid), _master_of(s, d, p[0].right_uid)
                            survivor = b if p[0].right_uid.startswith("g:") else a if p[0].left_uid.startswith("g:") else min(a or "", b or "")
                            other = a if survivor == b else b
                            if not a or not b:
                                outcome = "skipped: a record of the pair has no master"
                            elif a != b:
                                # every source record of the other master now belongs to the survivor; the other is deactivated
                                s.sql(f"MERGE INTO lake.golden.{name}_xref t USING (SELECT source_key, '{survivor}' AS master_id, 'steward' AS method, "
                                      f"current_timestamp() AS linked_at FROM lake.golden.{name}_xref WHERE master_id = '{other}') x "
                                      "ON t.source_key = x.source_key WHEN MATCHED THEN UPDATE SET *")
                                survive_masters(s, d, [survivor, other], deactivate={other})
                                outcome = f"merged {other} into {survivor}"
                            else:
                                outcome = f"already one record ({survivor})"
                            s.sql(f"UPDATE lake.matched.{name}_pairs SET status = 'confirmed', decided_at = current_timestamp(), "
                                  f"decided_by = '{who}' WHERE pair_id = '{target}'")
                    else:
                        q = s.table(f"lake.quarantine.{name}").where((F.col("source_key") == target_raw) & (F.col("status") == "open"))
                        if q.count() == 0:
                            outcome = "skipped: not held"
                        else:
                            if action == "release":
                                # accepted as it is: into staged, then the match query masters it like any new source record
                                cols = [f.name for f in s.table(f"lake.staged.{name}").schema.fields]
                                q.select(*cols).createOrReplaceTempView(f"released_{name}")
                                s.sql(f"MERGE INTO lake.staged.{name} t USING released_{name} r ON t.source_key = r.source_key "
                                      "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
                                s.createDataFrame([(target_raw, target_raw)], "key STRING, value STRING").write.format("kafka") \
                                    .option("kafka.bootstrap.servers", KAFKA).option("topic", f"staged.{name}").save()
                            status = "released" if action == "release" else "discarded"
                            s.sql(f"UPDATE lake.quarantine.{name} SET status = '{status}', resolved_at = current_timestamp(), "
                                  f"resolved_by = '{who}' WHERE source_key = '{target}' AND status = 'open'")
                            outcome = status
            except Exception as e:  # noqa: BLE001 - recorded on the decision, retried by nobody: a steward decides again
                outcome = f"failed: {str(e)[:200]}"
            conn.execute("UPDATE steward_action SET applied_at = %s, outcome = %s WHERE id = %s", (t, outcome, act_id))
            conn.commit()


# ---------------------------------------------------------------- control plane: repositories, models, flows
def read_setup() -> dict[str, dict]:
    """Domains with a repository or with an ingest run (raw lands without a repository, openspec/changes/
    raw-before-repository), and for those with a published model its configuration and deployed flows."""
    import psycopg
    out: dict[str, dict] = {}
    with psycopg.connect(DB_DSN) as conn:
        for (dom,) in conn.execute("SELECT domain FROM repository WHERE status <> 'archived' "
                                   "UNION SELECT domain FROM ingest_batch").fetchall():
            out[dom] = {"cfg": None, "flows": {}, "stamp": None}
        rows = conn.execute(
            "SELECT r.domain, m.name, m.version, m.attributes, m.required, m.comparisons, m.auto_merge, m.review, "
            "m.source_priority, m.published_at, m.match_rules, m.match_weights FROM repository r JOIN data_model m ON m.id = r.model_id "
            "WHERE m.status = 'published' AND r.status = 'active'").fetchall()
        for dom, mname, ver, attrs, req, cmp_, auto, rev, prio, pub, rules, weights in rows:
            out[dom]["model"] = {"name": mname, "version": ver, "attributes": attrs, "required": req, "comparisons": cmp_,
                                 "autoMerge": auto, "review": rev, "sourcePriority": prio, "match": rules or {},
                                 "weights": weights or {}}
            out[dom]["stamp"] = [str(pub)]
        for dom, src, key, mapping, filters, dep in conn.execute(
                "SELECT f.domain, f.source_system, f.key_field, f.mapping, f.filters, f.deployed_at FROM sync_flow f "
                "JOIN repository r ON r.id = f.repository_id WHERE f.status = 'deployed' AND r.model_id IS NOT NULL "
                "ORDER BY f.source_system").fetchall():
            if dom in out and out[dom].get("model"):
                out[dom]["flows"][src] = {"key": key, "mapping": mapping, "filters": filters or []}
                out[dom]["stamp"].append(f"{src}:{dep}:{json.dumps(filters or [], sort_keys=True)}")
    return out


def reprocess(s: SparkSession, d: Domain, st: dict) -> int:
    """After a publish, a deploy or a restart: the source records in raw are merged again with the model and mappings,
    except those already staged or held from the same raw version with the same stamp (openspec/changes/stream-restart:
    a restart with the same model and flows stages nothing). The flow filters run first in Spark."""
    sources = list(st["flows"])
    if not sources:
        return 0
    n_ = d.name
    stamps = st.get("stage_stamps") or {}
    stamp_of = "CASE source_system " + " ".join(f"WHEN {_sql_lit(k)} THEN {_sql_lit(v)}" for k, v in stamps.items()) + " END"
    taken = " OR ".join(f"(source_system = {_sql_lit(src)} AND {filter_sql(flow.get('filters'))})"
                        for src, flow in st["flows"].items())
    s.sql(f"REFRESH TABLE lake.raw.{n_}")  # the latest snapshot, not the catalog's cached one
    latest = s.sql(f"""SELECT l.* FROM (
  SELECT *, {stamp_of} AS want_stamp FROM (SELECT *, row_number() OVER (PARTITION BY source_key ORDER BY received_at DESC,
    kafka_offset DESC) AS rn FROM lake.raw.{n_} WHERE source_system IN ({_in(sources)})
    AND source_key NOT IN (SELECT source_key FROM lake.raw.{n_}_absent)) WHERE rn = 1 AND ({taken})) l
LEFT ANTI JOIN (
  SELECT source_key, idempotency_key, stage_stamp FROM lake.staged.{n_}
  UNION ALL SELECT source_key, idempotency_key, stage_stamp FROM lake.quarantine.{n_} WHERE status = 'open') e
ON l.source_key = e.source_key AND l.idempotency_key = e.idempotency_key AND e.stage_stamp = l.want_stamp""")
    loaded, n, chunk = now(), 0, []
    for r in latest.toLocalIterator():
        m = {"sourceKey": r.source_key, "sourceSystem": r.source_system, "sourceId": r.source_id,
             "idempotencyKey": r.idempotency_key, "batchId": r.batch_id, "record": json.loads(r.record)}
        chunk.append((m, r.received_at))
        if len(chunk) >= 20000:
            n += stage(s, d, st, chunk, loaded)
            chunk = []
    return n + (stage(s, d, st, chunk, loaded) if chunk else 0)


def _count(s: SparkSession, table: str, meta: str) -> int:
    return s.sql(f"SELECT count(*) AS n FROM lake.{table}.{meta}").collect()[0].n


def _prop(s: SparkSession, table: str, key: str) -> str | None:
    rows = [r for r in s.sql(f"SHOW TBLPROPERTIES lake.{table}").collect() if r[0] == key]
    return rows[0][1] if rows else None


def maintain(s: SparkSession, name: str) -> None:
    """Compacts the domain's tables and expires old snapshots (openspec/changes/table-maintenance), holding both locks
    so no micro-batch commits meanwhile (the same order as a reprocess: raw, then golden)."""
    min_files = int(ENV("REPOIO_MAINTENANCE_MIN_FILES", "20"))
    until = retain_until(now(), float(ENV("REPOIO_SNAPSHOT_RETAIN_HOURS", "24")))
    with RAW_LOCK, GOLDEN_LOCK:
        for t in maintained_tables(name):
            try:
                f0, s0 = _count(s, t, "files"), _count(s, t, "snapshots")
                laid = layout_calls(t, _prop(s, t, "repoio.layout"))
                if laid:  # once per table: sorted for its lookups, small files, bloom filters (console-read-path)
                    t1 = time.monotonic()
                    for sql in laid:
                        s.sql(sql).collect()
                    print(f"repoio: maintenance {t} laid out for lookups in {time.monotonic() - t1:.0f}s", flush=True)
                    f0 = _count(s, t, "files")
                for sql in maintenance_calls(t, f0, min_files, until):
                    s.sql(sql).collect()
                f1, s1 = _count(s, t, "files"), _count(s, t, "snapshots")
                print(f"repoio: maintenance {t} files {f0}->{f1} snapshots {s0}->{s1}", flush=True)
            except Exception as e:  # noqa: BLE001 - a table that fails is skipped; the next run tries again
                lines = [x.strip() for x in str(e).splitlines() if x.strip()]
                why = next((x for x in lines if "Exception" in x), lines[0] if lines else type(e).__name__)
                print(f"repoio: maintenance {t} skipped: {why[:300]}", flush=True)


def supervise(s: SparkSession, names: list[str], trigger: str) -> None:
    """Starts a domain's queries once it has a repository or an ingest run, and re-merges raw when its model or flows
    change. Without a published model the records stay in raw."""
    started: set[str] = set()
    t0, last_maint = time.monotonic(), None
    every = float(ENV("REPOIO_MAINTENANCE_MINUTES", "60"))
    first = float(ENV("REPOIO_MAINTENANCE_FIRST_MINUTES", "5"))
    while True:
        try:
            fresh = read_setup() if DB_DSN else {}
        except Exception as e:  # noqa: BLE001 - the control plane may be starting; try again next round
            print(f"repoio: control plane not readable yet: {e}", flush=True)
            fresh = None
        for name in (fresh or {}):
            if name not in names:
                continue
            new = fresh[name]
            if name not in started:
                d = D[name] = Domain.load(name, CONFIG_DIR)
                ddl(s, d)
                kafka = lambda topic: (s.readStream.format("kafka").option("kafka.bootstrap.servers", KAFKA)  # noqa: E731
                                       .option("subscribe", topic).option("startingOffsets", "earliest")
                                       .option("maxOffsetsPerTrigger", ENV("REPOIO_MAX_OFFSETS", "20000"))
                                       .option("failOnDataLoss", "false").load())
                kafka(f"raw.{name}").writeStream.foreachBatch(ingest(d)).queryName(f"ingest-{name}") \
                    .option("checkpointLocation", f"{CHECKPOINTS}/{name}/ingest").trigger(processingTime=trigger).start()
                kafka(f"staged.{name}").writeStream.foreachBatch(master_query(d)).queryName(f"master-{name}") \
                    .option("checkpointLocation", f"{CHECKPOINTS}/{name}/master").trigger(processingTime=trigger).start()
                started.add(name)
                print(f"repoio: {name} has a repository or a source; its queries started", flush=True)
            old = SETUP.get(name) or {}
            if new.get("model") and new.get("stamp") != old.get("stamp"):
                extend(D[name], attributes(D[name], new["model"]))
                with GOLDEN_LOCK:  # after a restart too: the columns of the model's attributes exist before staging
                    added = evolve(s, D[name])
                if added:
                    print(f"repoio: {name} tables gained columns {', '.join(added)}", flush=True)
                new["cfg"] = effective(D[name], new["model"])
                new["attributes"] = attribute_names(new["cfg"]["attributes"])
            if new.get("cfg"):
                new["stage_stamps"] = {src: stage_stamp(new["cfg"], f.get("mapping")) for src, f in new["flows"].items()}
            if new.get("stamp") != old.get("stamp"):
                with RAW_LOCK:
                    SETUP[name] = new
                    n = None
                    if new.get("cfg"):
                        with GOLDEN_LOCK:
                            n = reprocess(s, D[name], new)
                if n is not None:
                    print(f"repoio: {name} model or flows changed; {n} raw records merged again", flush=True)
        if started and maintenance_due(last_maint, time.monotonic(), t0, every, first):
            for name in sorted(started):
                maintain(s, name)
            last_maint = time.monotonic()
        s.streams.awaitAnyTermination(timeout=20)


# ---------------------------------------------------------------- re-match (openspec/changes/rematch-with-model)
REMATCH_BATCH = int(ENV("REPOIO_REMATCH_BATCH", "20000"))
REMATCH_ACTIVE = ("running", "applying", "cancel_requested")


def _db():
    import psycopg
    return psycopg.connect(DB_DSN, autocommit=True)


def _run_status(run_id) -> str:
    with _db() as c:
        return c.execute("SELECT status FROM rematch_run WHERE id = %s", (run_id,)).fetchone()[0]


def _model_row(model_id) -> dict:
    with _db() as c:
        mname, ver, attrs, req, cmp_, auto, rev, prio, rules, weights = c.execute(
            "SELECT name, version, attributes, required, comparisons, auto_merge, review, source_priority, match_rules, "
            "match_weights FROM data_model WHERE id = %s", (model_id,)).fetchone()
    return {"name": mname, "version": ver, "attributes": attrs, "required": req, "comparisons": cmp_, "autoMerge": auto,
            "review": rev, "sourcePriority": prio, "match": rules or {}, "weights": weights or {}}


def _version_domain(name: str, model: dict) -> Domain:
    """The domain as a model version types it, the live one untouched (a draft may add attributes)."""
    d = copy.deepcopy(D[name])
    extend(d, attributes(d, model))
    cfg = effective(d, model)
    return typed_domain(d, cfg, cfg["attributes"])


def _shadow_tables(s: SparkSession, n: str, fresh: bool) -> None:
    props = PROPS.format(v=FORMAT_VERSION)
    s.sql("CREATE NAMESPACE IF NOT EXISTS lake.rematch")
    if fresh:
        _drop_shadow(s, n)
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.rematch.{n}_xref (source_key STRING, cluster_id STRING, segment STRING) "
          f"USING iceberg TBLPROPERTIES ({props})")
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.rematch.{n}_pairs (left_uid STRING, right_uid STRING, match_probability DOUBLE, "
          f"match_weight DOUBLE, decision STRING) USING iceberg TBLPROPERTIES ({props})")


def _drop_shadow(s: SparkSession, n: str) -> None:
    for t in ("xref", "pairs"):
        # no PURGE: Spark would sign the file deletes after the catalog dropped the table, and the REST signer refuses;
        # the catalog removes a dropped table's files itself
        s.sql(f"DROP TABLE IF EXISTS lake.rematch.{n}_{t}")


def _segments(staged: DataFrame, seg_col: str | None) -> dict[str, str]:
    col = F.col(f"`{seg_col}`").cast("string") if seg_col and seg_col in staged.columns else F.lit("")
    return {r.source_key: ("" if r.seg is None or not str(r.seg).strip() else str(r.seg))
            for r in staged.select("source_key", col.alias("seg")).collect()}


REMATCH_IN_MEMORY = int(ENV("REPOIO_REMATCH_IN_MEMORY", "2000000"))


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
    pairs = pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    if len(new):
        con = duckdb_connection()
        try:
            pairs = match_rules.score_domain(new, golden, rules, types, d.cfg["match"]["probability_two_random_records_match"],
                                             d.cfg["match"]["review_threshold"], con, rules.get("segmentBy"), stops)
        finally:
            con.close()
    pairs = rm.to_clusters(rm.drop_rejected(pairs, st["rejected"], st["live"]), st["cluster_of"])
    assignment, decisions = cluster(list(new["uid"]), pairs, {}, d.cfg)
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
    kept = [(a, b, p, w, dec) for a, b, p, w, dec in decisions if dec != "distinct"]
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
    summary["leftOut"], summary["seconds"] = st["left_out"], round(time.monotonic() - t0)
    with _db() as c:
        c.execute("UPDATE rematch_run SET status = 'done', finished_at = now(), expires_at = now() + interval '7 days', "
                  "summary = %s::jsonb WHERE id = %s", (json.dumps(summary), run_id))
    t = summary["total"]
    print(f"repoio: {name} re-match preview: {t['before']} golden records -> {t['after']}, {t['move']} records move, "
          f"{t['retire']} retire, {summary['seconds']}s", flush=True)


def rematch_apply(s: SparkSession, name: str, run_id, model_id) -> None:
    with _db() as c:
        published = c.execute("SELECT 1 FROM repository WHERE model_id = %s AND status = 'active'", (model_id,)).fetchone()
        if not published or not setup(name):
            raise ValueError("the previewed model version is not the published one")
        c.execute("UPDATE rematch_run SET status = 'applying' WHERE id = %s", (run_id,))
    d = model_domain(D[name], setup(name))
    shadow = {r.source_key: r.cluster_id for r in s.table(f"lake.rematch.{name}_xref").collect()}
    segment = {r.source_key: r.segment for r in s.table(f"lake.rematch.{name}_xref").select("source_key", "segment").collect()}
    with GOLDEN_LOCK:
        live = {r.source_key: r.master_id for r in s.table(f"lake.golden.{name}_xref").collect()}
        order = {r.master_id: str(r.created_at) for r in s.table(f"lake.golden.{name}").select("master_id", "created_at").collect()}
        target, summary = rm.plan(shadow, live, order, segment)
        mx, fresh, t = _next_master(s, d), {}, now()
        for sk, m in list(target.items()):
            if m.startswith(rm.NEW):
                if m not in fresh:
                    mx += 1
                    fresh[m] = f"{d.prefix}-{mx:06d}"
                target[sk] = fresh[m]
        links = [(sk, m, "rematch", t) for sk, m in target.items() if live.get(sk) != m]
        if links:
            s.createDataFrame(links, "source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP") \
                .createOrReplaceTempView(f"xref_rm_{name}")
            s.sql(f"MERGE INTO lake.golden.{name}_xref t USING xref_rm_{name} s ON t.source_key = s.source_key "
                  "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
        before = {live[sk] for sk in shadow if sk in live}
        retire = before - set(target.values())
        touched = sorted({live[sk] for sk, _, _, _ in links if sk in live} | {m for _, m, _, _ in links})
        for i in range(0, len(touched), 2000):
            chunk = touched[i:i + 2000]
            survive_masters(s, d, chunk, deactivate=retire & set(chunk))
        # a retired golden record names where its records went
        went: dict[str, set] = {}
        for sk, m, _, _ in links:
            if live.get(sk) in retire:
                went.setdefault(live[sk], set()).add(m)
        if went:
            s.createDataFrame([(str(uuid.uuid4()), m, "records_moved_to", None, ", ".join(sorted(to)), None, d.cfg["version"], t)
                               for m, to in went.items()], s.table(f"lake.golden.{name}_change_log").schema) \
                .writeTo(f"lake.golden.{name}_change_log").append()
        # the old configuration's open review pairs give way to the preview's, in live identifiers
        s.sql(f"UPDATE lake.matched.{name}_pairs SET status = 'superseded', decided_at = current_timestamp() WHERE status = 'open'")
        to_master = {c: target[sk] for sk, c in shadow.items()}
        live_uid = lambda u: "g:" + to_master[u[2:]] if u.startswith("g:") and u[2:] in to_master else u  # noqa: E731
        review = [(str(uuid.uuid4()), live_uid(r.left_uid), live_uid(r.right_uid), r.match_probability, r.match_weight, "review",
                   d.cfg["match"]["model_version"], "open", t, None, None)
                  for r in s.table(f"lake.rematch.{name}_pairs").where("decision = 'review'").collect()]
        review = [r for r in review if r[1] != r[2]]
        if review:
            s.createDataFrame(review, s.table(f"lake.matched.{name}_pairs").schema).writeTo(f"lake.matched.{name}_pairs").append()
    _drop_shadow(s, name)
    applied = dict(summary["total"], applied=len(links))
    with _db() as c:
        c.execute("UPDATE rematch_run SET status = 'applied', applied_at = now(), "
                  "summary = jsonb_set(coalesce(summary, '{}'::jsonb), '{applied}', %s::jsonb) WHERE id = %s",
                  (json.dumps(applied), run_id))
    print(f"repoio: {name} re-match applied: {len(links)} records moved, {len(retire)} golden records retired", flush=True)


# ---------------------------------------------------------------- training (openspec/changes/match-training)
TRAIN_RECORDS = int(ENV("REPOIO_TRAIN_RECORDS", "300000"))


def _labelled(s: SparkSession, name: str, cols: list[str], limit: int = 2000) -> list[tuple[dict, dict, bool]]:
    """The pairs stewards decided, as (left record, right record, confirmed); a golden side is one of its records."""
    pairs = s.table(f"lake.matched.{name}_pairs").where("status IN ('confirmed', 'rejected')") \
        .select("left_uid", "right_uid", "status").limit(limit).collect()
    if not pairs:
        return []
    masters = {u[2:] for p in pairs for u in (p.left_uid, p.right_uid) if u.startswith("g:")}
    first: dict[str, str] = {}
    if masters:
        for r in s.table(f"lake.golden.{name}_xref").where(F.col("master_id").isin(sorted(masters))) \
                .select("master_id", "source_key").orderBy("source_key").collect():
            first.setdefault(r.master_id, r.source_key)
    sk = lambda u: first.get(u[2:]) if u.startswith("g:") else u[2:]  # noqa: E731
    keys = sorted({k for p in pairs for k in (sk(p.left_uid), sk(p.right_uid)) if k})
    rec = {r["source_key"]: r for r in s.table(f"lake.staged.{name}").where(F.col("source_key").isin(keys))
           .select("source_key", *cols).toPandas().to_dict("records")}
    out = []
    for p in pairs:
        a, b = rec.get(sk(p.left_uid) or ""), rec.get(sk(p.right_uid) or "")
        if a is not None and b is not None and a["source_key"] != b["source_key"]:
            out.append((a, b, p.status == "confirmed"))
    return out


def training_run(s: SparkSession, name: str, run_id, model_id) -> None:
    from .training import evaluate, train, typical_match
    t0 = time.monotonic()
    with _db() as c:
        c.execute("UPDATE model_training SET status = 'running', started_at = now() WHERE id = %s", (run_id,))
    model = _model_row(model_id)
    d = _version_domain(name, model)
    rules = d.cfg["match"].get("rules")
    if not rules:
        raise ValueError("the model version has no match roles")
    types = {a["name"]: a["type"] for a in d.cfg.get("attributes") or []}
    staged = s.table(f"lake.staged.{name}")
    cols = [c for c in match_rules.rule_columns(rules, types) if c in staged.columns]
    total = staged.count()
    if not total:
        raise ValueError("nothing is staged yet: load a source first")
    # records sharing a phone (or a name, without one) are drawn together, so true matches stay in the sample
    p = match_rules.plan(rules, types)
    first_phone = next((a for a in p.phones if a in staged.columns), None)
    key = F.coalesce(*([F.col(f"`{first_phone}`")] if first_phone else []), F.col("name_norm"), F.col("source_key"))
    pct = min(100, math.ceil(100 * TRAIN_RECORDS / total))
    # each sampled record with the golden record it belongs to now: the prior is learned from those (cluster_prior)
    xref = s.table(f"lake.golden.{name}_xref").select("source_key", "master_id")
    picked = staged.where(F.pmod(F.hash(key), F.lit(100)) < pct).select(*dict.fromkeys(cols + ["source_key"]))
    sample = picked.join(xref, "source_key", "left").toPandas()
    clusters = sample.pop("master_id")
    if "source_key" not in cols:
        sample = sample.drop(columns="source_key")
    prior, m = d.cfg["match"]["probability_two_random_records_match"], d.cfg["match"]
    con = duckdb_connection()
    try:
        weights, notes = train(sample, rules, types, prior, con, MAX_BLOCK, clusters=clusters, scale=len(sample) / total)
        quality = evaluate(_labelled(s, name, cols), rules, types, weights, prior, con, m["auto_merge_threshold"], m["review_threshold"])
    finally:
        con.close()
    typical = typical_match(weights, rules, types)
    result = {"weights": weights, "quality": quality, "notes": notes, "seconds": round(time.monotonic() - t0), "sampled": pct,
              "prior": weights.get("prior"), "typicalMatch": typical}
    with _db() as c:
        if typical is not None and typical < m["auto_merge_threshold"]:
            # weights that would not merge two records with the same name and phone are not kept
            saved = 0
            result["notes"].append(f"not saved: two records with the same name and phone would score {typical:.3f}, under the "
                                   f"auto-merge threshold {m['auto_merge_threshold']}")
            result["saved"] = False
        else:
            # saved only on the draft and only if its roles are still those it was trained on
            saved = c.execute("UPDATE data_model SET match_weights = %s::jsonb WHERE id = %s AND status = 'draft' AND match_rules = %s::jsonb",
                              (json.dumps(weights), model_id, json.dumps(model["match"]))).rowcount
            result["saved"] = bool(saved)
            if not saved:
                result["notes"].append("not saved: the draft was published or its roles changed while training")
        c.execute("UPDATE model_training SET status = 'done', finished_at = now(), records = %s, result = %s::jsonb WHERE id = %s",
                  (len(sample), json.dumps(result), run_id))
    print(f"repoio: {name} match weights learned on {len(sample)} records in {result['seconds']}s; prior "
          f"{weights.get('prior')}; saved {result['saved']}; notes {result['notes']}; "
          f"{quality.get('pairs', 0)} decided pairs measured", flush=True)


SUMMARY_SEEN: dict[str, tuple] = {}


def _last_snapshot(s: SparkSession, table: str):
    rows = s.sql(f"SELECT snapshot_id FROM lake.{table}.snapshots ORDER BY committed_at DESC LIMIT 1").collect()
    return rows[0].snapshot_id if rows else None


def summarize(s: SparkSession, name: str) -> bool:
    """Rebuilds golden.<name>_summary when a table it counts has a new snapshot (openspec/changes/console-read-path §3).
    Returns whether it rebuilt."""
    seen = tuple(_last_snapshot(s, t) for t in summary_counted(name))
    if SUMMARY_SEEN.get(name) == seen:
        return False
    t0 = time.monotonic()
    golden = s.table(f"lake.golden.{name}").select("master_id", "status", "quality_score", "changed_at", "source_keys").cache()
    try:
        golden.createOrReplaceTempView(f"summary_golden_{name}")
        rows = s.sql(summary_sql(name, f"summary_golden_{name}")).withColumn("built_at", F.current_timestamp())
        rows.writeTo(f"lake.golden.{name}_summary").overwritePartitions()
    finally:
        golden.unpersist()
    SUMMARY_SEEN[name] = seen
    print(f"repoio: {name} summary rebuilt in {time.monotonic() - t0:.1f}s", flush=True)
    return True


def summary_tick(batch: DataFrame, _batch_id: int) -> None:
    """Keeps every started domain's summary current; its own query, so a long re-match never holds it up."""
    s = batch.sparkSession
    for name in list(D):
        try:
            summarize(s, name)
        except Exception as e:  # noqa: BLE001 - the service falls back to reading the tables; the next tick tries again
            print(f"repoio: {name} summary not rebuilt: {str(e).splitlines()[0][:300] if str(e) else type(e).__name__}", flush=True)


def rematch_tick(batch: DataFrame, _batch_id: int) -> None:
    """Runs one queued preview or apply at a time; expires previews after 7 days with their shadow tables."""
    if not DB_DSN:
        return
    s = batch.sparkSession
    with _db() as c:
        for (dom,) in c.execute("UPDATE rematch_run SET status = 'expired' WHERE status = 'done' AND expires_at < now() "
                                "RETURNING domain").fetchall():
            if dom in D:
                _drop_shadow(s, dom)
        train_row = c.execute("SELECT id, domain, model_id FROM model_training WHERE status = 'queued' "
                              "ORDER BY requested_at LIMIT 1").fetchone()
        row = c.execute("SELECT id, domain, model_id, status FROM rematch_run WHERE status IN ('queued', 'apply_requested') "
                        "ORDER BY requested_at LIMIT 1").fetchone()
    if train_row and train_row[1] in D:
        try:
            training_run(s, train_row[1], train_row[0], train_row[2])
        except Exception as e:  # noqa: BLE001 - recorded on the run for its owner; the stream carries on
            print(f"repoio: {train_row[1]} training failed: {e}", flush=True)
            with _db() as c:
                c.execute("UPDATE model_training SET status = 'failed', finished_at = now(), error = %s WHERE id = %s",
                          (str(e)[:2000], train_row[0]))
        return
    if not row or row[1] not in D:
        return
    run_id, name, model_id, status = row
    try:
        (rematch_preview if status == "queued" else rematch_apply)(s, name, run_id, model_id)
    except Exception as e:  # noqa: BLE001 - recorded on the run for its owner; the stream carries on
        print(f"repoio: {name} re-match {status} failed: {e}", flush=True)
        with _db() as c:
            c.execute("UPDATE rematch_run SET status = 'failed', finished_at = now(), error = %s WHERE id = %s",
                      (str(e)[:2000], run_id))


def main() -> None:
    s = SparkSession.builder.appName("repoio-mastering").getOrCreate()
    s.sparkContext.setLogLevel("WARN")
    names = [x.strip() for x in ENV("REPOIO_DOMAINS", ",".join(DOMAINS)).split(",") if x.strip()]
    trigger = ENV("REPOIO_TRIGGER", "10 seconds")
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(apply_requests) \
        .queryName("approved-requests").option("checkpointLocation", f"{CHECKPOINTS}/requests") \
        .trigger(processingTime="20 seconds").start()
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(apply_steward_actions) \
        .queryName("steward-actions").option("checkpointLocation", f"{CHECKPOINTS}/steward") \
        .trigger(processingTime="20 seconds").start()
    if DB_DSN:
        try:  # a preview or apply cut by a restart is not resumed: its owner starts again
            with _db() as c:
                c.execute("UPDATE rematch_run SET status = 'failed', finished_at = now(), error = 'the stream restarted' "
                          "WHERE status = ANY(%s)", (list(REMATCH_ACTIVE),))
                c.execute("UPDATE model_training SET status = 'failed', finished_at = now(), error = 'the stream restarted' "
                          "WHERE status = 'running'")
        except Exception as e:  # noqa: BLE001 - the control plane may be starting
            print(f"repoio: re-match runs not checked: {e}", flush=True)
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(rematch_tick) \
        .queryName("rematch").option("checkpointLocation", f"{CHECKPOINTS}/rematch") \
        .trigger(processingTime="30 seconds").start()
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(summary_tick) \
        .queryName("summary").option("checkpointLocation", f"{CHECKPOINTS}/summary") \
        .trigger(processingTime=ENV("REPOIO_SUMMARY_TRIGGER", "20 seconds")).start()
    supervise(s, names, trigger)


if __name__ == "__main__":
    main()
