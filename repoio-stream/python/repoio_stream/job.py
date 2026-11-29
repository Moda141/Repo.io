"""The customer mastering job (M2 raw · M3 standardise → DQ → match → survivorship).

Two streaming queries with their own checkpoints:
  1. ingest   raw.customer topic → Iceberg raw.customer; standardise + DQ gate → staged.customer (or quarantine);
              accepted source keys → topic staged.customer
  2. master   staged.customer topic → Splink match → survivorship → golden.customer, xref, change log, pairs;
              topic changes.customer
and a timer query that applies approved change requests (steward input, highest priority) and marks them Deployed.
One writer per golden table (ADR-0020): only this job writes the golden tables.
"""
from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import yaml
from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from .dq import Gate
from .match import MATCH_COLS, cluster, score
from .standardise import SCALAR_COLS, standardise
from .survivorship import changes, survive

ENV = os.environ.get
KAFKA = ENV("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
CHECKPOINTS = ENV("REPOIO_CHECKPOINTS", "/var/lib/repoio-stream/checkpoints")
FORMAT_VERSION = ENV("REPOIO_ICEBERG_FORMAT_VERSION", "3")
DB_DSN = ENV("REPOIO_DB_DSN", "")
CFG = yaml.safe_load(Path(ENV("REPOIO_PIPELINE_CONFIG", "/opt/repoio/config/customer.yaml")).read_text(encoding="utf-8"))
SYSTEM_USER = "00000000-0000-0000-0000-00000000c0de"
# One writer per golden table (ADR-0020): the match query and the request timer never write at the same time.
GOLDEN_LOCK = threading.Lock()

SCALAR_DDL = ",\n".join(f"  {c} STRING" for c in SCALAR_COLS)
AREA = "ARRAY<STRUCT<salesOrg: STRING, distChannel: STRING, division: STRING, customerGroup: STRING, paymentTerms: STRING, priceList: STRING>>"


def spark() -> SparkSession:
    return SparkSession.builder.appName("repoio-customer-mastering").getOrCreate()


def ddl(s: SparkSession) -> None:
    props = f"'format-version'='{FORMAT_VERSION}', 'write.merge.mode'='merge-on-read', 'write.update.mode'='merge-on-read', 'write.delete.mode'='merge-on-read'"
    for ns in ("raw", "staged", "quarantine", "matched", "golden"):
        s.sql(f"CREATE NAMESPACE IF NOT EXISTS lake.{ns}")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.raw.customer (
  idempotency_key STRING, source_key STRING, source_system STRING, source_id STRING, batch_id STRING, channel STRING,
  received_at TIMESTAMP, record STRING, kafka_partition INT, kafka_offset BIGINT, loaded_at TIMESTAMP)
USING iceberg PARTITIONED BY (days(received_at)) TBLPROPERTIES ({props})""")
    staged_cols = f"""source_key STRING, source_system STRING, source_id STRING, idempotency_key STRING, batch_id STRING,
  received_at TIMESTAMP,
{SCALAR_DDL},
  final_stages ARRAY<STRING>, sales_areas {AREA}, sales_area_count INT, name_norm STRING, phone_key STRING,
  has_contact BOOLEAN, name_block STRING, dq_failures ARRAY<STRING>, quality_score DOUBLE, staged_at TIMESTAMP"""
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.staged.customer ({staged_cols}) USING iceberg TBLPROPERTIES ({props})")
    s.sql(f"CREATE TABLE IF NOT EXISTS lake.quarantine.customer ({staged_cols}, status STRING, resolved_at TIMESTAMP, resolved_by STRING) USING iceberg TBLPROPERTIES ({props})")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.matched.customer_pairs (
  pair_id STRING, left_uid STRING, right_uid STRING, match_probability DOUBLE, match_weight DOUBLE, decision STRING,
  model_version STRING, status STRING, created_at TIMESTAMP, decided_at TIMESTAMP, decided_by STRING)
USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.customer (
  master_id STRING,
{SCALAR_DDL},
  final_stages ARRAY<STRING>, sales_areas {AREA}, source_keys ARRAY<STRING>, quality_score DOUBLE, status STRING,
  rule_version STRING, model_version STRING, version BIGINT, created_at TIMESTAMP, changed_at TIMESTAMP)
USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.customer_xref (
  source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.customer_change_log (
  change_id STRING, master_id STRING, field STRING, old_value STRING, new_value STRING, source_key STRING,
  rule_version STRING, changed_at TIMESTAMP) USING iceberg PARTITIONED BY (days(changed_at)) TBLPROPERTIES ({props})""")


