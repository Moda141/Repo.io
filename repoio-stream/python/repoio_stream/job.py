"""The mastering job for every domain (M2 raw · M3 standardise → DQ → match → survivorship).

Per domain (config/<domain>.yaml), two streaming queries with their own checkpoints:
  1. ingest   raw.<d> topic → Iceberg raw.<d>; standardise + DQ gate → staged.<d> (or quarantine.<d>);
              accepted source keys → topic staged.<d>
  2. master   staged.<d> topic → Splink match → survivorship → golden.<d>, golden.<d>_xref, golden.<d>_change_log,
              matched.<d>_pairs; topic changes.<d>
and one timer query that applies approved change requests of every domain (steward input, highest priority) and
marks them Deployed. One writer per golden table (ADR-0020): only this job writes golden tables.

The stages live in their own modules (openspec/changes/solid-refactor): ingest_stage, master_stage, requests_stage,
upkeep, apply_rematch; the heavy runs (preview, train_job) in the runs worker (runs.py)."""
from __future__ import annotations

import time

from pyspark.sql import DataFrame
from pyspark.sql import SparkSession

from .apply_rematch import rematch_apply
from .control import _db, read_setup
from .domain import DOMAINS
from .domain import Domain
from .ingest_stage import ingest, reprocess
from .maintenance import due as maintenance_due
from .master_stage import master_query
from .model import attributes
from .model import effective
from .model import extend
from .model import names as attribute_names
from . import runs
from .requests_stage import apply_requests, apply_steward_actions
from .restage import stage_stamp
from .settings import CHECKPOINTS, CONFIG_DIR, DB_DSN, ENV, HEAVY_RUNS, KAFKA
from .state import D, GOLDEN_LOCK, RAW_LOCK, SETUP
from .tables import ddl, evolve
from .upkeep import maintain, summary_tick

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


def rematch_tick(batch: DataFrame, _batch_id: int) -> None:
    """Applies a published preview, one at a time (it writes golden tables, ADR-0020). With REPOIO_HEAVY_RUNS=stream it
    also runs training and previews here (runs.run_next) and expires old previews; with "worker" the repoio-runs
    container does those."""
    if not DB_DSN:
        return
    s = batch.sparkSession
    if HEAVY_RUNS != "worker":
        runs.expire(s, D)
        if runs.run_next(s, list(D)):
            return
    with _db() as c:
        row = c.execute("SELECT id, domain, model_id FROM rematch_run WHERE status = 'apply_requested' AND domain = ANY(%s) "
                        "ORDER BY requested_at LIMIT 1", (list(D),)).fetchone()
    if not row:
        return
    run_id, name, model_id = row
    try:
        rematch_apply(s, name, run_id, model_id)
    except Exception as e:  # noqa: BLE001 - recorded on the run for its owner; the stream carries on
        print(f"repoio: {name} re-match apply_requested failed: {e}", flush=True)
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
            # an apply is the stream's own; training and previews only when they run here
            with _db() as c:
                c.execute("UPDATE rematch_run SET status = 'failed', finished_at = now(), error = 'the stream restarted' "
                          "WHERE status = 'applying'")
            if HEAVY_RUNS != "worker":
                runs.interrupted("the stream restarted")
        except Exception as e:  # noqa: BLE001 - the control plane may be starting
            print(f"repoio: re-match runs not checked: {e}", flush=True)
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(rematch_tick) \
        .queryName("rematch").option("checkpointLocation", f"{CHECKPOINTS}/rematch") \
        .trigger(processingTime="30 seconds").start()
    s.readStream.format("rate").option("rowsPerSecond", 1).load().writeStream.foreachBatch(summary_tick) \
        .queryName("summary").option("checkpointLocation", f"{CHECKPOINTS}/summary") \
        .trigger(processingTime=ENV("REPOIO_SUMMARY_TRIGGER", "20 seconds")).start()
    supervise(s, names, trigger)
