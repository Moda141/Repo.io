"""Matching from the repository owner's rules (openspec/changes/match-rules-in-model): each attribute of the model has a
match role (identifier, similar text, must agree, evidence, not used) and a way to compare (exact, overlap on the
owner's separator, similar), per segment. This module turns those rules into Splink settings and the keys Splink blocks on; it has no Spark
and no I/O, so it is tested on its own. Splink owns the scoring (CLAUDE.md §4)."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field

import pandas as pd
import splink.comparison_level_library as cll
import splink.comparison_library as cl
from splink import SettingsCreator
from splink.blocking_rule_library import CustomRule

from .standardise import normalise_name

ROLES = ("identifier", "similar", "agree", "evidence", "none")
COMPARES = ("exact", "overlap", "similar")

# Starting weights by role (m: how often true matches agree, u: how often random pairs do). The owner's thresholds
# decide; estimating m and u from the data and from steward decisions is a later change (spec, Out of scope).
W_ID = ([0.9, 0.1], [0.0002, 0.9998])
# similar text: equal; with the same first word: one contains the other, Jaro-Winkler ≥ 0.92, ≥ 0.8; else
W_SIMILAR = ([0.4, 0.3, 0.15, 0.1, 0.05], [0.0002, 0.0005, 0.002, 0.02, 0.9773])
W_AGREE = ([0.95, 0.05], [0.1, 0.9])
W_EVIDENCE = ([0.8, 0.2], [0.2, 0.8])
W_EVIDENCE_SIMILAR = ([0.6, 0.25, 0.15], [0.05, 0.15, 0.8])

WORDS, PHONES, SEG = "blk_words", "blk_phones", "blk_seg"


@dataclass
class Plan:
    """What one segment's rules mean for matching."""
    identifiers: list[str] = field(default_factory=list)   # exact keys, one blocking rule each
    phones: list[str] = field(default_factory=list)        # phone attributes: one set, compared across each other
    similar: list[str] = field(default_factory=list)       # compared by similarity; their words block
    agree: list[tuple[str, str]] = field(default_factory=list)     # (attribute, compare): never differ
    evidence: list[tuple[str, str]] = field(default_factory=list)  # (attribute, compare): score only
    stopwords: dict[str, set] = field(default_factory=dict)
    separators: dict[str, str] = field(default_factory=dict)  # overlap: attribute → the separator its values use
    min_similar: dict[str, float] = field(default_factory=dict)  # similar text: attribute → least Jaro-Winkler to compare

    @property
    def columns(self) -> list[str]:
        return list(dict.fromkeys(self.identifiers + self.phones + self.similar + [a for a, _ in self.agree + self.evidence]))


def plan(match: dict, types: dict[str, str], segment: str | None = None) -> Plan:
    """The plan of a model's match rules (`match.roles`), or of one segment's own roles when it has them."""
    roles = dict(match.get("roles") or {})
    seg = (match.get("segments") or {}).get(segment or "") or {}
    if seg.get("roles"):
        roles = dict(seg["roles"])
    p = Plan(stopwords={a: {normalise_name(w) for w in ws if normalise_name(w)} for a, ws in (match.get("stopwords") or {}).items()})
    for attr, r in roles.items():
        role, compare = (r.get("role") or "none"), (r.get("compare") or "exact")
        if role not in ROLES or compare not in COMPARES:
            raise ValueError(f"{attr}: unknown match role {role!r} or comparison {compare!r}")
        if role == "identifier":
            (p.phones if types.get(attr) == "phone" else p.identifiers).append(attr)
        elif role == "similar":
            if types.get(attr) not in ("name", "text"):
                raise ValueError(f"{attr} is compared by similarity, which needs a name or text attribute")
            p.similar.append(attr)
        gate = r.get("minSimilarity")
        if gate is not None:
            if role != "similar":
                raise ValueError(f"{attr} has a minimum similarity, which is for similar-text attributes only")
            if not isinstance(gate, (int, float)) or not 50 <= gate <= 100:
                raise ValueError(f"{attr}: the minimum similarity is a percentage from 50 to 100")
            p.min_similar[attr] = float(gate) / 100
        elif role == "agree":
            p.agree.append((attr, compare))
        elif role == "evidence":
            p.evidence.append((attr, compare))
        if compare == "overlap":
            if not r.get("separator"):
                raise ValueError(f"{attr} compares by overlap and needs the separator its values use")
            p.separators[attr] = r["separator"]
    if not (p.identifiers or p.phones or p.similar):
        raise ValueError("a model or segment matches on at least one identifier or similar-text attribute")
    return p


