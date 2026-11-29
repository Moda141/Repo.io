"""Incremental matching with Splink (Splink owns matching — CLAUDE.md §4): new staged records against golden records
and against each other, blocked on equality keys only (ADR-0011). Decisions by configured thresholds; golden records
are never merged with each other automatically."""
from __future__ import annotations

import pandas as pd
import splink.comparison_library as cl
from splink import DuckDBAPI, Linker, SettingsCreator, block_on

MATCH_COLS = ["name_norm", "phone_key", "email", "tax_number", "national_id", "state_id", "name_block"]


def _settings(cfg: dict, link_type: str) -> SettingsCreator:
    m = cfg["match"]
    exact = lambda col, mp, up: cl.ExactMatch(col).configure(m_probabilities=mp, u_probabilities=up)  # noqa: E731
    return SettingsCreator(
        link_type=link_type,
        unique_id_column_name="uid",
        probability_two_random_records_match=m["probability_two_random_records_match"],
        comparisons=[
            cl.JaroWinklerAtThresholds("name_norm", [0.92, 0.80]).configure(
                m_probabilities=[0.55, 0.30, 0.10, 0.05], u_probabilities=[0.0005, 0.002, 0.02, 0.9775]),
            exact("phone_key", [0.85, 0.15], [0.0002, 0.9998]),
            exact("email", [0.80, 0.20], [0.0001, 0.9999]),
            exact("tax_number", [0.95, 0.05], [0.00001, 0.99999]),
            exact("national_id", [0.97, 0.03], [0.00001, 0.99999]),
            exact("state_id", [0.90, 0.10], [0.05, 0.95]),
        ],
        blocking_rules_to_generate_predictions=[block_on(c) for c in m["blocking"]],
        retain_intermediate_calculation_columns=False,
    )


def score(new: pd.DataFrame, golden: pd.DataFrame, cfg: dict) -> pd.DataFrame:
    """Pairs (uid_l, uid_r, match_probability, match_weight). uids are 'n:<source_key>' and 'g:<master_id>'."""
    if new.empty:
        return pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    tables = [new[["uid", *MATCH_COLS]].copy()]
    aliases = ["new"]
    if not golden.empty:
        tables.append(golden[["uid", *MATCH_COLS]].copy())
        aliases.append("golden")
    for t in tables:
        for c in MATCH_COLS:
            t[c] = t[c].astype("object").where(t[c].notna(), None)
    # With no golden record yet there is one table: dedupe it (link_and_dedupe needs two inputs).
    link_type = "link_and_dedupe" if len(tables) > 1 else "dedupe_only"
    linker = Linker(tables if len(tables) > 1 else tables[0], _settings(cfg, link_type), db_api=DuckDBAPI(),
                    input_table_aliases=aliases if len(tables) > 1 else aliases[0])
    pred = linker.inference.predict(threshold_match_probability=cfg["match"]["review_threshold"]).as_pandas_dataframe()
    if pred.empty:
        return pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    return pred[["uid_l", "uid_r", "match_probability", "match_weight"]]


def cluster(new_uids: list[str], pairs: pd.DataFrame, fixed: dict[str, str], cfg: dict):
    """Assigns each new uid to an existing master, a new cluster, and lists pairs for steward review.

    fixed: new uid → master already linked to its source key (an update of a known source record).
    Returns (assignment uid → 'g:<master>' or 'c:<n>' for a new cluster, review pairs list, decisions per pair).
    """
    auto, review = cfg["match"]["auto_merge_threshold"], cfg["match"]["review_threshold"]
    parent: dict[str, str] = {u: u for u in new_uids}

    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    decisions = []
    for u, m in fixed.items():
        parent[find(u)] = find("g:" + m)
    for r in pairs.sort_values("match_probability", ascending=False).itertuples():
        a, b, p = r.uid_l, r.uid_r, float(r.match_probability)
        decision = "auto_merge" if p >= auto else "review" if p >= review else "distinct"
        if decision == "auto_merge":
            ra, rb = find(a), find(b)
            if ra != rb and ra.startswith("g:") and rb.startswith("g:"):
                decision = "review"  # two golden records: a person decides (never auto-merge goldens)
            elif ra != rb:
                parent[rb if ra.startswith("g:") else ra] = ra if ra.startswith("g:") else rb
        decisions.append((a, b, p, float(r.match_weight), decision))
    roots: dict[str, str] = {}
    assignment = {}
    for u in new_uids:
        r = find(u)
        if r.startswith("g:"):
            assignment[u] = r
        else:
            assignment[u] = roots.setdefault(r, f"c:{len(roots)}")
    return assignment, decisions
