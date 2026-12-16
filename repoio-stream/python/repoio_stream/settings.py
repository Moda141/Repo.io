"""The stream's settings from its environment, shared by every stage and by the runs worker."""
from __future__ import annotations

from datetime import datetime
from datetime import timezone
import os

ENV = os.environ.get
KAFKA = ENV("REPOIO_KAFKA_BOOTSTRAP", "kafka:9092")
CHECKPOINTS = ENV("REPOIO_CHECKPOINTS", "/var/lib/repoio-stream/checkpoints")
FORMAT_VERSION = ENV("REPOIO_ICEBERG_FORMAT_VERSION", "3")
DB_DSN = ENV("REPOIO_DB_DSN", "")
CONFIG_DIR = ENV("REPOIO_PIPELINE_CONFIG_DIR", "/opt/repoio/config")
SYSTEM_USER = "00000000-0000-0000-0000-00000000c0de"
PROPS = ("'format-version'='{v}', 'write.merge.mode'='merge-on-read', 'write.update.mode'='merge-on-read', "
         "'write.delete.mode'='merge-on-read'")
MAX_BLOCK = int(ENV("REPOIO_MATCH_MAX_BLOCK", "500"))
MAX_PAIRS = int(ENV("REPOIO_MATCH_MAX_PAIRS", "2000000"))


def now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


# Where training and re-match previews run (openspec/changes/solid-refactor, phase 1): "worker" = the repoio-runs
# container (runs.py), on its own CPU and memory, so an upload or a micro-batch never waits behind them; "stream" = in
# the mastering job, as before. A re-match apply always runs in the mastering job: it writes golden tables (ADR-0020).
HEAVY_RUNS = ENV("REPOIO_HEAVY_RUNS", "stream")
