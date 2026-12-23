"""Stage 1, ingest: raw.<d> topic → Iceberg raw.<d>; standardise + DQ gate → staged.<d> (or quarantine.<d>);
accepted source keys → topic staged.<d>. Also the re-merge of raw after a publish or deploy."""
from __future__ import annotations

from datetime import datetime
from datetime import timezone
import json

from pyspark.sql import DataFrame
from pyspark.sql import SparkSession
from pyspark.sql import functions as F
import pandas as pd

from . import corrections
from .domain import Domain
from .master_stage import survive_masters
from .model import passes
from .model import to_record
from .presence import absent_keys
from .restage import filter_sql
from .settings import KAFKA, now
from .state import GOLDEN_LOCK, RAW_LOCK, _gate, model_domain, setup
from .tables import _df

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
    fixes = corrections.of(d.name, [m["sourceKey"] for m, _ in items])
    for m, received in items:
        flow = st["flows"].get(m["sourceSystem"])
        if not flow or not passes(m["record"], flow.get("filters")):
            continue  # no flow for the source, or the flow's filters leave the record out (p1-trial)
        rec = to_record(d, *corrections.corrected(m["record"], flow["mapping"], fixes.get(m["sourceKey"])), st["attributes"])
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
        _close_held(s, d)
        sdf.select(F.col("source_key").alias("key"), F.col("source_key").alias("value")).write.format("kafka") \
            .option("kafka.bootstrap.servers", KAFKA).option("topic", f"staged.{d.name}").save()
    return len(passed)


def _close_held(s: SparkSession, d: Domain) -> None:
    """What was held and has just passed (staged_in_<d>) is held no more."""
    fixed = [r.source_key for r in s.sql(f"SELECT DISTINCT q.source_key FROM lake.quarantine.{d.name} q JOIN staged_in_{d.name} s "
                                         "ON q.source_key = s.source_key WHERE q.status = 'open'").collect()]
    if fixed:
        s.sql(f"UPDATE lake.quarantine.{d.name} SET status = 'fixed', resolved_at = current_timestamp(), resolved_by = 'repoio-system' "
              f"WHERE status = 'open' AND source_key IN ({_in(fixed)})")


def rerun(s: SparkSession, d: Domain, st: dict, keys: list[str]) -> list[str]:
    """Held records run again from their latest raw version, whatever stamp they have. Returns the keys still held."""
    for i in range(0, len(keys), 20000):
        part = keys[i:i + 20000]
        rows = s.sql(f"""SELECT * FROM (SELECT *, row_number() OVER (PARTITION BY source_key ORDER BY received_at DESC, kafka_offset DESC) AS rn
  FROM lake.raw.{d.name} WHERE source_key IN ({_in(part)})) WHERE rn = 1""").collect()
        stage(s, d, st, [({"sourceKey": r.source_key, "sourceSystem": r.source_system, "sourceId": r.source_id,
                           "idempotencyKey": r.idempotency_key, "batchId": r.batch_id, "record": json.loads(r.record)}, r.received_at)
                         for r in rows], now())
    held = s.table(f"lake.quarantine.{d.name}").where("status = 'open'").select("source_key").distinct().collect()
    return sorted({r.source_key for r in held} & set(keys))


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
