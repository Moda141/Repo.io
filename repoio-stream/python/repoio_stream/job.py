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
import os
import threading
import uuid
from datetime import datetime, timezone

import pandas as pd
from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from .domain import DOMAINS, Domain
from .dq import Gate
from .match import cluster, match_cols, score
from .survivorship import changes, survive

ENV = os.environ.get
KAFKA = ENV("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
CHECKPOINTS = ENV("REPOIO_CHECKPOINTS", "/var/lib/repoio-stream/checkpoints")
FORMAT_VERSION = ENV("REPOIO_ICEBERG_FORMAT_VERSION", "3")
DB_DSN = ENV("REPOIO_DB_DSN", "")
CONFIG_DIR = ENV("REPOIO_PIPELINE_CONFIG_DIR", "/opt/repoio/config")
SYSTEM_USER = "00000000-0000-0000-0000-00000000c0de"
GOLDEN_LOCK = threading.Lock()  # the match queries and the request timer never write golden tables at once
D: dict[str, Domain] = {}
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
def ingest(d: Domain):
    gate = Gate(d.cfg)

    def run(batch: DataFrame, _batch_id: int) -> None:
        s = batch.sparkSession
        rows = batch.selectExpr("CAST(value AS STRING) AS v", "partition", "offset").collect()
        if not rows:
            return
        loaded, raw, latest = now(), [], {}
        for r in rows:
            m = json.loads(r.v)
            received = datetime.fromisoformat(m["receivedAt"].replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
            raw.append((m["idempotencyKey"], m["sourceKey"], m["sourceSystem"], m["sourceId"], m["batchId"], m["channel"],
                        received, json.dumps(m["record"], ensure_ascii=False), int(r.partition), int(r.offset), loaded))
            latest[m["sourceKey"]] = (m, received)
        s.createDataFrame(raw, s.table(f"lake.raw.{d.name}").schema).createOrReplaceTempView(f"raw_in_{d.name}")
        s.sql(f"MERGE INTO lake.raw.{d.name} t USING raw_in_{d.name} s ON t.idempotency_key = s.idempotency_key "
              "WHEN NOT MATCHED THEN INSERT *")
        existing = {r.source_key: r.idempotency_key for r in s.table(f"lake.staged.{d.name}")
                    .select("source_key", "idempotency_key").where(F.col("source_key").isin(list(latest))).collect()}
        recs = []
        for key, (m, received) in latest.items():
            if existing.get(key) == m["idempotencyKey"]:
                continue
            st = d.standardise(m["record"])
            st.update(source_key=key, source_system=m["sourceSystem"], source_id=m["sourceId"],
                      idempotency_key=m["idempotencyKey"], batch_id=m["batchId"], received_at=received, staged_at=loaded)
            recs.append(st)
        if not recs:
            return
        df = gate.run(pd.DataFrame(recs))
        held, passed = df[df["dq_hold"]], df[~df["dq_hold"]]
        if len(held):
            _df(s, held.assign(status="open").to_dict("records"), f"lake.quarantine.{d.name}") \
                .writeTo(f"lake.quarantine.{d.name}").append()
        if len(passed):
            sdf = _df(s, passed.to_dict("records"), f"lake.staged.{d.name}")
            sdf.createOrReplaceTempView(f"staged_in_{d.name}")
            s.sql(f"MERGE INTO lake.staged.{d.name} t USING staged_in_{d.name} s ON t.source_key = s.source_key "
                  "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
            sdf.select(F.col("source_key").alias("key"), F.col("source_key").alias("value")).write.format("kafka") \
                .option("kafka.bootstrap.servers", KAFKA).option("topic", f"staged.{d.name}").save()
    return run


# ---------------------------------------------------------------- query 2: match + survivorship
def master_query(d: Domain):
    def run(batch: DataFrame, _batch_id: int) -> None:
        keys = sorted({r.k for r in batch.selectExpr("CAST(value AS STRING) AS k").collect()})
        if keys:
            with GOLDEN_LOCK:
                master(batch.sparkSession, d, keys)
    return run


def _next_master(s: SparkSession, d: Domain) -> int:
    n = len(d.prefix) + 2
    return s.sql(f"SELECT max(CAST(substr(master_id, {n}) AS BIGINT)) AS m FROM lake.golden.{d.name}").collect()[0].m or 0


def master(s: SparkSession, d: Domain, keys: list[str]) -> list[str]:
    cols = match_cols(d.cfg)
    new = s.table(f"lake.staged.{d.name}").where(F.col("source_key").isin(keys)).select("source_key", *cols).toPandas()
    fixed = {f"n:{r.source_key}": r.master_id for r in s.table(f"lake.golden.{d.name}_xref")
             .where(F.col("source_key").isin(keys)).collect()}
    golden = s.table(f"lake.golden.{d.name}").where("status = 'Active'").select("master_id", *cols).toPandas()
    golden["uid"] = "g:" + golden["master_id"]
    new["uid"] = "n:" + new["source_key"]
    to_match = new[~new["uid"].isin(fixed)]
    pairs = score(to_match, golden, d.cfg) if len(to_match) else pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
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
    return survive_masters(s, d, sorted({m for _, m, _, _ in links}), deactivate=set())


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
        status = "Deactivated" if m in deactivate or (prev is not None and prev.get("status") == "Deactivated") else "Active"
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
            d, t = D[name], now()
            with GOLDEN_LOCK:
                mx = _next_master(s, d)
                staged, links, deactivate, done_map = [], [], set(), {}
                for cr_id, nr, _dom, typ, master_id, payload, version in items:
                    key = f"steward:{nr}"
                    if typ == "Create":
                        mx += 1
                        master_id = f"{d.prefix}-{mx:06d}"
                    if typ in ("Create", "Change"):
                        values = d.standardise(json.loads(payload))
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
            d, t, outcome = D[name], now(), action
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


def main() -> None:
    s = SparkSession.builder.appName("repoio-mastering").getOrCreate()
    s.sparkContext.setLogLevel("WARN")
    names = [x.strip() for x in ENV("REPOIO_DOMAINS", ",".join(DOMAINS)).split(",") if x.strip()]
    trigger = ENV("REPOIO_TRIGGER", "10 seconds")
    for name in names:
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
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(apply_requests) \
        .queryName("approved-requests").option("checkpointLocation", f"{CHECKPOINTS}/requests") \
        .trigger(processingTime="20 seconds").start()
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(apply_steward_actions) \
        .queryName("steward-actions").option("checkpointLocation", f"{CHECKPOINTS}/steward") \
        .trigger(processingTime="20 seconds").start()
    s.streams.awaitAnyTermination()


if __name__ == "__main__":
    main()
