"""The domain's Iceberg tables: their DDL, schema evolution and DataFrames shaped like them."""
from __future__ import annotations

from pyspark.sql import DataFrame
from pyspark.sql import SparkSession
import pandas as pd

from .merge_backfill import backfill
from .domain import Domain
from .settings import FORMAT_VERSION, PROPS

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
    # groups of records joined through each other that the stewards decide (openspec/changes/match-chains)
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.matched.{n}_chains (
  chain_id STRING, pair_ids ARRAY<STRING>, detail STRING, created_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n} (
  master_id STRING,
{_value_cols(d)},
  source_keys ARRAY<STRING>, quality_score DOUBLE, status STRING, name_norm STRING, phone_key STRING,
  name_block STRING, rule_version STRING, model_version STRING, version BIGINT, created_at TIMESTAMP,
  changed_at TIMESTAMP, merged_into STRING, source_agreement DOUBLE) USING iceberg TBLPROPERTIES ({props})""")
    # the golden record a merged one joined (openspec/changes/merged-golden-records): its mark in the console
    if "merged_into" not in {f.name for f in s.table(f"lake.golden.{n}").schema.fields}:
        s.sql(f"ALTER TABLE lake.golden.{n} ADD COLUMNS (merged_into STRING)")
    if "source_agreement" not in {f.name for f in s.table(f"lake.golden.{n}").schema.fields}:  # openspec/changes/record-rating
        s.sql(f"ALTER TABLE lake.golden.{n} ADD COLUMNS (source_agreement DOUBLE)")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n}_xref (
  source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n}_summary (
  kind STRING, k STRING, n BIGINT, v DOUBLE, at TIMESTAMP, built_at TIMESTAMP) USING iceberg TBLPROPERTIES ({props})""")
    s.sql(f"""CREATE TABLE IF NOT EXISTS lake.golden.{n}_change_log (
  change_id STRING, master_id STRING, field STRING, old_value STRING, new_value STRING, source_key STRING,
  rule_version STRING, changed_at TIMESTAMP) USING iceberg PARTITIONED BY (days(changed_at)) TBLPROPERTIES ({props})""")
    # merges from before the mark existed get it once (openspec/changes/merged-golden-records); never stops the start
    try:
        backfill(s, n)
    except Exception as e:  # noqa: BLE001 - the stream starts anyway; the next start tries again
        print(f"repoio: {n} merge mark backfill skipped: {str(e).splitlines()[0][:300] if str(e) else type(e).__name__}", flush=True)


def _df(s: SparkSession, rows: list[dict], table: str) -> DataFrame:
    schema = s.table(table).schema
    pdf = pd.DataFrame(rows)
    for f in schema.fields:
        if f.name not in pdf:
            pdf[f.name] = None
    return s.createDataFrame(pdf[[f.name for f in schema.fields]], schema)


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