def _blank(v) -> bool:
    return v is None or (isinstance(v, float) and pd.isna(v)) or str(v).strip() == ""


def _values(v, sep: str = ",") -> list[str]:
    """A cell as a list of values for an overlap comparison: lists stay lists, text is split on the separator the owner
    set for the attribute (promotion type "مدارس / دروس" on "/", stage "ابتدائي - اعدادي" on "-")."""
    if _blank(v):
        return []
    if isinstance(v, (list, tuple, set)) or hasattr(v, "tolist"):
        items = v.tolist() if hasattr(v, "tolist") else list(v)
    else:
        items = str(v).split(sep)
    return sorted({normalise_name(str(x)) for x in items if not _blank(x) and normalise_name(str(x))})


def name_keys(value, stop: set, agree_values: list[str]) -> list[str]:
    """The block keys of a similar-text value: its words that are not stopwords. A value whose words are all stopwords
    (محمد محمود) blocks on its first word together with the record's must-agree values (محمد|Cairo|Teachers), so two
    common names meet only where they could be the same entity."""
    norm = normalise_name(None if _blank(value) else str(value))
    if not norm:
        return []
    words = norm.split(" ")
    keep = sorted({w for w in words if w not in stop})
    if keep:
        return keep
    ctx = [a for a in agree_values if a]
    return ["|".join([words[0]] + ctx)] if ctx else [words[0]]


def keys(df: pd.DataFrame, p: Plan, segment_col: str | None = None) -> pd.DataFrame:
    """Adds the columns Splink blocks and compares on: the name words, the phone set, the segment, and the prepared
    values of overlap and group comparisons. The input's columns are left as they are."""
    out = df.copy()
    agree_cols = [a for a, _ in p.agree]
    out[WORDS] = [
        sorted({k for a in p.similar for k in name_keys(r.get(a), p.stopwords.get(a, set()),
                                                        [str(r.get(c)) for c in agree_cols if not _blank(r.get(c))])})
        for r in out.to_dict("records")]
    out[PHONES] = [sorted({str(r.get(a)) for a in p.phones if not _blank(r.get(a))}) for r in out.to_dict("records")]
    out[SEG] = out[segment_col].map(lambda v: "" if _blank(v) else str(v)) if segment_col and segment_col in out else ""
    for attr, compare in p.agree + p.evidence:
        if attr not in out:
            out[attr] = None
        if compare == "overlap":
            sep = p.separators.get(attr, ",")
            out[f"ov_{attr}"] = out[attr].map(lambda v, sep=sep: _values(v, sep))
    for c in [WORDS, PHONES]:  # Splink reads empty arrays as no key
        out[c] = out[c].map(lambda v: v if v else None)
    for a in p.identifiers + p.similar:
        if a not in out:
            out[a] = None
        out[a] = out[a].map(lambda v: None if _blank(v) else str(v))
    for a in p.similar:
        out[f"nm_{a}"] = out[a].map(lambda v: normalise_name(v) if v else None)
    return out


GATE_WORDS = 8  # words of a value read one by one by the gate; what follows them is judged by the whole value


def _gate_sql(p: Plan) -> str:
    """The owner's minimum similarity (§5, §6c): two records whose normalised values are less alike are not compared;
    equal or missing values pass, and so do values that differ only in their spaces ("عبد الرحمن" / "عبدالرحمن"). Two values
    of as many words must be alike word by word: the whole value hides a different word behind a long shared part
    ("غاده ممدوح" / "غاده محمود" 97 % whole, 76 % in its second word). AND-ed after a blocking rule's equality join, so it
    filters the join's pairs, never widens it."""
    def one(a: str, g: float) -> str:
        l, r = f"l.nm_{a}", f"r.nm_{a}"
        count = lambda c: f"(length({c}) - length(replace({c}, ' ', '')))"
        words = " AND ".join(f"(split_part({l}, ' ', {i}) = split_part({r}, ' ', {i}) OR "
                             f"jaro_winkler_similarity(split_part({l}, ' ', {i}), split_part({r}, ' ', {i})) >= {g:.4f})"
                             for i in range(1, GATE_WORDS + 1))
        return (f" AND ({l} IS NULL OR {r} IS NULL OR {l} = {r} OR replace({l}, ' ', '') = replace({r}, ' ', '') "
                f"OR (jaro_winkler_similarity({l}, {r}) >= {g:.4f} AND ({count(l)} <> {count(r)} OR ({words}))))")
    return "".join(one(a, g) for a, g in sorted(p.min_similar.items()))


