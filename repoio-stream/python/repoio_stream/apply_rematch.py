"""Re-match apply: moves records to the preview's clusters. Writes golden tables, so only the mastering job runs it
(one writer per golden table, ADR-0020)."""
from __future__ import annotations

import json
import uuid

from pyspark.sql import SparkSession

from . import rematch as rm
from .control import _db
from .master_stage import _next_master, survive_masters, write_chains
from .preview import _drop_shadow
from .settings import now
from .state import D, GOLDEN_LOCK, model_domain, setup

def live_nodes(detail: str, live_uid) -> str:
    """A previewed chain in live identifiers."""
    x = json.loads(detail)
    return json.dumps({**x, "nodes": [live_uid(n) for n in x["nodes"]]})


def rematch_apply(s: SparkSession, name: str, run_id, model_id) -> None:
    with _db() as c:
        published = c.execute("SELECT 1 FROM repository WHERE model_id = %s AND status = 'active'", (model_id,)).fetchone()
        if not published or not setup(name):
            raise ValueError("the previewed model version is not the published one")
        c.execute("UPDATE rematch_run SET status = 'applying' WHERE id = %s", (run_id,))
    d = model_domain(D[name], setup(name))
    shadow = {r.source_key: r.cluster_id for r in s.table(f"lake.rematch.{name}_xref").collect()}
    segment = {r.source_key: r.segment for r in s.table(f"lake.rematch.{name}_xref").select("source_key", "segment").collect()}
    with GOLDEN_LOCK:
        live = {r.source_key: r.master_id for r in s.table(f"lake.golden.{name}_xref").collect()}
        order = {r.master_id: str(r.created_at) for r in s.table(f"lake.golden.{name}").select("master_id", "created_at").collect()}
        target, summary = rm.plan(shadow, live, order, segment)
        mx, fresh, t = _next_master(s, d), {}, now()
        for sk, m in list(target.items()):
            if m.startswith(rm.NEW):
                if m not in fresh:
                    mx += 1
                    fresh[m] = f"{d.prefix}-{mx:06d}"
                target[sk] = fresh[m]
        links = [(sk, m, "rematch", t) for sk, m in target.items() if live.get(sk) != m]
        if links:
            s.createDataFrame(links, "source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP") \
                .createOrReplaceTempView(f"xref_rm_{name}")
            s.sql(f"MERGE INTO lake.golden.{name}_xref t USING xref_rm_{name} s ON t.source_key = s.source_key "
                  "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
        before = {live[sk] for sk in shadow if sk in live}
        retire = before - set(target.values())
        touched = sorted({live[sk] for sk, _, _, _ in links if sk in live} | {m for _, m, _, _ in links})
        # where each retired golden record's records went: all to one golden record is a merge into it
        # (openspec/changes/merged-golden-records); spread over several, its history lists them
        went: dict[str, set] = {}
        for sk, m, _, _ in links:
            if live.get(sk) in retire:
                went.setdefault(live[sk], set()).add(m)
        merged = {m: next(iter(to)) for m, to in went.items() if len(to) == 1}
        for i in range(0, len(touched), 2000):
            chunk = touched[i:i + 2000]
            survive_masters(s, d, chunk, deactivate=retire & set(chunk),
                            merged={a: b for a, b in merged.items() if a in chunk or b in chunk})
        split = {m: to for m, to in went.items() if len(to) > 1}
        if split:
            s.createDataFrame([(str(uuid.uuid4()), m, "records_moved_to", None, ", ".join(sorted(to)), None, d.cfg["version"], t)
                               for m, to in split.items()], s.table(f"lake.golden.{name}_change_log").schema) \
                .writeTo(f"lake.golden.{name}_change_log").append()
        # the old configuration's open review pairs give way to the preview's, in live identifiers
        s.sql(f"UPDATE lake.matched.{name}_pairs SET status = 'superseded', decided_at = current_timestamp() WHERE status = 'open'")
        to_master = {c: target[sk] for sk, c in shadow.items()}
        live_uid = lambda u: "g:" + to_master[u[2:]] if u.startswith("g:") and u[2:] in to_master else u  # noqa: E731
        previewed = [(str(uuid.uuid4()), r) for r in s.table(f"lake.rematch.{name}_pairs").where("decision = 'review'").collect()]
        review = [(i, live_uid(r.left_uid), live_uid(r.right_uid), r.match_probability, r.match_weight, "review",
                   d.cfg["match"]["model_version"], "open", t, None, None) for i, r in previewed]
        review = [r for r in review if r[1] != r[2]]
        if review:
            s.createDataFrame(review, s.table(f"lake.matched.{name}_pairs").schema).writeTo(f"lake.matched.{name}_pairs").append()
            sent = {r[0] for r in review}
            ids = {(r.left_uid, r.right_uid): i for i, r in previewed if i in sent}
            if s.catalog.tableExists(f"lake.rematch.{name}_chains"):  # a preview from before chains has none
                write_chains(s, name, [(c.chain_id, [(p.a, p.b) for p in c.pairs], live_nodes(c.detail, live_uid))
                                       for c in s.table(f"lake.rematch.{name}_chains").collect()], ids, t)
    _drop_shadow(s, name)
    applied = dict(summary["total"], applied=len(links))
    with _db() as c:
        c.execute("UPDATE rematch_run SET status = 'applied', applied_at = now(), "
                  "summary = jsonb_set(coalesce(summary, '{}'::jsonb), '{applied}', %s::jsonb) WHERE id = %s",
                  (json.dumps(applied), run_id))
    print(f"repoio: {name} re-match applied: {len(links)} records moved, {len(retire)} golden records retired", flush=True)
