#!/usr/bin/env bash
# Starts the mastering job in Spark local mode against the Iceberg REST catalog (Lakekeeper) and Kafka.
set -euo pipefail
# A stream stopped hard (memory ceiling, a full disk, a deploy) leaves Spark's per-run copies of the jars and shuffle
# files in /tmp and the matching spill on the volume; nothing else removes them, so each restart starts by clearing
# what earlier runs left (openspec/changes/stream-memory-limit). Only scratch: checkpoints and tables stay.
rm -rf /tmp/spark-* /tmp/blockmgr-* /tmp/hsperfdata_* 2>/dev/null || true
rm -rf "${REPOIO_MATCH_TEMP_DIR:-/var/lib/repoio-stream/duckdb-tmp}"/* 2>/dev/null || true
# cache-enabled=false: every streaming query runs in its own cloned Spark session with its own catalog, and a cached
# table there keeps an old snapshot while another query writes (the master query read a golden record as Active after
# the ingest query had marked it Absent, and skipped the write). Each read loads the table's current snapshot.
exec spark-submit --master "local[${REPOIO_SPARK_CORES:-2}]" \
  --driver-memory "${REPOIO_SPARK_MEMORY:-1536m}" \
  --jars "$(ls /opt/repoio/jars/*.jar | paste -sd, -)" \
  --conf spark.sql.extensions=org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions \
  --conf spark.sql.catalog.lake=org.apache.iceberg.spark.SparkCatalog \
  --conf spark.sql.catalog.lake.type=rest \
  --conf spark.sql.catalog.lake.cache-enabled=false \
  --conf spark.sql.catalog.lake.uri="${REPOIO_CATALOG_URI:-http://lakekeeper:8181/catalog}" \
  --conf spark.sql.catalog.lake.warehouse="${REPOIO_WAREHOUSE:-repoio}" \
  --conf spark.sql.catalog.lake.io-impl=org.apache.iceberg.aws.s3.S3FileIO \
  --conf spark.sql.catalog.lake.s3.endpoint="${REPOIO_S3_ENDPOINT:-http://seaweedfs:8333}" \
  --conf spark.sql.catalog.lake.s3.path-style-access=true \
  --conf spark.sql.catalog.lake.s3.access-key-id="${REPOIO_S3_ACCESS_KEY}" \
  --conf spark.sql.catalog.lake.s3.secret-access-key="${REPOIO_S3_SECRET_KEY}" \
  --conf spark.sql.catalog.lake.client.region="${REPOIO_S3_REGION:-us-east-1}" \
  --conf spark.sql.defaultCatalog=lake \
  --conf spark.sql.session.timeZone=UTC \
  --conf spark.sql.shuffle.partitions=8 \
  --conf spark.sql.execution.arrow.pyspark.enabled=true \
  /opt/repoio/python/run.py
