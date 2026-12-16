"""Match training (openspec/changes/match-training): learns a draft's Splink weights on a sample of staged records.
Runs in the runs worker; writes only the control plane."""
from __future__ import annotations

import json
import math
import time

from pyspark.sql import SparkSession
from pyspark.sql import functions as F

from . import rules as match_rules
from .control import _db, _model_row, _version_domain
from .match import duckdb_connection
from .settings import ENV, MAX_BLOCK

# ---------------------------------------------------------------- training (openspec/changes/match-training)
TRAIN_RECORDS = int(ENV("REPOIO_TRAIN_RECORDS", "300000"))


def _labelled(s: SparkSession, name: str, cols: list[str], limit: int = 2000) -> list[tuple[dict, dict, bool]]:
    """The pairs stewards decided, as (left record, right record, confirmed); a golden side is one of its records."""
    pairs = s.table(f"lake.matched.{name}_pairs").where("status IN ('confirmed', 'rejected')") \
        .select("left_uid", "right_uid", "status").limit(limit).collect()
    if not pairs:
        return []
    masters = {u[2:] for p in pairs for u in (p.left_uid, p.right_uid) if u.startswith("g:")}
    first: dict[str, str] = {}
    if masters:
        for r in s.table(f"lake.golden.{name}_xref").where(F.col("master_id").isin(sorted(masters))) \
                .select("master_id", "source_key").orderBy("source_key").collect():
            first.setdefault(r.master_id, r.source_key)
    sk = lambda u: first.get(u[2:]) if u.startswith("g:") else u[2:]  # noqa: E731
    keys = sorted({k for p in pairs for k in (sk(p.left_uid), sk(p.right_uid)) if k})
    rec = {r["source_key"]: r for r in s.table(f"lake.staged.{name}").where(F.col("source_key").isin(keys))
           .select("source_key", *cols).toPandas().to_dict("records")}
    out = []
    for p in pairs:
        a, b = rec.get(sk(p.left_uid) or ""), rec.get(sk(p.right_uid) or "")
        if a is not None and b is not None and a["source_key"] != b["source_key"]:
            out.append((a, b, p.status == "confirmed"))
    return out


def training_run(s: SparkSession, name: str, run_id, model_id) -> None:
    from .training import evaluate, train, typical_match
    t0 = time.monotonic()
    with _db() as c:
        c.execute("UPDATE model_training SET status = 'running', started_at = now() WHERE id = %s", (run_id,))
    model = _model_row(model_id)
    d = _version_domain(name, model)
    rules = d.cfg["match"].get("rules")
    if not rules:
        raise ValueError("the model version has no match roles")
    types = {a["name"]: a["type"] for a in d.cfg.get("attributes") or []}
    staged = s.table(f"lake.staged.{name}")
    cols = [c for c in match_rules.rule_columns(rules, types) if c in staged.columns]
    total = staged.count()
    if not total:
        raise ValueError("nothing is staged yet: load a source first")
    # records sharing a phone (or a name, without one) are drawn together, so true matches stay in the sample
    p = match_rules.plan(rules, types)
    first_phone = next((a for a in p.phones if a in staged.columns), None)
    key = F.coalesce(*([F.col(f"`{first_phone}`")] if first_phone else []), F.col("name_norm"), F.col("source_key"))
    pct = min(100, math.ceil(100 * TRAIN_RECORDS / total))
    # each sampled record with the golden record it belongs to now: the prior is learned from those (cluster_prior)
    xref = s.table(f"lake.golden.{name}_xref").select("source_key", "master_id")
    picked = staged.where(F.pmod(F.hash(key), F.lit(100)) < pct).select(*dict.fromkeys(cols + ["source_key"]))
    sample = picked.join(xref, "source_key", "left").toPandas()
    clusters = sample.pop("master_id")
    if "source_key" not in cols:
        sample = sample.drop(columns="source_key")
    prior, m = d.cfg["match"]["probability_two_random_records_match"], d.cfg["match"]
    con = duckdb_connection()
    try:
        weights, notes = train(sample, rules, types, prior, con, MAX_BLOCK, clusters=clusters, scale=len(sample) / total)
        quality = evaluate(_labelled(s, name, cols), rules, types, weights, prior, con, m["auto_merge_threshold"], m["review_threshold"])
    finally:
        con.close()
    typical = typical_match(weights, rules, types)
    result = {"weights": weights, "quality": quality, "notes": notes, "seconds": round(time.monotonic() - t0), "sampled": pct,
              "prior": weights.get("prior"), "typicalMatch": typical}
    with _db() as c:
        if typical is not None and typical < m["auto_merge_threshold"]:
            # weights that would not merge two records with the same name and phone are not kept
            saved = 0
            result["notes"].append(f"not saved: two records with the same name and phone would score {typical:.3f}, under the "
                                   f"auto-merge threshold {m['auto_merge_threshold']}")
            result["saved"] = False
        else:
            # saved only on the draft and only if its roles are still those it was trained on
            saved = c.execute("UPDATE data_model SET match_weights = %s::jsonb WHERE id = %s AND status = 'draft' AND match_rules = %s::jsonb",
                              (json.dumps(weights), model_id, json.dumps(model["match"]))).rowcount
            result["saved"] = bool(saved)
            if not saved:
                result["notes"].append("not saved: the draft was published or its roles changed while training")
        c.execute("UPDATE model_training SET status = 'done', finished_at = now(), records = %s, result = %s::jsonb WHERE id = %s",
                  (len(sample), json.dumps(result), run_id))
    print(f"repoio: {name} match weights learned on {len(sample)} records in {result['seconds']}s; prior "
          f"{weights.get('prior')}; saved {result['saved']}; notes {result['notes']}; "
          f"{quality.get('pairs', 0)} decided pairs measured", flush=True)
