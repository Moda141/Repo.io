"""The control plane (Postgres): the published setup of each domain, a model version and the domain it types."""
from __future__ import annotations

import copy
import json

from . import dq_tests
from .domain import Domain
from .model import attributes
from .model import effective
from .model import extend
from .model import model_domain as typed_domain
from .settings import DB_DSN
from .state import D

def _db():
    import psycopg
    return psycopg.connect(DB_DSN, autocommit=True)


# ---------------------------------------------------------------- control plane: repositories, models, flows
def read_setup() -> dict[str, dict]:
    """Domains with a repository or with an ingest run (raw lands without a repository, openspec/changes/
    raw-before-repository), and for those with a published model its configuration and deployed flows."""
    import psycopg
    out: dict[str, dict] = {}
    with psycopg.connect(DB_DSN) as conn:
        for (dom,) in conn.execute("SELECT domain FROM repository WHERE status <> 'archived' "
                                   "UNION SELECT domain FROM ingest_batch").fetchall():
            out[dom] = {"cfg": None, "flows": {}, "stamp": None}
        for dom, pub, mid in conn.execute(
                "SELECT r.domain, m.published_at, m.id FROM repository r JOIN data_model m ON m.id = r.model_id "
                "WHERE m.status = 'published' AND r.status = 'active'").fetchall():
            out[dom]["model"] = _read_model(conn, mid)
            out[dom]["stamp"] = [str(pub)]
        for dom, src, key, mapping, filters, dep in conn.execute(
                "SELECT f.domain, f.source_system, f.key_field, f.mapping, f.filters, f.deployed_at FROM sync_flow f "
                "JOIN repository r ON r.id = f.repository_id WHERE f.status = 'deployed' AND r.model_id IS NOT NULL "
                "ORDER BY f.source_system").fetchall():
            if dom in out and out[dom].get("model"):
                out[dom]["flows"][src] = {"key": key, "mapping": mapping, "filters": filters or []}
                out[dom]["stamp"].append(f"{src}:{dep}:{json.dumps(filters or [], sort_keys=True)}")
        # apart from the stamp: a test changed or approved applies from the next record on, raw is not merged again for it
        for dom, tests in read_tests(conn, list(out)).items():
            out[dom]["tests"] = tests
    return out


def read_tests(conn, domains) -> dict[str, list[dict]]:
    """The live version of every data quality test of the domains, a list check with its values: the codes of the list
    and those the systems use for them (openspec/changes/data-quality-tests-m3)."""
    out: dict[str, list[dict]] = {}
    lists: dict[tuple, list[str]] = {}
    for tid, dom, level, src, col, check, ver, params, sev, threshold in conn.execute(
            "SELECT t.id, t.domain, t.level, t.source_system, t.column_name, t.check_type, v.version, v.params, v.severity, "
            "v.threshold FROM dq_test t JOIN dq_test_version v ON v.test = t.id AND v.version = t.live_version "
            "WHERE NOT t.paused AND t.domain = ANY(%s) ORDER BY t.id", (list(domains),)).fetchall():
        t = {"id": tid, "level": level, "source": src, "column": col, "check": check, "version": ver, "params": params,
             "severity": sev, "threshold": float(threshold)}
        if check == "inList":
            k = (params.get("list"), src)
            if k not in lists:
                lists[k] = list_values(conn, *k)
            t["values"] = lists[k]
        out.setdefault(dom, []).append(t)
    return out


def list_values(conn, code: str | None, system: str | None = None) -> list[str]:
    """What a reference list accepts: its codes in use and the systems' codes for them (one system's, for its table)."""
    return [x for (x,) in conn.execute(
        "SELECT code FROM ref_value WHERE list = %(l)s AND NOT retired UNION SELECT c.system_code FROM ref_value_code c "
        "JOIN ref_value v ON v.list = c.list AND v.code = c.code WHERE c.list = %(l)s AND NOT v.retired "
        "AND (%(s)s::text IS NULL OR c.system = %(s)s) ORDER BY 1", {"l": code, "s": system}).fetchall()]


