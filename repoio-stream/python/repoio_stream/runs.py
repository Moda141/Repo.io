"""Heavy runs: match training, re-match previews (openspec/changes/solid-refactor, phase 1) and the measure of the data
quality tests (openspec/changes/data-quality-tests-m3), with the small service that tries a test on a sample.

They read the lake and write only the control plane and the preview's shadow tables, never a golden table, so they can
run apart from the mastering job: in the repoio-runs container (`python run.py runs`, REPOIO_HEAVY_RUNS=worker), on its
own Spark driver, CPU and memory. Then a long preview no longer holds up uploads and micro-batches (one Python process,
one Spark scheduler before). The apply of a preview stays in the mastering job, the one writer of golden tables
(ADR-0020). One run at a time: training first, then the oldest queued preview, then the data quality runs.
"""
from __future__ import annotations

import time

from pyspark.sql import SparkSession

from .control import _db, read_setup
from . import dq_preview, dq_run
from .domain import DOMAINS, Domain
from .model import attributes, extend
from .preview import _drop_shadow, rematch_preview
from .settings import CONFIG_DIR, DB_DSN, ENV
from .state import D
from .train_job import training_run

POLL_SECONDS = float(ENV("REPOIO_RUNS_POLL_SECONDS", "15"))


def expire(s: SparkSession, domains) -> None:
    """Previews not applied within 7 days expire with their shadow tables."""
    with _db() as c:
        for (dom,) in c.execute("UPDATE rematch_run SET status = 'expired' WHERE status = 'done' AND expires_at < now() "
                                "RETURNING domain").fetchall():
            if dom in domains:
                _drop_shadow(s, dom)


def run_next(s: SparkSession, domains) -> bool:
    """Runs the next queued training, else the oldest queued preview, of the given domains. Returns whether one ran."""
    with _db() as c:
        train_row = c.execute("SELECT id, domain, model_id FROM model_training WHERE status = 'queued' AND domain = ANY(%s) "
                              "ORDER BY requested_at LIMIT 1", (list(domains),)).fetchone()
        row = None if train_row else c.execute(
            "SELECT id, domain, model_id FROM rematch_run WHERE status = 'queued' AND domain = ANY(%s) "
            "ORDER BY requested_at LIMIT 1", (list(domains),)).fetchone()
    if train_row:
        run_id, name, model_id = train_row
        try:
            training_run(s, name, run_id, model_id)
        except Exception as e:  # noqa: BLE001 - recorded on the run for its owner; the next run goes on
            print(f"repoio: {name} training failed: {e}", flush=True)
            with _db() as c:
                c.execute("UPDATE model_training SET status = 'failed', finished_at = now(), error = %s WHERE id = %s",
                          (str(e)[:2000], run_id))
        return True
    if row:
        run_id, name, model_id = row
        try:
            rematch_preview(s, name, run_id, model_id)
        except Exception as e:  # noqa: BLE001 - recorded on the run for its owner; the next run goes on
            print(f"repoio: {name} re-match queued failed: {e}", flush=True)
            with _db() as c:
                c.execute("UPDATE rematch_run SET status = 'failed', finished_at = now(), error = %s WHERE id = %s",
                          (str(e)[:2000], run_id))
        return True
    return dq_run.run_next(s, domains)


def queued(domains) -> bool:
    """Whether a training or a preview of the given domains waits: one small query, nothing else, while idle."""
    with _db() as c:
        return c.execute("SELECT EXISTS (SELECT 1 FROM model_training WHERE status = 'queued' AND domain = ANY(%s)) "
                         "OR EXISTS (SELECT 1 FROM rematch_run WHERE status = 'queued' AND domain = ANY(%s)) "
                         "OR EXISTS (SELECT 1 FROM dq_run WHERE status = 'queued' AND domain = ANY(%s))",
                         (list(domains),) * 3).fetchone()[0]


def interrupted(why: str) -> None:
    """A training or preview cut by a restart is not resumed: its owner starts it again."""
    with _db() as c:
        c.execute("UPDATE rematch_run SET status = 'failed', finished_at = now(), error = %s "
                  "WHERE status IN ('running', 'cancel_requested')", (why,))
        c.execute("UPDATE model_training SET status = 'failed', finished_at = now(), error = %s WHERE status = 'running'", (why,))
        c.execute("UPDATE dq_run SET status = 'failed', finished_at = now(), error = %s WHERE status = 'running'", (why,))


def load(names: list[str]) -> None:
    """Each domain as the mastering job types it: its configuration and the published model's attributes."""
    published = read_setup()
    for name in names:
        d = Domain.load(name, CONFIG_DIR)
        model = (published.get(name) or {}).get("model")
        if model:
            extend(d, attributes(d, model))
        D[name] = d


def main() -> None:
    if not DB_DSN:
        raise SystemExit("repoio-runs needs REPOIO_DB_DSN")
    s = SparkSession.builder.appName("repoio-runs").getOrCreate()
    s.sparkContext.setLogLevel("WARN")
    names = [x.strip() for x in ENV("REPOIO_DOMAINS", ",".join(DOMAINS)).split(",") if x.strip()]
    while True:
        try:
            interrupted("the runs worker restarted")
            break
        except Exception as e:  # noqa: BLE001 - the control plane may be starting
            print(f"repoio: control plane not readable yet: {e}", flush=True)
            time.sleep(POLL_SECONDS)
    dq_preview.serve()
    print(f"repoio: runs worker started for {', '.join(names)}", flush=True)
    while True:
        try:
            expire(s, names)
            dq_run.schedule(names)
            # idle, the worker only asks the control plane; the domains are read again just before a run
            while queued(names):
                load(names)
                if not run_next(s, names):
                    break
        except Exception as e:  # noqa: BLE001 - the control plane or the lake may be restarting; try again next round
            print(f"repoio: runs worker: {str(e).splitlines()[0][:300] if str(e) else type(e).__name__}", flush=True)
        time.sleep(POLL_SECONDS)