def _agree_sql(p: Plan) -> str:
    """Must agree: equal, or empty on either side (an empty value agrees with every value, decided 2026-12-10)."""
    parts = [f"l.{SEG} = r.{SEG}"]
    for attr, compare in p.agree:
        col = f"ov_{attr}" if compare == "overlap" else attr
        if compare == "overlap":
            parts.append(f"(l.{col} IS NULL OR r.{col} IS NULL OR len(l.{col}) = 0 OR len(r.{col}) = 0 "
                         f"OR len(list_intersect(l.{col}, r.{col})) > 0)")
        else:
            parts.append(f"(l.{col} IS NULL OR r.{col} IS NULL OR l.{col} = r.{col})")
    return " AND ".join(parts)


def blocking_rules(p: Plan, cross: bool = False, blocked: tuple = ()) -> list:
    """Within a segment (cross=False): one rule per identifier, one for the phone set and one for the name words, each
    within the segment and the must-agree attributes. Across segments (cross=True): identifiers and the phone set only,
    for pairs in different segments — a teacher's mobile is checked against every customer, a name never leaves its
    segment (openspec/changes/match-rules-in-model §1). blocked: identifiers that block on their blk_ copy (shared
    values left out)."""
    cond = (f"l.{SEG} <> r.{SEG}" if cross else _agree_sql(p)) + _gate_sql(p)
    col = lambda a: f"blk_{a}" if a in blocked else a
    rules = [CustomRule(f"l.{col(a)} = r.{col(a)} AND {cond}") for a in p.identifiers]
    if p.phones:
        rules.append(CustomRule(f"l.{PHONES} = r.{PHONES} AND {cond}", arrays_to_explode=[PHONES]))
    if p.similar and not cross:
        rules.append(CustomRule(f"l.{WORDS} = r.{WORDS} AND {cond}", arrays_to_explode=[WORDS]))
    return rules


def learned(col: str, w, weights: dict | None):
    """The m and u of a comparison's non-null levels: learned by training (openspec/changes/match-training) when it
    holds as many levels as the comparison has, otherwise the starting weights."""
    lv = ((weights or {}).get("comparisons") or {}).get(col)
    if lv and len(lv) == len(w[0]) and all(x.get("m") is not None and x.get("u") is not None for x in lv):
        return [x["m"] for x in lv], [x["u"] for x in lv]
    return w


def _exact(col: str, w, weights: dict | None = None) -> cl.CustomComparison:
    w = learned(col, w, weights)
    return cl.CustomComparison(output_column_name=col, comparison_levels=[
        cll.NullLevel(col),
        cll.ExactMatchLevel(col).configure(m_probability=w[0][0], u_probability=w[1][0]),
        cll.ElseLevel().configure(m_probability=w[0][1], u_probability=w[1][1])])


def _overlap(col: str, w, weights: dict | None = None) -> cl.CustomComparison:
    w = learned(col, w, weights)
    return cl.CustomComparison(output_column_name=col, comparison_levels=[
        cll.CustomLevel(f"{col}_l IS NULL OR {col}_r IS NULL OR len({col}_l) = 0 OR len({col}_r) = 0").configure(is_null_level=True),
        cll.CustomLevel(f"len(list_intersect({col}_l, {col}_r)) > 0", "share a value").configure(m_probability=w[0][0], u_probability=w[1][0]),
        cll.ElseLevel().configure(m_probability=w[0][1], u_probability=w[1][1])])


