"""Learning a model version's match weights from its data (openspec/changes/match-training).

Splink estimates, for each comparison of the owner's roles, how often two different records agree by chance (u, from
random pairs) and how often one customer is recorded alike (m, by expectation maximisation blocked once on the phones
and once on the whole normalised name, so each comparison is learned in a session that does not block on it). The
result is saved on the draft and replaces the starting weights wherever the comparison is used. Precision and recall
are measured on the pairs stewards decided.
"""
from __future__ import annotations

import math
import uuid

import pandas as pd

from . import rules as R

BK_PHONE, BK_NAME = "bk_phone", "bk_name"


def _training_frame(records: pd.DataFrame, p: R.Plan, max_block: int) -> pd.DataFrame:
    """The comparison columns, plus the two EM blocking keys: the first phone and the whole normalised name, each left
    out when shared by more than max_block records (the guard the stream uses)."""
    k = R.keys(records.reset_index(drop=True), p, None)
    if "uid" not in k:
        k["uid"] = [f"t:{i}" for i in range(len(k))]
    cols = [c for c in R.frame_columns(p) if c in k]
    out = k[cols].copy()
    out[BK_PHONE] = k[R.PHONES].map(lambda v: v[0] if isinstance(v, list) and v else None) if R.PHONES in k else None
    name = p.similar[0] if p.similar else None
    out[BK_NAME] = k[f"nm_{name}"] if name and f"nm_{name}" in k else None
    for c in (BK_PHONE, BK_NAME):
        n = out[c].map(out[c].value_counts())
        out.loc[n > max_block, c] = None
    return out


def _weights(model: dict, prior: float) -> dict:
    """m and u of each comparison's non-null levels, in level order, from Splink's saved model."""
    out = {}
    for c in model["comparisons"]:
        levels = [lv for lv in c["comparison_levels"] if not lv.get("is_null_level")]
        out[c["output_column_name"]] = [
            {"label": lv.get("label_for_charts") or "", "m": lv.get("m_probability"), "u": lv.get("u_probability"),
             "weight": _log2(lv.get("m_probability"), lv.get("u_probability"))} for lv in levels]
    return {"prior": prior, "comparisons": out}


def _log2(m, u):
    if not m or not u:
        return None
    return round(math.log2(m / u), 3)


MIN_PRIOR_PAIRS = 20      # fewer pairs inside current golden records than this: the configured prior stays
SUM_TOLERANCE = 0.1       # a comparison's learned m add up to 1 within this, or its starting m stay
MIN_M = 0.01              # no level is impossible for one customer: a learned 0 would veto a match on its own (-100 bits)


