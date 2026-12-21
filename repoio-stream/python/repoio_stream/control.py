"""The control plane (Postgres): the published setup of each domain, a model version and the domain it types."""
from __future__ import annotations

import copy
import json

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
        rows = conn.execute(
            "SELECT r.domain, m.name, m.version, m.attributes, m.required, m.comparisons, m.auto_merge, m.review, "
            "m.source_priority, m.published_at, m.match_rules, m.match_weights FROM repository r JOIN data_model m ON m.id = r.model_id "
            "WHERE m.status = 'published' AND r.status = 'active'").fetchall()
        for dom, mname, ver, attrs, req, cmp_, auto, rev, prio, pub, rules, weights in rows:
            out[dom]["model"] = {"name": mname, "version": ver, "attributes": attrs, "required": req, "comparisons": cmp_,
                                 "autoMerge": auto, "review": rev, "sourcePriority": prio, "match": rules or {},
                                 "weights": weights or {}}
            out[dom]["stamp"] = [str(pub)]
        for dom, src, key, mapping, filters, dep in conn.execute(
                "SELECT f.domain, f.source_system, f.key_field, f.mapping, f.filters, f.deployed_at FROM sync_flow f "
                "JOIN repository r ON r.id = f.repository_id WHERE f.status = 'deployed' AND r.model_id IS NOT NULL "
                "ORDER BY f.source_system").fetchall():
            if dom in out and out[dom].get("model"):
                out[dom]["flows"][src] = {"key": key, "mapping": mapping, "filters": filters or []}
                out[dom]["stamp"].append(f"{src}:{dep}:{json.dumps(filters or [], sort_keys=True)}")
    return out


def dq_rules(d: Domain, cfg: dict) -> list[dict]:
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


def publish_dq_rules(name: str, d: Domain, cfg: dict) -> None:
    """Writes what a held record can fail, for the console; never stops the stream (it tries again at the next model)."""
    try:
        write_dq_rules(name, dq_rules(d, cfg), cfg.get("version"))
    except Exception as e:  # noqa: BLE001
        print(f"repoio: {name} data-quality rules not written: {str(e).splitlines()[0][:300] if str(e) else type(e).__name__}", flush=True)


def _model_row(model_id) -> dict:
    with _db() as c:
        mname, ver, attrs, req, cmp_, auto, rev, prio, rules, weights = c.execute(
            "SELECT name, version, attributes, required, comparisons, auto_merge, review, source_priority, match_rules, "
            "match_weights FROM data_model WHERE id = %s", (model_id,)).fetchone()
    return {"name": mname, "version": ver, "attributes": attrs, "required": req, "comparisons": cmp_, "autoMerge": auto,
            "review": rev, "sourcePriority": prio, "match": rules or {}, "weights": weights or {}}


def _version_domain(name: str, model: dict) -> Domain:
    """The domain as a model version types it, the live one untouched (a draft may add attributes)."""
    d = copy.deepcopy(D[name])
    extend(d, attributes(d, model))
    cfg = effective(d, model)
    return typed_domain(d, cfg, cfg["attributes"])