def _similar(col: str, w, thresholds=(0.92, 0.8), weights: dict | None = None) -> cl.Comparison:
    m, u = learned(col, w, weights)
    return cl.JaroWinklerAtThresholds(col, list(thresholds)).configure(m_probabilities=m, u_probabilities=u)


def _text(attr: str, w, weights: dict | None = None) -> cl.CustomComparison:
    """A similar-text attribute, compared on its normalised value: equal; else only when the first words are equal
    (as the C4C new-customer script: the first name must match exactly, then the rest of the name is compared), one
    contains the other as whole words ("محمد محمود" in "محمد محمود محمد"), then Jaro-Winkler. Different first words get
    no similarity at all: "حسن" is not "مها حسن" (2026-12-17)."""
    c = f"nm_{attr}"
    l, r = f"{c}_l", f"{c}_r"
    m, u = learned(c, w, weights)
    first = f"split_part({l}, ' ', 1) = split_part({r}, ' ', 1)"
    lv = [cll.NullLevel(c),
          cll.ExactMatchLevel(c),
          cll.CustomLevel(f"{first} AND (contains(' ' || {l} || ' ', ' ' || {r} || ' ') OR contains(' ' || {r} || ' ', ' ' || {l} || ' '))",
                          "same first word, one contains the other"),
          cll.CustomLevel(f"{first} AND jaro_winkler_similarity({l}, {r}) >= 0.92", "same first word, Jaro-Winkler >= 0.92"),
          cll.CustomLevel(f"{first} AND jaro_winkler_similarity({l}, {r}) >= 0.8", "same first word, Jaro-Winkler >= 0.8"),
          cll.ElseLevel()]
    for i, level in enumerate(lv[1:]):
        level.configure(m_probability=m[i], u_probability=u[i])
    return cl.CustomComparison(output_column_name=c, comparison_levels=lv)


def comparisons(p: Plan, weights: dict | None = None) -> list:
    out = [_exact(a, W_ID, weights) for a in p.identifiers]
    if p.phones:
        out.append(_overlap(PHONES, W_ID, weights))
    out += [_text(a, W_SIMILAR, weights) for a in p.similar]
    for attrs, w in ((p.agree, W_AGREE), (p.evidence, W_EVIDENCE)):
        for attr, compare in attrs:
            if compare == "overlap":
                out.append(_overlap(f"ov_{attr}", w, weights))
            elif compare == "similar":
                out.append(_similar(attr, W_EVIDENCE_SIMILAR, (0.9,), weights))
            else:
                out.append(_exact(attr, w, weights))
    return out


def settings(p: Plan, prior: float, link_type: str, weights: dict | None = None) -> SettingsCreator:
    return SettingsCreator(link_type=link_type, unique_id_column_name="uid", probability_two_random_records_match=prior,
                           comparisons=comparisons(p, weights), blocking_rules_to_generate_predictions=blocking_rules(p),
                           retain_intermediate_calculation_columns=False)


def frame_columns(p: Plan) -> list[str]:
    """The columns a scored frame keeps: the uid, the keys and what the comparisons read."""
    cols = ["uid", WORDS, PHONES, SEG] + p.identifiers + [f"nm_{a}" for a in p.similar]
    for attr, compare in p.agree + p.evidence:
        cols.append(f"ov_{attr}" if compare == "overlap" else attr)
    return list(dict.fromkeys(cols))


def block_columns(p: Plan) -> list[str]:
    """The columns whose values choose who is compared (the shared-value guard counts these)."""
    return p.identifiers + ([PHONES] if p.phones else []) + ([WORDS] if p.similar else [])


def value_counts(df: pd.DataFrame, col: str) -> pd.Series:
    """How many records hold each block value of a column (list columns count each element once per record)."""
    if col not in df:
        return pd.Series(dtype="int64")
    s = df[col].dropna()
    if col in (WORDS, PHONES):
        s = s.explode().dropna()
    s = s.astype(str)
    return s[s != ""].value_counts()


def drop_stops(df: pd.DataFrame, stops: dict[str, set]) -> pd.DataFrame:
    """Removes the left-out shared values from the block columns (openspec/changes/match-block-limits)."""
    out = df.copy()
    for col, skip in stops.items():
        if not skip or col not in out:
            continue
        if col in (WORDS, PHONES):
            out[col] = out[col].map(lambda v: ([x for x in v if str(x) not in skip] or None) if isinstance(v, list) else v)
        else:
            out[f"blk_{col}"] = out[col].map(lambda v: None if v is None or str(v) in skip else v)
    return out


