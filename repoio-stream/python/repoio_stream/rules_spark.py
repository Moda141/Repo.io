"""The golden side of the owner's match rules in Spark (openspec/changes/match-rules-in-model): the block keys each active
golden record holds, computed in the lake so that a batch reads only the golden records sharing a key with it — never
the whole golden table into Python. The keys are the same as rules.keys() computes for the batch (tests/test_rules_spark
checks they agree); the scoring itself stays in Splink (rules.score_domain)."""
from __future__ import annotations

from pyspark.sql import Column, DataFrame
from pyspark.sql import functions as F

from .rules import PHONES, WORDS, Plan, block_columns


def _text(c: str) -> Column:
    """A cell as rules._blank sees it: null when empty or only spaces, otherwise its text."""
    v = F.col(f"`{c}`").cast("string")
    return F.when(F.trim(v) == "", F.lit(None)).otherwise(v)


def _segment(seg_col: str | None, value: str) -> Column:
    if not seg_col:
        return F.lit(True)
    v = _text(seg_col)
    return v.isNull() if value == "" else (v == value)


def _keys(df: DataFrame, p: Plan, name_field: str) -> list[DataFrame]:
    """One (master_id, col, value) frame per kind of block key of a plan."""
    parts = []
    for a in p.identifiers:
        if a in df.columns:
            parts.append(df.select("master_id", F.lit(a).alias("col"), _text(a).alias("value")))
    if p.phones:
        phones = [_text(a) for a in p.phones if a in df.columns]
        if phones:
            parts.append(df.select("master_id", F.lit(PHONES).alias("col"), F.explode(F.array(*phones)).alias("value")))
    # Name words come from name_norm, the golden record's normalised name (domain.standardise), so only the model's name
    # attribute reads golden records by its words; another similar-text attribute still compares, and blocks in-batch.
    if name_field in p.similar and "name_norm" in df.columns:
        stop = sorted(p.stopwords.get(name_field, set()))
        words = F.filter(F.split(F.coalesce(F.col("name_norm"), F.lit("")), " "), lambda w: w != "")
        keep = F.array_distinct(F.filter(words, lambda w: ~F.array_contains(F.array(*[F.lit(x) for x in stop]), w))
                                if stop else words)
        ctx = [_text(a) for a, _ in p.agree if a in df.columns]
        first = F.element_at(words, 1)
        common = F.when(F.size(words) == 0, F.array().cast("array<string>")).otherwise(
            F.array(F.concat_ws("|", first, *ctx) if ctx else first))
        parts.append(df.select("master_id", F.lit(WORDS).alias("col"),
                               F.explode(F.when(F.size(keep) > 0, keep).otherwise(common)).alias("value")))
    return parts


def golden_keys(golden: DataFrame, plans: dict, seg_col: str | None, name_field: str) -> DataFrame:
    """(master_id, col, value) of every active golden record, by the plan of its segment; plans is rules.plans() of the
    batch (None: the identifier pass across segments, every segment)."""
    frames = []
    for value, p in plans.items():
        part = golden if value is None else golden.where(_segment(seg_col, value))
        frames += _keys(part, p, name_field)
    if not frames:
        return golden.sparkSession.createDataFrame([], "master_id STRING, col STRING, value STRING")
    out = frames[0]
    for f in frames[1:]:
        out = out.unionByName(f)
    return out.where(F.col("value").isNotNull()).distinct()


def block_cols(plans: dict) -> set[str]:
    return {c for p in plans.values() for c in block_columns(p)}