def cluster_prior(clusters, scale: float = 1.0) -> tuple[float | None, int]:
    """The chance two records are the same customer, from the golden records they belong to now: pairs inside a golden
    record over all pairs of the sample, scaled from the sample to the domain (records sharing a key are drawn
    together, so a golden record's pairs stay inside the sample). Returns (prior or None, pairs inside)."""
    c = pd.Series(clusters).dropna()
    n = len(c)
    if n < 2:
        return None, 0
    within = int(sum(k * (k - 1) // 2 for k in c.value_counts()))
    if within < MIN_PRIOR_PAIRS:
        return None, within
    return within / (n * (n - 1) / 2) * scale, within


def _levels(model: dict) -> dict[str, list[dict]]:
    return {c["output_column_name"]: [lv for lv in c["comparison_levels"] if not lv.get("is_null_level")]
            for c in model["comparisons"]}


def _complete(ms: list) -> bool:
    return all(m is not None for m in ms) and abs(sum(ms) - 1) <= SUM_TOLERANCE


def train(records: pd.DataFrame, match: dict, types: dict[str, str], prior: float, con, max_block: int = 500,
          max_pairs: float = 5e6, clusters=None, scale: float = 1.0) -> tuple[dict, list[str]]:
    """Learns the weights of the model's roles on a sample of its records. Returns (weights, notes).

    u comes from random pairs. m comes from one EM session per blocking key, each in a linker of its own, so a
    comparison's m are those of the sessions that learned it (not an average with the sessions that blocked on it or
    never saw one of its levels); a comparison whose learned m are incomplete or do not add up to 1 keeps its starting
    m. The prior comes from the golden records the sample belongs to now (cluster_prior), else the configured one."""
    import copy

    from splink import DuckDBAPI, Linker
    p = R.plan(match, types)
    frame = _training_frame(records, p, max_block)
    notes = []
    est, within = cluster_prior(clusters, scale) if clusters is not None else (None, 0)
    if est:
        prior_used = est
    else:
        prior_used = prior
        notes.append(f"prior kept at the configured {prior:.3g}: only {within} pairs inside current golden records in the sample")
    sample_prior = min(0.5, prior_used / scale) if scale else prior_used
    db = DuckDBAPI(con)
    base = Linker(frame, R.settings(p, sample_prior, "dedupe_only"), db_api=db, input_table_aliases=f"train_{uuid.uuid4().hex[:8]}")
    base.training.estimate_u_using_random_sampling(max_pairs=max_pairs)
    start = base.misc.save_model_to_json()
    sessions = []  # (blocking rule, the comparison it fixes)
    if p.phones and frame[BK_PHONE].notna().any():
        sessions.append((f"l.{BK_PHONE} = r.{BK_PHONE} AND len(list_intersect(l.{R.PHONES}, r.{R.PHONES})) > 0", R.PHONES))
    if p.similar and frame[BK_NAME].notna().any():
        name = f"nm_{p.similar[0]}"
        sessions.append((f"l.{BK_NAME} = r.{BK_NAME} AND l.{name} = r.{name}", name))
    learned: dict[str, list[list[float]]] = {}
    for rule, fixed in sessions:
        key = rule.split(" ")[0].split(".")[1]
        lk = Linker(frame, copy.deepcopy(start), db_api=db, input_table_aliases=f"train_{uuid.uuid4().hex[:8]}")
        try:
            lk.training.estimate_parameters_using_expectation_maximisation(rule, fix_probability_two_random_records_match=True)
        except Exception as e:  # noqa: BLE001 - too few pairs in a block to learn from
            notes.append(f"EM blocked on {key} skipped ({type(e).__name__})")
            continue
        for col, lvs in _levels(lk.misc.save_model_to_json()).items():
            if col == fixed:
                continue
            ms = [lv.get("m_probability") for lv in lvs]
            if _complete(ms):
                learned.setdefault(col, []).append(ms)
    model = copy.deepcopy(start)
    for c in model["comparisons"]:
        col = c["output_column_name"]
        runs = learned.get(col)
        lvs = [lv for lv in c["comparison_levels"] if not lv.get("is_null_level")]
        if not runs:
            notes.append(f"{col}: starting m kept (no session learned all its levels)")
            continue
        avg = [max(MIN_M, sum(r[i] for r in runs) / len(runs)) for i in range(len(lvs))]
        total = sum(avg)
        for lv, m in zip(lvs, avg):
            lv["m_probability"] = m / total
    return _weights(model, prior_used), notes


def typical_match(weights: dict, match: dict, types: dict[str, str]) -> float | None:
    """The match probability the weights give two records with the same name and the same phone that agree on every
    must-agree attribute: a check that the learned weights still merge the obvious duplicate."""
    p = R.plan(match, types)
    cmp = weights.get("comparisons") or {}
    cols = ([f"nm_{p.similar[0]}"] if p.similar else []) + ([R.PHONES] if p.phones else []) + \
        [f"ov_{a}" if c == "overlap" else a for a, c in p.agree]
    ws = [cmp[c][0]["weight"] for c in cols if c in cmp and cmp[c] and cmp[c][0].get("weight") is not None]
    prior = weights.get("prior")
    if not ws or not prior or prior >= 1:
        return None
    score = math.log2(prior / (1 - prior)) + sum(ws)
    return 1 / (1 + 2 ** (-score))


def scored(decided) -> list[list[int]]:
    """How many pairs stewards confirmed and rejected at each likelihood, rounded down to 0.01 so a pair never counts at a
    threshold it does not reach: [step, confirmed, rejected] (openspec/changes/threshold-suggestion)."""
    out: dict[int, list[int]] = {}
    for p, ok in decided:
        step = int(p * 100 + 1e-9)
        out.setdefault(step, [step, 0, 0])[1 if ok else 2] += 1
    return [out[k] for k in sorted(out)]


def evaluate(labelled: list[tuple[dict, dict, bool]], match: dict, types: dict[str, str], weights: dict, prior: float,
             con, auto: float, review: float) -> dict:
    """Precision and recall of the weights on the stewards' decisions: (left record, right record, confirmed)."""
    if not labelled:
        return {"pairs": 0, "confirmed": 0, "scored": []}
    from splink import DuckDBAPI, Linker
    p = R.plan(match, types)
    rows = []
    for i, (a, b, _ok) in enumerate(labelled):
        rows += [dict(a, uid=f"{i}:l", pid=str(i)), dict(b, uid=f"{i}:r", pid=str(i))]
    frame = R.keys(pd.DataFrame(rows), p, None)
    frame = frame[[c for c in R.frame_columns(p) + ["pid"] if c in frame]]
    s = R.settings(p, weights.get("prior") or prior, "dedupe_only", weights)
    s.blocking_rules_to_generate_predictions = ["l.pid = r.pid"]
    linker = Linker(frame, s, db_api=DuckDBAPI(con), input_table_aliases=f"eval_{uuid.uuid4().hex[:8]}")
    pred = linker.inference.predict().as_pandas_dataframe()
    prob = {str(r.uid_l).split(":")[0]: float(r.match_probability) for r in pred.itertuples()}
    out = {"pairs": len(labelled), "confirmed": sum(1 for *_, ok in labelled if ok),
           "scored": scored((prob.get(str(i), 0.0), ok) for i, (*_, ok) in enumerate(labelled))}
    for name, t in (("autoMerge", auto), ("review", review)):
        found = [prob.get(str(i), 0.0) >= t for i in range(len(labelled))]
        tp = sum(1 for f, (*_, ok) in zip(found, labelled) if f and ok)
        pos = sum(found)
        out[name] = {"threshold": t, "precision": round(tp / pos, 4) if pos else None,
                     "recall": round(tp / out["confirmed"], 4) if out["confirmed"] else None}
    return out
