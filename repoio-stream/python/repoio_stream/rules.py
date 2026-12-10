"""Matching from the repository owner's rules (openspec/changes/match-rules-in-model): each attribute of the model has a
match role (identifier, similar text, must agree, evidence, not used) and a way to compare (exact, overlap, same group,
similar), per segment. This module turns those rules into Splink settings and the keys Splink blocks on; it has no Spark
and no I/O, so it is tested on its own. Splink owns the scoring (CLAUDE.md §4)."""
from __future__ import annotations

from dataclasses import dataclass, field

import pandas as pd
import splink.comparison_level_library as cll
import splink.comparison_library as cl
from splink import SettingsCreator
from splink.blocking_rule_library import CustomRule

from .standardise import normalise_name

ROLES = ("identifier", "similar", "agree", "evidence", "none")
COMPARES = ("exact", "overlap", "group", "similar")

# Starting weights by role (m: how often true matches agree, u: how often random pairs do). The owner's thresholds
# decide; estimating m and u from the data and from steward decisions is a later change (spec, Out of scope).
W_ID = ([0.9, 0.1], [0.0002, 0.9998])
# similar text: equal, one contains the other (the C4C check's partial ratio), Jaro-Winkler ≥ 0.92, ≥ 0.8, else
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
    groups: dict[str, dict] = field(default_factory=dict)  # attribute → {value: group} from reference data

    @property
    def columns(self) -> list[str]:
        return list(dict.fromkeys(self.identifiers + self.phones + self.similar + [a for a, _ in self.agree + self.evidence]))


def plan(match: dict, types: dict[str, str], segment: str | None = None) -> Plan:
    """The plan of a model's match rules (`match.roles`), or of one segment's own roles when it has them."""
    roles = dict(match.get("roles") or {})
    seg = (match.get("segments") or {}).get(segment or "") or {}
    if seg.get("roles"):
        roles = dict(seg["roles"])
    p = Plan(stopwords={a: {normalise_name(w) for w in ws if normalise_name(w)} for a, ws in (match.get("stopwords") or {}).items()},
             groups={a: {str(k): str(v) for k, v in g.items()} for a, g in (match.get("groups") or {}).items()})
    for attr, r in roles.items():
        role, compare = (r.get("role") or "none"), (r.get("compare") or "exact")
        if role not in ROLES or compare not in COMPARES:
            raise ValueError(f"{attr}: unknown match role {role!r} or comparison {compare!r}")
        if role == "identifier":
            (p.phones if types.get(attr) == "phone" else p.identifiers).append(attr)
        elif role == "similar":
            p.similar.append(attr)
        elif role == "agree":
            p.agree.append((attr, compare))
        elif role == "evidence":
            p.evidence.append((attr, compare))
    if not (p.identifiers or p.phones or p.similar):
        raise ValueError("a model or segment matches on at least one identifier or similar-text attribute")
    return p


def _blank(v) -> bool:
    return v is None or (isinstance(v, float) and pd.isna(v)) or str(v).strip() == ""


def _values(v) -> list[str]:
    """A cell as a list of values: lists stay lists, text is split on commas (stage: "ابتدائي, اعدادي")."""
    if _blank(v):
        return []
    if isinstance(v, (list, tuple, set)) or hasattr(v, "tolist"):
        items = v.tolist() if hasattr(v, "tolist") else list(v)
    else:
        items = str(v).replace("،", ",").replace(";", ",").split(",")
    return sorted({str(x).strip() for x in items if not _blank(x)})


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
            out[f"ov_{attr}"] = out[attr].map(_values)
        elif compare == "group":
            g = p.groups.get(attr, {})
            out[f"gr_{attr}"] = out[attr].map(lambda v: None if _blank(v) else g.get(str(v), str(v)))
    for c in [WORDS, PHONES]:  # Splink reads empty arrays as no key
        out[c] = out[c].map(lambda v: v if v else None)
    for a in p.identifiers + p.similar:
        if a not in out:
            out[a] = None
        out[a] = out[a].map(lambda v: None if _blank(v) else str(v))
    for a in p.similar:
        out[f"nm_{a}"] = out[a].map(lambda v: normalise_name(v) if v else None)
    return out


def _agree_sql(p: Plan) -> str:
    """Must agree: equal, or empty on either side (an empty value agrees with every value, decided 2026-12-10)."""
    parts = [f"l.{SEG} = r.{SEG}"]
    for attr, compare in p.agree:
        col = {"overlap": f"ov_{attr}", "group": f"gr_{attr}"}.get(compare, attr)
        if compare == "overlap":
            parts.append(f"(l.{col} IS NULL OR r.{col} IS NULL OR len(l.{col}) = 0 OR len(r.{col}) = 0 "
                         f"OR len(list_intersect(l.{col}, r.{col})) > 0)")
        else:
            parts.append(f"(l.{col} IS NULL OR r.{col} IS NULL OR l.{col} = r.{col})")
    return " AND ".join(parts)


def blocking_rules(p: Plan) -> list:
    """One rule per identifier, one for the phone set and one for the name words, each within the segment and the
    must-agree attributes."""
    agree = _agree_sql(p)
    rules = [CustomRule(f"l.{a} = r.{a} AND {agree}") for a in p.identifiers]
    if p.phones:
        rules.append(CustomRule(f"l.{PHONES} = r.{PHONES} AND {agree}", arrays_to_explode=[PHONES]))
    if p.similar:
        rules.append(CustomRule(f"l.{WORDS} = r.{WORDS} AND {agree}", arrays_to_explode=[WORDS]))
    return rules