def dq_rules(d: Domain, cfg: dict, tests: list[dict] | None = None) -> list[dict]:
    """The data-quality rules a domain's stream applies, as the console shows them on a held record: the columns a
    rule reads (a derived column names the ones it is made of: being contactable is the phones and the e-mail), what
    it expects, and whether it holds or flags (openspec/changes/match-rules-in-model §5)."""
    contact = list(d.phone_cols) + [f["column"] for f in d.scalars if f.get("kind") == "email"]
    out = []
    for e in cfg["dq"]["expectations"]:
        col, kind, value = e["column"], e["kind"], e.get("value")
        cols = contact if col == "has_contact" else [col[:-len("_count")]] if col.endswith("_count") else [col]
        expected = {"not_null": "a value", "equals_true": "at least one of " + ", ".join(cols),
                    "regex": f"matches {value}", "min": f"at least {value}", "max": f"at most {value}"}.get(kind, kind if value is None else f"{kind} {value}")
        out.append({"id": e["id"], "column": col, "kind": kind, "severity": e["severity"], "columns": cols, "expected": expected})
    out += [{"id": dq_tests.key(t), "column": t["column"], "kind": t["check"], "severity": t["gate"], "columns": dq_tests.columns(t),
             "expected": dq_tests.expected(t)} for t in tests or []]
    return out


def write_dq_rules(domain: str, rules: list[dict], version: str | None) -> None:
    """Replaces the domain's rules in the control plane in one transaction (the stream is their only writer)."""
    import psycopg
    with psycopg.connect(DB_DSN) as conn, conn.transaction():
        conn.execute("DELETE FROM dq_rule WHERE domain = %s", (domain,))
        for r in rules:
            conn.execute("INSERT INTO dq_rule (domain, rule_id, column_name, kind, severity, columns, expected, model_version) "
                         "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                         (domain, r["id"], r["column"], r["kind"], r["severity"], r["columns"], r["expected"], version))


def publish_dq_rules(name: str, d: Domain, cfg: dict, tests: list[dict] | None = None) -> None:
    """Writes what a held record can fail, for the console; never stops the stream (it tries again at the next model)."""
    try:
        write_dq_rules(name, dq_rules(d, cfg, tests), cfg.get("version"))
    except Exception as e:  # noqa: BLE001
        print(f"repoio: {name} data-quality rules not written: {str(e).splitlines()[0][:300] if str(e) else type(e).__name__}", flush=True)


def _read_model(conn, model_id) -> dict:
    """A model version as the stream reads it; sources: every source with a flow into its repository, oldest flow first."""
    mname, ver, attrs, req, cmp_, auto, rev, prio, rules, weights, surv, sources = conn.execute(
        "SELECT m.name, m.version, m.attributes, m.required, m.comparisons, m.auto_merge, m.review, m.source_priority, "
        "m.match_rules, m.match_weights, m.survivorship, ARRAY(SELECT f.source_system FROM sync_flow f "
        "WHERE f.repository_id = m.repository_id ORDER BY f.created_at, f.source_system) FROM data_model m WHERE m.id = %s",
        (model_id,)).fetchone()
    return {"name": mname, "version": ver, "attributes": attrs, "required": req, "comparisons": cmp_, "autoMerge": auto,
            "review": rev, "sourcePriority": prio, "match": rules or {}, "weights": weights or {},
            "survivorship": surv or {}, "sources": sources}


def _model_row(model_id) -> dict:
    with _db() as c:
        return _read_model(c, model_id)


def _version_domain(name: str, model: dict) -> Domain:
    """The domain as a model version types it, the live one untouched (a draft may add attributes)."""
    d = copy.deepcopy(D[name])
    extend(d, attributes(d, model))
    cfg = effective(d, model)
    return typed_domain(d, cfg, cfg["attributes"])
