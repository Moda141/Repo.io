"""Chains of possible duplicates (openspec/changes/match-chains, ADR-0013 §4): a group of records joined through each other
is merged only when nothing speaks against any two of them; otherwise the best split is suggested to the stewards.

Correlation clustering: keep together the records with the most evidence (Splink's match weights) for being one. No Spark
and no I/O, so it is tested on its own."""
from __future__ import annotations

import json
import math
import uuid
from collections import defaultdict
from dataclasses import dataclass, field

import pandas as pd

from . import rules as R

EXACT = 40     # records CP-SAT splits, proved best
LARGEST = 500  # records a heuristic splits; over it the group is not compared inside and has no suggestion
SOLVE_TIME = 1.0  # deterministic time per group, not seconds: the same on any machine
NEVER = -1e6   # two records that may not be together
MERGED, REVIEW, KEPT_OUT = "auto_merge", "review", "chain"  # KEPT_OUT: a pair of a chain the stewards need not decide


@dataclass
class Chain:
    """A group the stewards decide. pairs: the (left, right) uids sent to them."""
    nodes: list[str]
    labels: list[int] | None
    edges: list[dict]
    exact: bool
    pairs: list[tuple[str, str]] = field(default_factory=list)
    id: str = field(default_factory=lambda: str(uuid.uuid4()))

    def detail(self, uid=lambda u: u) -> str:
        return json.dumps({"nodes": [uid(n) for n in self.nodes], "labels": self.labels, "exact": self.exact, "edges": self.edges})


# ---------------------------------------------------------------- the split
def split(n: int, w: dict[tuple[int, int], float]) -> tuple[list[int], bool]:
    """The group of each of n records that keeps the most weight together, and whether it is proved best. w: (i, j) with
    i < j to the weight of having them together; a missing pair weighs nothing."""
    found = _heuristic(n, w)
    exact = False
    if n <= EXACT:
        best, exact = _solve(n, w, found)
        if best is not None and _kept(best, w) >= _kept(found, w):
            found = best
    return _held(found, w), exact


def _kept(label: list[int], w: dict) -> float:
    return sum(v for (i, j), v in w.items() if label[i] == label[j])


def _solve(n: int, w: dict, hint: list[int]) -> tuple[list[int] | None, bool]:
    """The best split CP-SAT finds in its time, and whether it proved it."""
    from ortools.sat.python import cp_model
    m = cp_model.CpModel()
    x = {(i, j): m.new_bool_var(f"x{i}_{j}") for i in range(n) for j in range(i + 1, n)}
    for i in range(n):
        for j in range(i + 1, n):
            m.add_hint(x[i, j], hint[i] == hint[j])
            if w.get((i, j), 0) <= NEVER:
                m.add(x[i, j] == 0)
            for k in range(j + 1, n):  # together with a common record means together
                a, b, c = x[i, j], x[j, k], x[i, k]
                m.add(a + b - c <= 1)
                m.add(a - b + c <= 1)
                m.add(-a + b + c <= 1)
    m.maximize(sum(round(v * 1000) * x[p] for p, v in w.items() if v > NEVER))
    s = cp_model.CpSolver()
    s.parameters.num_workers = 1
    s.parameters.random_seed = 1
    s.parameters.max_deterministic_time = SOLVE_TIME
    status = s.solve(m)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None, False
    label = list(range(n))
    for i in range(n):
        for j in range(i + 1, n):
            if s.value(x[i, j]):
                label[j] = min(label[j], label[i])
    return label, status == cp_model.OPTIMAL


def _heuristic(n: int, w: dict) -> list[int]:
    """Each record joins the group it fits best, strongest first, then moves while a move helps."""
    near: list[dict[int, float]] = [{} for _ in range(n)]
    for (i, j), v in w.items():
        near[i][j] = near[j][i] = v
    label = list(range(n))
    order = sorted(range(n), key=lambda i: (-sum(v for v in near[i].values() if v > 0), i))
    for _ in range(20):
        moved = False
        for i in order:
            gain: dict[int, float] = defaultdict(float)
            for j, v in near[i].items():
                gain[label[j]] += v
            here = gain.get(label[i], 0.0)
            to, best = min(((g, v) for g, v in gain.items()), key=lambda gv: (-gv[1], gv[0]), default=(label[i], 0.0))
            if best <= 0 and here < 0:  # better alone
                to, best = max(label) + 1, 0.0
            if best > here + 1e-9:
                label[i], moved = to, True
        if not moved:
            break
    return label