def score(new: pd.DataFrame, golden: pd.DataFrame, p: Plan, prior: float, review: float, con,
          segment_col: str | None = None, stops: dict[str, set] | None = None, cross: bool = False,
          weights: dict | None = None) -> pd.DataFrame:
    """Pairs (uid_l, uid_r, match_probability, match_weight) of a batch against its candidate golden records and itself,
    by one plan's rules (cross: the identifier pass across segments). con: the DuckDB connection Splink runs in."""
    from splink import DuckDBAPI, Linker
    empty = pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    if new.empty:
        return empty
    stops = stops or {}
    tables = [drop_stops(keys(new, p, segment_col), stops)]
    if not golden.empty:
        tables.append(drop_stops(keys(golden, p, segment_col), stops))
    # identifiers left out for a value block on their blk_ copy; the comparison still reads the original
    ids_blocked = [a for a in p.identifiers if stops.get(a)]
    rules = blocking_rules(p, cross, tuple(ids_blocked))
    if not rules:
        return empty
    cols = frame_columns(p) + [f"blk_{a}" for a in ids_blocked]
    tables = [t[[c for c in cols if c in t]] for t in tables]
    link_type = "link_and_dedupe" if len(tables) > 1 else "dedupe_only"
    s = settings(p, prior, link_type, weights)
    s.blocking_rules_to_generate_predictions = rules
    tag = uuid.uuid4().hex[:8]  # several passes share one DuckDB database; each registers its own tables
    linker = Linker(tables if len(tables) > 1 else tables[0], s, db_api=DuckDBAPI(con),
                    input_table_aliases=[f"new_{tag}", f"golden_{tag}"] if len(tables) > 1 else f"new_{tag}")
    pred = linker.inference.predict(threshold_match_probability=review).as_pandas_dataframe()
    if pred.empty:
        return empty
    pred = pred[~(pred["uid_l"].str.startswith("g:") & pred["uid_r"].str.startswith("g:"))]
    return pred[["uid_l", "uid_r", "match_probability", "match_weight"]]


def cross_plan(p: Plan) -> Plan:
    """The identifier pass across segments: the model's identifiers and phone set, scored with its similar-text
    attributes, nothing that only makes sense inside a segment (must agree, evidence)."""
    return Plan(identifiers=list(p.identifiers), phones=list(p.phones), similar=list(p.similar),
                stopwords=dict(p.stopwords), min_similar=dict(p.min_similar))


def score_domain(new: pd.DataFrame, golden: pd.DataFrame, match: dict, types: dict[str, str], prior: float,
                 review: float, con, segment_col: str | None = None, stops: dict[str, set] | None = None) -> pd.DataFrame:
    """Every pair of a batch: within each segment by that segment's roles, then across segments on identifiers only.
    A pair found twice keeps its highest probability. Learned weights (match["weights"], match-training) replace the
    starting ones, and their prior the configured one."""
    weights = match.get("weights") or {}
    prior = weights.get("prior") or prior
    seg = (lambda df: df[segment_col].map(lambda v: "" if _blank(v) else str(v))) if segment_col else (lambda df: pd.Series("", index=df.index))
    parts = []
    new_seg = seg(new) if not new.empty else pd.Series(dtype=str)
    gold_seg = seg(golden) if not golden.empty else pd.Series(dtype=str)
    for value in sorted(set(new_seg)):
        n = new[new_seg == value]
        g = golden[gold_seg == value] if not golden.empty else golden
        parts.append(score(n, g, plan(match, types, value), prior, review, con, segment_col, stops, weights=weights))
    if segment_col:
        base = plan(match, types)
        if base.identifiers or base.phones:
            parts.append(score(new, golden, cross_plan(base), prior, review, con, segment_col, stops, cross=True, weights=weights))
    parts = [x for x in parts if not x.empty]
    if not parts:
        return pd.DataFrame(columns=["uid_l", "uid_r", "match_probability", "match_weight"])
    out = pd.concat(parts, ignore_index=True)
    key = out.apply(lambda r: tuple(sorted((r["uid_l"], r["uid_r"]))), axis=1)
    out = out.assign(_k=key).sort_values("match_probability", ascending=False).drop_duplicates("_k")
    return out.drop(columns="_k").reset_index(drop=True)