def _exact(col: str, w) -> cl.CustomComparison:
    return cl.CustomComparison(output_column_name=col, comparison_levels=[
        cll.NullLevel(col),
        cll.ExactMatchLevel(col).configure(m_probability=w[0][0], u_probability=w[1][0]),
        cll.ElseLevel().configure(m_probability=w[0][1], u_probability=w[1][1])])


def _overlap(col: str, w) -> cl.CustomComparison:
    return cl.CustomComparison(output_column_name=col, comparison_levels=[
        cll.CustomLevel(f"{col}_l IS NULL OR {col}_r IS NULL OR len({col}_l) = 0 OR len({col}_r) = 0").configure(is_null_level=True),
        cll.CustomLevel(f"len(list_intersect({col}_l, {col}_r)) > 0", "share a value").configure(m_probability=w[0][0], u_probability=w[1][0]),
        cll.ElseLevel().configure(m_probability=w[0][1], u_probability=w[1][1])])


def _similar(col: str, w, thresholds=(0.92, 0.8)) -> cl.Comparison:
    m, u = w
    return cl.JaroWinklerAtThresholds(col, list(thresholds)).configure(m_probabilities=m, u_probabilities=u)


def _text(attr: str, w) -> cl.CustomComparison:
    """A similar-text attribute, compared on its normalised value: equal, one contains the other as whole words
    ("محمد محمود" in "محمد محمود محمد", as the C4C check's partial ratio), then Jaro-Winkler."""
    c = f"nm_{attr}"
    l, r = f"{c}_l", f"{c}_r"
    m, u = w
    lv = [cll.NullLevel(c),
          cll.ExactMatchLevel(c),
          cll.CustomLevel(f"contains(' ' || {l} || ' ', ' ' || {r} || ' ') OR contains(' ' || {r} || ' ', ' ' || {l} || ' ')", "one contains the other"),
          cll.JaroWinklerLevel(c, 0.92), cll.JaroWinklerLevel(c, 0.8), cll.ElseLevel()]
    for i, level in enumerate(lv[1:]):
        level.configure(m_probability=m[i], u_probability=u[i])
    return cl.CustomComparison(output_column_name=c, comparison_levels=lv)


def comparisons(p: Plan) -> list:
    out = [_exact(a, W_ID) for a in p.identifiers]
    if p.phones:
        out.append(_overlap(PHONES, W_ID))
    out += [_text(a, W_SIMILAR) for a in p.similar]
    for attrs, w in ((p.agree, W_AGREE), (p.evidence, W_EVIDENCE)):
        for attr, compare in attrs:
            if compare == "overlap":
                out.append(_overlap(f"ov_{attr}", w))
            elif compare == "group":
                out.append(_exact(f"gr_{attr}", w))
            elif compare == "similar":
                out.append(_similar(attr, W_EVIDENCE_SIMILAR, (0.9,)))
            else:
                out.append(_exact(attr, w))
    return out


def settings(p: Plan, prior: float, link_type: str) -> SettingsCreator:
    return SettingsCreator(link_type=link_type, unique_id_column_name="uid", probability_two_random_records_match=prior,
                           comparisons=comparisons(p), blocking_rules_to_generate_predictions=blocking_rules(p),
                           retain_intermediate_calculation_columns=False)


def frame_columns(p: Plan) -> list[str]:
    """The columns a scored frame keeps: the uid, the keys and what the comparisons read."""
    cols = ["uid", WORDS, PHONES, SEG] + p.identifiers + [f"nm_{a}" for a in p.similar]
    for attr, compare in p.agree + p.evidence:
        cols.append({"overlap": f"ov_{attr}", "group": f"gr_{attr}"}.get(compare, attr))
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
          segment_col: str | None = None, stops: dict[str, set] | None = None) -> pd.DataFrame:
    """Pairs (uid_l, uid_r, match_probability, match_weight) of a batch against its candidate golden records and itself,
    by the owner's rules. con: the DuckDB connection Splink runs in (match.duckdb_connection)."""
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
    q = Plan(**{**p.__dict__})
    rules = blocking_rules(q)
    if ids_blocked:
        agree = _agree_sql(p)
        rules = [CustomRule(f"l.blk_{a} = r.blk_{a} AND {agree}") if a in ids_blocked else CustomRule(f"l.{a} = r.{a} AND {agree}")
                 for a in p.identifiers] + rules[len(p.identifiers):]
    cols = frame_columns(p) + [f"blk_{a}" for a in ids_blocked]
    tables = [t[[c for c in cols if c in t]] for t in tables]
    link_type = "link_and_dedupe" if len(tables) > 1 else "dedupe_only"
    s = settings(p, prior, link_type)
    s.blocking_rules_to_generate_predictions = rules
    linker = Linker(tables if len(tables) > 1 else tables[0], s, db_api=DuckDBAPI(con),
                    input_table_aliases=["new", "golden"] if len(tables) > 1 else "new")
    pred = linker.inference.predict(threshold_match_probability=review).as_pandas_dataframe()
    if pred.empty:
        return empty
    pred = pred[~(pred["uid_l"].str.startswith("g:") & pred["uid_r"].str.startswith("g:"))]
    return pred[["uid_l", "uid_r", "match_probability", "match_weight"]]