def _held(label: list[int], w: dict) -> list[int]:
    """Groups as their evidence holds them: records left together with nothing between them are apart. Numbered in order."""
    root = _joined(len(label), [(i, j) for (i, j), v in w.items() if v > 0 and label[i] == label[j]])
    number: dict[int, int] = {}
    return [number.setdefault(r, len(number)) for r in root]


def _joined(n: int, links) -> list[int]:
    up = list(range(n))

    def top(i: int) -> int:
        while up[i] != i:
            up[i] = up[up[i]]
            i = up[i]
        return i
    for i, j in links:
        up[max(top(i), top(j))] = min(top(i), top(j))
    return [top(i) for i in range(n)]


def to_decide(label: list[int] | None, linked: dict[tuple[int, int], float], n: int) -> set[tuple[int, int]]:
    """The linked pairs the stewards need: a tree holding each group together, strongest first, and the strongest between
    two groups. Without a split, a tree holding all together."""
    keep, up, between = set(), list(range(n)), set()

    def top(i: int) -> int:
        while up[i] != i:
            i = up[i]
        return i
    for (i, j), _v in sorted(linked.items(), key=lambda e: (-e[1], e[0])):
        if label is None or label[i] == label[j]:
            if top(i) != top(j):
                up[top(j)] = top(i)
                keep.add((i, j))
        elif (g := (min(label[i], label[j]), max(label[i], label[j]))) not in between:
            between.add(g)
            keep.add((i, j))
    return keep


# ---------------------------------------------------------------- the comparisons inside a group
def compare_inside(records: pd.DataFrame, match: dict, types: dict[str, str], prior: float, con) -> tuple[dict, set]:
    """Compares every two records of a group. records: uid, node, grp and the rules' columns; a node may be several
    records (a golden record of a preview). Returns ({(node, node): evidence}, {(node, node) that must not be together}).
    Evidence leaves the prior out: with nothing to compare it is 0."""
    weights = match.get("weights") or {}
    prior = weights.get("prior") or prior
    seg_col = match.get("segmentBy")
    segs = R.segment_of(records, seg_col)
    evidence: dict[tuple, float] = {}
    never: dict[tuple, bool] = {}
    base = math.log2(prior / (1 - prior))
    for value, p in R.plans(match, types, segs).items():
        part = records if value is None else records[segs == value]
        if len(part) < 2 or value is None and segs.nunique() < 2:
            continue
        keyed = R.keys(part, p, seg_col)
        node, seg = dict(zip(keyed["uid"], keyed["node"])), dict(zip(keyed["uid"], segs[part.index]))
        for r in _predict(keyed, p, prior, weights, con).itertuples():
            a, b = node[r.uid_l], node[r.uid_r]
            if a == b or value is None and seg[r.uid_l] == seg[r.uid_r]:
                continue
            k = (min(a, b), max(a, b))
            evidence[k] = max(evidence.get(k, -math.inf), float(r.match_weight) - base)
        if value is not None:
            for a, b, differ in _must_agree(keyed, p):
                never[a, b] = never.get((a, b), True) and differ
    return evidence, {k for k, v in never.items() if v}


def _predict(keyed: pd.DataFrame, p: R.Plan, prior: float, weights: dict, con) -> pd.DataFrame:
    from splink import DuckDBAPI, Linker
    s = R.settings(p, prior, "dedupe_only", weights)
    s.blocking_rules_to_generate_predictions = ["l.grp = r.grp"]
    frame = keyed[[c for c in R.frame_columns(p) if c in keyed] + ["grp"]]
    linker = Linker(frame, s, db_api=DuckDBAPI(con), input_table_aliases=f"chain_{uuid.uuid4().hex[:8]}")
    return linker.inference.predict().as_pandas_dataframe()


def _must_agree(keyed: pd.DataFrame, p: R.Plan):
    """(node, node, whether a must-agree attribute differs) for every two records of a group; an empty value agrees."""
    if not p.agree:
        return
    for _, g in keyed.groupby("grp"):
        rows = g.to_dict("records")
        for i, a in enumerate(rows):
            for b in rows[i + 1:]:
                if a["node"] != b["node"]:
                    yield min(a["node"], b["node"]), max(a["node"], b["node"]), any(_differ(a, b, attr, c) for attr, c in p.agree)