def segment_of(df: pd.DataFrame, segment_col: str | None) -> pd.Series:
    """Each record's segment value ("" when the model has no segments or the value is empty)."""
    if not segment_col or segment_col not in df:
        return pd.Series("", index=df.index, dtype=object)
    return df[segment_col].map(lambda v: "" if _blank(v) else str(v))


def plans(match: dict, types: dict[str, str], segments) -> dict[str, Plan]:
    """The plan of each segment value, and under None the model's identifier pass across segments (when it has one)."""
    out: dict = {v: plan(match, types, v) for v in sorted(set(segments))}
    if match.get("segmentBy"):
        base = plan(match, types)
        if base.identifiers or base.phones:
            out[None] = cross_plan(base)
    return out


def rule_columns(match: dict, types: dict[str, str]) -> list[str]:
    """Every attribute the rules read, over the model and all its segments, and the segment attribute."""
    cols = list(plan(match, types).columns)
    for v in (match.get("segments") or {}):
        cols += plan(match, types, v).columns
    if match.get("segmentBy"):
        cols.append(match["segmentBy"])
    return list(dict.fromkeys(cols))


def batch_keys(new: pd.DataFrame, match: dict, types: dict[str, str]) -> dict[tuple[str, str], int]:
    """How many records of a batch hold each block key, as (column, value): identifiers by attribute, the phone set
    under blk_phones and the name words under blk_words, each by the plan of the record's segment (and the identifier
    pass across segments). These are the keys a golden record must share to be read for the batch."""
    seg_col = match.get("segmentBy")
    segs = segment_of(new, seg_col)
    counts: dict[tuple[str, str], int] = {}
    cross: dict[tuple[str, str], int] = {}
    for value, p in plans(match, types, segs).items():
        part = new if value is None else new[segs == value]
        if part.empty:
            continue
        k, into = keys(part, p, seg_col), (cross if value is None else counts)
        for col in block_columns(p):
            for v, n in value_counts(k, col).items():
                into[(col, v)] = into.get((col, v), 0) + int(n)
    # the pass across segments sees every record already counted per segment: the larger count, not the sum
    for kv, n in cross.items():
        counts[kv] = max(counts.get(kv, 0), n)
    return counts


def record_keys(df: pd.DataFrame, match: dict, types: dict[str, str], key_col: str = "source_key") -> dict[str, set]:
    """Each record's block keys, as (column, value), by the plan of its segment and the identifier pass across
    segments: the same keys batch_keys counts, kept per record so a re-match can index them as it goes."""
    seg_col = match.get("segmentBy")
    segs = segment_of(df, seg_col)
    out: dict[str, set] = {}
    for value, p in plans(match, types, segs).items():
        part = df if value is None else df[segs == value]
        if part.empty:
            continue
        k = keys(part, p, seg_col)
        for col in block_columns(p):
            if col not in k:
                continue
            for sk, v in zip(k[key_col], k[col]):
                vals = v if isinstance(v, list) else ([] if _blank(v) else [v])
                for x in vals:
                    if x is not None and str(x) != "":
                        out.setdefault(sk, set()).add((col, str(x)))
    return out


def problems(match: dict | None, types: dict[str, str]) -> list[str]:
    """What stops a model's match rules from being published (the same checks as the service's MatchRules)."""
    if not (match or {}).get("roles"):
        return []
    out = []
    seg_by = match.get("segmentBy")
    if seg_by and seg_by not in types:
        out.append(f"Segments come from {seg_by}, which is not an attribute of the model.")
    for name, roles in [("The model", match["roles"])] + [(f"Segment {v}", (s or {}).get("roles")) for v, s in (match.get("segments") or {}).items()]:
        if not roles:
            continue
        missing = [a for a in roles if a not in types]
        out += [f"{name}: {a} is not an attribute of the model." for a in missing]
        try:
            plan({"roles": {a: r for a, r in roles.items() if a in types}}, types)
        except ValueError as e:
            out.append(f"{name}: {e}.")
    return out