def now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


# ---------------------------------------------------------------- query 1: raw + standardise + DQ
def ingest_batch(batch: DataFrame, batch_id: int) -> None:
    s = batch.sparkSession
    rows = batch.selectExpr("CAST(value AS STRING) AS v", "partition", "offset").collect()
    if not rows:
        return
    loaded = now()
    raw, latest = [], {}
    for r in rows:
        m = json.loads(r.v)
        received = datetime.fromisoformat(m["receivedAt"].replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
        raw.append((m["idempotencyKey"], m["sourceKey"], m["sourceSystem"], m["sourceId"], m["batchId"], m["channel"],
                    received, json.dumps(m["record"], ensure_ascii=False), int(r.partition), int(r.offset), loaded))
        latest[m["sourceKey"]] = (m, received)  # last message per source key in this batch wins
    raw_df = s.createDataFrame(raw, "idempotency_key STRING, source_key STRING, source_system STRING, source_id STRING, batch_id STRING, channel STRING, received_at TIMESTAMP, record STRING, kafka_partition INT, kafka_offset BIGINT, loaded_at TIMESTAMP")
    raw_df.createOrReplaceTempView("raw_in")
    # Replays of the same record (same idempotency key) are not stored twice.
    s.sql("MERGE INTO lake.raw.customer t USING raw_in s ON t.idempotency_key = s.idempotency_key WHEN NOT MATCHED THEN INSERT *")

    existing = {r.source_key: r.idempotency_key for r in s.sql(
        "SELECT source_key, idempotency_key FROM lake.staged.customer").where(
        F.col("source_key").isin(list(latest))).collect()}
    recs = []
    for key, (m, received) in latest.items():
        if existing.get(key) == m["idempotencyKey"]:
            continue  # nothing changed for this source record
        st = standardise(m["record"])
        st.update(source_key=key, source_system=m["sourceSystem"], source_id=m["sourceId"],
                  idempotency_key=m["idempotencyKey"], batch_id=m["batchId"], received_at=received)
        recs.append(st)
    if not recs:
        return
    df = Gate(CFG).run(pd.DataFrame(recs))
    df["staged_at"] = loaded
    cols = [f.name for f in s.table("lake.staged.customer").schema.fields]
    held, passed = df[df["dq_hold"]], df[~df["dq_hold"]]
    if len(held):
        q = held.assign(status="open", resolved_at=pd.NaT, resolved_by=None)
        qcols = [f.name for f in s.table("lake.quarantine.customer").schema.fields]
        s.createDataFrame(q[qcols], s.table("lake.quarantine.customer").schema).writeTo("lake.quarantine.customer").append()
    if len(passed):
        sdf = s.createDataFrame(passed[cols], s.table("lake.staged.customer").schema)
        sdf.createOrReplaceTempView("staged_in")
        s.sql("MERGE INTO lake.staged.customer t USING staged_in s ON t.source_key = s.source_key "
              "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
        sdf.select(F.col("source_key").alias("key"), F.col("source_key").alias("value")) \
           .write.format("kafka").option("kafka.bootstrap.servers", KAFKA).option("topic", "staged.customer").save()


# ---------------------------------------------------------------- query 2: match + survivorship
def master_batch(batch: DataFrame, batch_id: int) -> None:
    s = batch.sparkSession
    keys = sorted({r.k for r in batch.selectExpr("CAST(value AS STRING) AS k").collect()})
    if keys:
        with GOLDEN_LOCK:
            master(s, keys, steward_inputs=[])


def master(s: SparkSession, keys: list[str], steward_inputs: list[dict]) -> list[str]:
    staged_cols = ["source_key", "source_system", "received_at", "quality_score", *SCALAR_COLS, "final_stages",
                   "sales_areas", "name_norm", "phone_key", "name_block"]
    new = s.table("lake.staged.customer").where(F.col("source_key").isin(keys)).select(*staged_cols).toPandas()
    xref = s.table("lake.golden.customer_xref").toPandas()
    fixed = {f"n:{r.source_key}": r.master_id for r in xref.itertuples() if r.source_key in set(keys)}
    golden_ref = s.table("lake.golden.customer").where("status = 'Active'").select(
        "master_id", *[c for c in MATCH_COLS if c not in ("name_norm", "phone_key", "name_block")],
        "name", "mobile1", "mobile2", "mobile3", "phone", "whatsapp", "contact_mobile").toPandas()
    if len(golden_ref):
        from .standardise import normalise_name
        golden_ref["name_norm"] = golden_ref["name"].map(normalise_name)
        golden_ref["phone_key"] = golden_ref[["mobile1", "mobile2", "mobile3", "phone", "whatsapp", "contact_mobile"]] \
            .apply(lambda r: next((x for x in r if isinstance(x, str) and x.startswith("+")), None), axis=1)
        golden_ref["name_block"] = golden_ref.apply(
            lambda r: f"{(r['name_norm'] or '').split(' ')[0][:4]}|{r['state_id'] or ''}" if r["name_norm"] else None, axis=1)
        golden_ref["uid"] = "g:" + golden_ref["master_id"]
    new["uid"] = "n:" + new["source_key"]
    to_match = new[~new["uid"].isin(fixed)]
    pairs = score(to_match, golden_ref, CFG) if len(to_match) else pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    assignment, decisions = cluster(list(new["uid"]), pairs, fixed, CFG)

    # New masters: GR-C-<6+ digits>, after the highest existing number (one writer, so no race).
    mx = s.sql("SELECT max(CAST(substr(master_id, 6) AS BIGINT)) AS m FROM lake.golden.customer").collect()[0].m or 0
    new_ids, links = {}, []
    for uid, target in assignment.items():
        if target.startswith("c:"):
            if target not in new_ids:
                mx += 1
                new_ids[target] = f"GR-C-{mx:06d}"
            master_id, method = new_ids[target], "new"
        else:
            master_id, method = target[2:], "fixed" if uid in fixed else "match"
        links.append((uid[2:], master_id, method))
    t = now()
    if links:
        ldf = s.createDataFrame([(k, m, meth, t) for k, m, meth in links], "source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP")
        ldf.createOrReplaceTempView("xref_in")
        s.sql("MERGE INTO lake.golden.customer_xref t USING xref_in s ON t.source_key = s.source_key "
              "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
    if decisions:
        pdf = s.createDataFrame([(str(uuid.uuid4()), a, b, p, w, d, CFG["match"]["model_version"],
                                  "open" if d == "review" else "decided", t, None, None) for a, b, p, w, d in decisions],
                                s.table("lake.matched.customer_pairs").schema)
        pdf.writeTo("lake.matched.customer_pairs").append()

    affected = sorted({m for _, m, _ in links} | {x["master_id"] for x in steward_inputs if x.get("master_id")})
    return survive_masters(s, affected, steward_inputs)


def survive_masters(s: SparkSession, masters: list[str], steward_inputs: list[dict]) -> list[str]:
    if not masters:
        return []
    xref = s.table("lake.golden.customer_xref").where(F.col("master_id").isin(masters)).toPandas()
    src_keys = list(xref["source_key"])
    staged = s.table("lake.staged.customer").where(F.col("source_key").isin(src_keys)).toPandas() if src_keys else pd.DataFrame()
    old = {r["master_id"]: r for r in s.table("lake.golden.customer").where(F.col("master_id").isin(masters)).toPandas().to_dict("records")}
    t = now()
    out, log, events = [], [], []
    for m in masters:
        keys = set(xref[xref["master_id"] == m]["source_key"])
        sources = [dict(r, received_at=str(r["received_at"])) for r in staged[staged["source_key"].isin(keys)].to_dict("records")] if len(staged) else []
        prev = old.get(m)
        if not sources and prev is None:
            continue
        g, prov = survive(sources, CFG) if sources else ({}, {})
        status = "Active"
        if any(x.get("deactivate") for x in steward_inputs if x.get("master_id") == m):
            status = "Deactivated"
        elif prev is not None and prev.get("status") == "Deactivated":
            status = "Deactivated"
        row = {**({k: prev[k] for k in prev} if prev is not None and not sources else {}), **g, "master_id": m,
               "status": status, "rule_version": CFG["version"], "model_version": CFG["match"]["model_version"],
               "version": int(prev["version"]) + 1 if prev is not None else 1,
               "created_at": prev["created_at"] if prev is not None else t, "changed_at": t}
        diff = changes(prev, row)
        if prev is not None and prev.get("status") != status:
            diff.append(("status", prev.get("status"), status))
        if prev is not None and not diff:
            continue
        out.append(row)
        for field, a, b in diff:
            log.append((str(uuid.uuid4()), m, field, a, b, prov.get(field), CFG["version"], t))
        events.append(json.dumps({"entity": "customer", "masterId": m, "version": row["version"],
                                  "changedFields": [d[0] for d in diff], "status": status, "at": t.isoformat()}))
    if not out:
        return []
    schema = s.table("lake.golden.customer").schema
    gdf = s.createDataFrame(pd.DataFrame(out)[[f.name for f in schema.fields]], schema)
    gdf.createOrReplaceTempView("golden_in")
    s.sql("MERGE INTO lake.golden.customer t USING golden_in s ON t.master_id = s.master_id "
          "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
    if log:
        s.createDataFrame(log, s.table("lake.golden.customer_change_log").schema).writeTo("lake.golden.customer_change_log").append()
    s.createDataFrame([(e.split('"masterId": "')[1].split('"')[0], e) for e in events], "key STRING, value STRING") \
        .write.format("kafka").option("kafka.bootstrap.servers", KAFKA).option("topic", "changes.customer").save()
    return [r["master_id"] for r in out]


# ---------------------------------------------------------------- timer: approved change requests
def apply_requests(batch: DataFrame, batch_id: int) -> None:
    if not DB_DSN:
        return
    import psycopg
    s = batch.sparkSession
    with psycopg.connect(DB_DSN) as conn:
        crs = conn.execute("SELECT id, cr_number, type, master_id, payload::text, version FROM change_request "
                           "WHERE domain = 'customer' AND state = 'Approved' ORDER BY updated_at LIMIT 200").fetchall()
        if not crs:
            return
        inputs, by_cr = [], {}
        for cr_id, nr, typ, master_id, payload, version in crs:
            values = standardise(json.loads(payload)) if typ in ("Create", "Change") else {}
            if typ == "Change":
                values = {k: v for k, v in values.items() if v not in (None, [], "") or k in ("sales_areas",)}
                values.pop("sales_area_count", None)
            source_key = f"steward:{nr}"
            if typ == "Create":
                mx = s.sql("SELECT max(CAST(substr(master_id, 6) AS BIGINT)) AS m FROM lake.golden.customer").collect()[0].m or 0
                master_id = f"GR-C-{mx + 1 + len([x for x in inputs if x.get('new')]):06d}"
                inputs.append({"master_id": master_id, "values": values, "source_key": source_key, "new": True})
            elif typ == "Change":
                inputs.append({"master_id": master_id, "values": values, "source_key": source_key})
            else:
                inputs.append({"master_id": master_id, "deactivate": True, "source_key": source_key})
            by_cr[cr_id] = (master_id, version, nr)
        # A steward value becomes a source record (source system "steward", highest priority) of the golden record.
        t = now()
        staged_rows = []
        for x in inputs:
            if x.get("values"):
                v = {c: x["values"].get(c) for c in SCALAR_COLS}
                staged_rows.append({**v, "final_stages": x["values"].get("final_stages") or [],
                                    "sales_areas": x["values"].get("sales_areas") or [],
                                    "sales_area_count": len(x["values"].get("sales_areas") or []),
                                    "name_norm": x["values"].get("name_norm"), "phone_key": x["values"].get("phone_key"),
                                    "has_contact": bool(x["values"].get("has_contact")), "name_block": x["values"].get("name_block"),
                                    "source_key": x["source_key"], "source_system": "steward",
                                    "source_id": x["source_key"].split(":", 1)[1], "idempotency_key": x["source_key"],
                                    "batch_id": None, "received_at": t, "dq_failures": [], "quality_score": None,
                                    "staged_at": t})
        with GOLDEN_LOCK:
            if staged_rows:
                schema = s.table("lake.staged.customer").schema
                s.createDataFrame(pd.DataFrame(staged_rows)[[f.name for f in schema.fields]], schema).createOrReplaceTempView("staged_cr")
                s.sql("MERGE INTO lake.staged.customer t USING staged_cr s ON t.source_key = s.source_key "
                      "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
            links = [(x["source_key"], x["master_id"], "steward", t) for x in inputs if x.get("values")]
            if links:
                s.createDataFrame(links, "source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP").createOrReplaceTempView("xref_cr")
                s.sql("MERGE INTO lake.golden.customer_xref t USING xref_cr s ON t.source_key = s.source_key "
                      "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
            known = {r.master_id for r in s.table("lake.golden.customer").select("master_id").collect()}
            done = survive_masters(s, sorted({x["master_id"] for x in inputs if x["master_id"] in known or x.get("new")}),
                                   [x for x in inputs if x.get("deactivate")])
        for cr_id, (master_id, version, nr) in by_cr.items():
            if master_id in done or master_id in known:
                n = conn.execute("UPDATE change_request SET state = 'Deployed', master_id = coalesce(master_id, %s), "
                                 "version = version + 1, updated_at = now() WHERE id = %s AND state = 'Approved' AND version = %s",
                                 (master_id, cr_id, version)).rowcount
                if n:
                    conn.execute("INSERT INTO change_request_event (change_request_id, actor_id, from_state, to_state, comment) "
                                 "VALUES (%s, %s, 'Approved', 'Deployed', %s)", (cr_id, SYSTEM_USER, f"Applied to {master_id}"))
        conn.commit()


def main() -> None:
    s = spark()
    s.sparkContext.setLogLevel("WARN")
    ddl(s)
    kafka = lambda topic: (s.readStream.format("kafka").option("kafka.bootstrap.servers", KAFKA)  # noqa: E731
                           .option("subscribe", topic).option("startingOffsets", "earliest")
                           .option("maxOffsetsPerTrigger", ENV("REPOIO_MAX_OFFSETS", "20000"))
                           .option("failOnDataLoss", "false").load())
    trigger = ENV("REPOIO_TRIGGER", "10 seconds")
    kafka("raw.customer").writeStream.foreachBatch(ingest_batch).option("checkpointLocation", f"{CHECKPOINTS}/ingest") \
        .trigger(processingTime=trigger).start()
    kafka("staged.customer").writeStream.foreachBatch(master_batch).option("checkpointLocation", f"{CHECKPOINTS}/master") \
        .trigger(processingTime=trigger).start()
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(apply_requests) \
        .option("checkpointLocation", f"{CHECKPOINTS}/requests").trigger(processingTime="20 seconds").start()
    s.streams.awaitAnyTermination()


if __name__ == "__main__":
    main()