def _differ(a: dict, b: dict, attr: str, compare: str) -> bool:
    if compare == "overlap":
        x, y = a.get(f"ov_{attr}") or [], b.get(f"ov_{attr}") or []
        return bool(x) and bool(y) and not set(x) & set(y)
    x, y = a.get(attr), b.get(attr)
    return not R._blank(x) and not R._blank(y) and x != y


# ---------------------------------------------------------------- over a batch's result
def untangle(assignment: dict[str, str], decisions: list[tuple], records: pd.DataFrame, match: dict, types: dict[str, str],
             prior: float, con, rejected=lambda a, b: False) -> tuple[dict[str, str], list[tuple], list[Chain]]:
    """Checks the groups match.cluster joined. records: the batch and its candidate golden records, with uid, and node when
    it is not the uid. Returns the assignment and decisions with the chains taken apart, and the chains."""
    merged = [(a, b) for a, b, _p, _w, dec in decisions if dec == MERGED]
    joined = {u for pair in merged for u in pair}
    groups: dict[str, list[str]] = defaultdict(list)
    for u, target in assignment.items():
        if u in joined:  # a record already linked before the batch is its golden record
            groups[target].append(u)
    groups = {t: sorted(us + ([t] if t.startswith("g:") else [])) for t, us in groups.items()}
    groups = {t: ns for t, ns in groups.items() if len(ns) > 2}
    if not groups:
        return assignment, decisions, []
    of = {n: t for t, ns in groups.items() for n in ns}
    linked: dict[str, dict] = defaultdict(dict)  # the pairs the batch matched: their weight and probability
    for a, b, p, w, _dec in decisions:
        if a in of and of[a] == of.get(b):
            linked[of[a]][min(a, b), max(a, b)] = (float(w), float(p))
    inside = records.assign(node=records["node"] if "node" in records else records["uid"])
    inside = inside[inside["node"].map(lambda n: n in of and len(groups[of[n]]) <= LARGEST)]
    inside = inside.assign(grp=inside["node"].map(of)).drop_duplicates("uid").reset_index(drop=True)
    evidence, never = compare_inside(inside, match, types, prior, con) if len(inside) else ({}, set())
    chains = [c for t, ns in sorted(groups.items()) if (c := _chain(ns, linked[t], evidence, never, rejected)) is not None]
    return (*_take_apart(assignment, decisions, chains, of), chains)


def _chain(ns: list[str], linked: dict, evidence: dict, never: set, rejected) -> Chain | None:
    """The group as a chain, or None when it is one record after all."""
    at = {n: i for i, n in enumerate(ns)}
    link = {(at[a], at[b]): w for (a, b), (w, _p) in linked.items()}
    if len(ns) > LARGEST:
        return Chain(ns, None, [], False, [(ns[i], ns[j]) for i, j in sorted(to_decide(None, link, len(ns)))])
    w = dict(link)
    for i, a in enumerate(ns):
        for j in range(i + 1, len(ns)):
            k = (a, ns[j])
            if k in never or rejected(*k):
                w[i, j] = NEVER
            elif (i, j) not in w and evidence.get(k, 0.0) < 0:
                w[i, j] = evidence[k]
    if min(w.values()) >= 0:
        return None
    label, exact = split(len(ns), w)
    if max(label) == 0:
        return None
    asked = to_decide(label, link, len(ns))
    # every comparison of a small group; of a large one only what the stewards decide
    edges = [{"a": i, "b": j, "w": None if v <= NEVER else round(v, 2), "p": round(linked[ns[i], ns[j]][1], 4) if (i, j) in link else None}
             for (i, j), v in sorted(w.items()) if len(ns) <= EXACT or (i, j) in asked]
    return Chain(ns, label, edges, exact, [(ns[i], ns[j]) for i, j in sorted(asked)])


def _take_apart(assignment: dict, decisions: list[tuple], chains: list[Chain], of: dict[str, str]) -> tuple[dict, list[tuple]]:
    if not chains:
        return assignment, decisions
    apart = {n for c in chains for n in c.nodes}
    asked = {p for c in chains for p in c.pairs}
    out = {u: f"c:chain:{u}" if u in apart else t for u, t in assignment.items()}
    said = []
    for a, b, p, w, dec in decisions:
        if a in apart and of.get(a) == of.get(b):
            dec = REVIEW if (min(a, b), max(a, b)) in asked else KEPT_OUT
        said.append((a, b, p, w, dec))
    return out, said
