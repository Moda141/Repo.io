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
