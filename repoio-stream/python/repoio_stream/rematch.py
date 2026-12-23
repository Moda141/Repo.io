"""Re-matching a domain with a model version (openspec/changes/rematch-with-model): the parts that decide, without Spark.

The preview masters every staged record into shadow clusters; steward decisions are constraints (linked records start
in one cluster, a rejected pair is never scored as a match). Applying it maps each shadow cluster to a live master ID:
the one most of its records hold (ties: the oldest), each live ID kept by one cluster at most (the largest that claims
it), a cluster without one gets a new ID, and a live golden record no cluster keeps is retired. The preview's summary
and the apply use the same plan, so the counts the owner approved are the counts applied.
"""
from __future__ import annotations

from collections import Counter, defaultdict

import pandas as pd

NEW = "new:"  # target of a cluster that keeps no live master ID: a new golden record


def tokens(uid: str, live: dict[str, str]) -> set[str]:
    """The ways a record can appear in a steward's rejected pair: as itself, or as the golden record it was in."""
    sk = uid[2:]
    out = {"n:" + sk}
    if sk in live:
        out.add("g:" + live[sk])
    return out


def rejected_set(pairs) -> set[frozenset]:
    """Steward-rejected pairs (left_uid, right_uid) as unordered pairs of n:<source_key> / g:<master_id> tokens."""
    return {frozenset((a, b)) for a, b in pairs if a != b}


def drop_rejected(pairs: pd.DataFrame, rejected: set[frozenset], live: dict[str, str]) -> pd.DataFrame:
    """Leaves out the scored pairs a steward already kept apart. Pair uids are n:/g: + source key (shadow candidates are
    staged records, not golden ones)."""
    if pairs.empty or not rejected:
        return pairs
    keep = [not any(frozenset((x, y)) in rejected for x in tokens(a, live) for y in tokens(b, live))
            for a, b in zip(pairs["uid_l"], pairs["uid_r"])]
    return pairs[keep]


def kept_apart(rejected: set[frozenset], live: dict[str, str], records: pd.DataFrame):
    """Whether a steward rejected any pair between two nodes; records: uid (source keys) and node (openspec/changes/match-chains)."""
    of: dict[str, set[str]] = defaultdict(set)
    if rejected:
        for u, n in zip(records["uid"], records["node"]):
            of[n] |= tokens(u, live)
    return lambda a, b: bool(rejected) and any(frozenset((x, y)) in rejected for x in of[a] for y in of[b])


def to_clusters(pairs: pd.DataFrame, cluster_of: dict[str, str]) -> pd.DataFrame:
    """Turns a candidate's uid (g:<source key>) into its shadow cluster (g:<cluster>) for clustering; keeps the most
    probable pair per (record, cluster) and drops a pair inside one cluster."""
    if pairs.empty:
        return pairs
    p = pairs.copy()
    m = lambda u: "g:" + cluster_of[u[2:]] if u.startswith("g:") else u  # noqa: E731
    p["uid_l"], p["uid_r"] = p["uid_l"].map(m), p["uid_r"].map(m)
    p = p[p["uid_l"] != p["uid_r"]]
    a, b = p[["uid_l", "uid_r"]].min(axis=1), p[["uid_l", "uid_r"]].max(axis=1)
    p = p.assign(uid_l=a, uid_r=b).sort_values("match_probability", ascending=False)
    return p.drop_duplicates(["uid_l", "uid_r"])


def plan(shadow: dict[str, str], live: dict[str, str], order: dict[str, object] | None = None,
         segment: dict[str, str] | None = None, samples: int = 20) -> tuple[dict[str, str], dict]:
    """shadow: source key → shadow cluster; live: source key → live master ID (records of the snapshot not yet linked
    have none); order: master ID → a sortable age (older first; the master ID when missing); segment: source key →
    segment value. Returns (source key → target master ID, or new:<cluster>), and the summary shown to the owner."""
    order = order or {}
    segment = segment or {}
    members: dict[str, list[str]] = defaultdict(list)
    for sk, c in shadow.items():
        members[c].append(sk)
    keeper: dict[str, str] = {}
    kept: set[str] = set()
    # larger clusters claim first, then by cluster id, so the plan is the same every time it is computed
    for c in sorted(members, key=lambda c: (-len(members[c]), c)):
        votes = Counter(live[sk] for sk in members[c] if sk in live)
        for m, _n in sorted(votes.items(), key=lambda kv: (-kv[1], str(order.get(kv[0], kv[0])), kv[0])):
            if m not in kept:
                keeper[c] = m
                kept.add(m)
                break
    target = {sk: keeper.get(c, NEW + c) for sk, c in shadow.items()}
    before = {live[sk] for sk in shadow if sk in live}
    retire = sorted(before - kept)
    moved = [sk for sk in shadow if target[sk] != live.get(sk)]

    def counts(keys: list[str]) -> dict:
        ks = set(keys)
        mv = [sk for sk in moved if sk in ks]
        return {"records": len(ks), "before": len({live[sk] for sk in ks if sk in live}),
                "after": len({shadow[sk] for sk in ks}), "move": len(mv),
                "join": sum(1 for sk in mv if not target[sk].startswith(NEW)),
                "leave": sum(1 for sk in mv if target[sk].startswith(NEW))}

    by_seg: dict[str, list[str]] = defaultdict(list)
    for sk in shadow:
        by_seg[segment.get(sk, "")].append(sk)
    total = counts(list(shadow))
    total.update({"retire": len(retire), "new": len({c for c in members if c not in keeper})})
    summary = {
        "total": total,
        "segments": [dict(counts(ks), segment=v) for v, ks in sorted(by_seg.items())] if set(by_seg) != {""} else [],
        "samples": {
            "move": [{"sourceKey": sk, "from": live.get(sk), "to": None if target[sk].startswith(NEW) else target[sk]}
                     for sk in sorted(moved)[:samples]],
            "retire": retire[:samples],
        },
    }
    return target, summary
