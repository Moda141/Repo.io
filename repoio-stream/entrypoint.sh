#!/usr/bin/env bash
# Starts the mastering job in Spark local mode against the Iceberg REST catalog (Lakekeeper) and Kafka.
set -euo pipefail
# A stream stopped hard (memory ceiling, a full disk, a deploy) leaves Spark's per-run copies of the jars and shuffle
# files in /tmp and the matching spill on the volume; nothing else removes them, so each restart starts by clearing
# what earlier runs left (openspec/changes/stream-memory-limit). Only scratch: checkpoints and tables stay.
rm -rf /tmp/spark-* /tmp/blockmgr-* /tmp/hsperfdata_* 2>/dev/null || true
rm -rf "${REPOIO_MATCH_TEMP_DIR:-/var/lib/repoio-stream/duckdb-tmp}"/* 2>/dev/null || true
# The Spark settings of the lake, shared with one-off jobs run in this container (spark-args.sh).
. /opt/repoio/spark-args.sh
# No argument: the mastering job. "runs": the heavy-runs worker (training, re-match previews), in its own container
# with its own Spark driver, CPU and memory (openspec/changes/solid-refactor, phase 1).
exec spark-submit --master "local[${REPOIO_SPARK_CORES:-2}]" --driver-memory "${REPOIO_SPARK_MEMORY:-1536m}" "${SPARK_ARGS[@]}" \
  /opt/repoio/python/run.py "$@"
