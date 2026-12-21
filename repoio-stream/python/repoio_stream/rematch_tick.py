"""The timer that applies a published re-match preview, one at a time (split from job.py, CLAUDE.md rule 18)."""
from __future__ import annotations

from pyspark.sql import DataFrame

from . import runs
from .apply_rematch import rematch_apply
from .control import _db
from .settings import DB_DSN, HEAVY_RUNS
from .state import D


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
