"""Steward input, highest priority: approved change requests and steward decisions on pairs and quarantine."""
from __future__ import annotations

import json

from pyspark.sql import DataFrame
from pyspark.sql import SparkSession
from pyspark.sql import functions as F

from .domain import Domain
from . import corrections
from .ingest_stage import rerun, restrict
from .master_stage import _next_master, survive_masters
from .model import to_record
from .settings import DB_DSN, KAFKA, SYSTEM_USER, now
from .state import D, GOLDEN_LOCK, RAW_LOCK, model_domain, setup
from .tables import _df

def request_record(d: Domain, payload: dict, form: str) -> dict:
    """A request made from a template holds the model's attribute names; one sent without a template holds the domain
    contract's. Both become the record standardise reads."""
    if form != "model":
        return payload
    return to_record(d, payload, {k: k for k in payload}, list(payload))


# ---------------------------------------------------------------- timer: approved change requests
def _made_before(s: SparkSession, name: str, keys: list[str]) -> dict[str, str]:
    """The master IDs of Create requests written before a restart: applying one again keeps its golden record."""
    if not keys:
        return {}
    rows = s.table(f"lake.golden.{name}_xref").where(F.col("source_key").isin(keys)).select("source_key", "master_id").collect()
    return {r.source_key: r.master_id for r in rows}


def apply_requests(batch: DataFrame, _batch_id: int) -> None:
    if not DB_DSN:
        return
    import psycopg
    s = batch.sparkSession
    with psycopg.connect(DB_DSN) as conn:
        crs = conn.execute("SELECT id, cr_number, domain, type, master_id, payload::text, version, payload_form FROM change_request "
                           "WHERE state = 'Approved' AND domain = ANY(%s) ORDER BY updated_at LIMIT 200",
                           (list(D),)).fetchall()
        by_domain: dict[str, list] = {}
        for cr in crs:
            by_domain.setdefault(cr[2], []).append(cr)
        for name, items in by_domain.items():
            if setup(name) is None:  # applied once the domain has a published model
                continue
            d, t = model_domain(D[name], setup(name)), now()
            with GOLDEN_LOCK:
                mx = _next_master(s, d)
                made = _made_before(s, name, [f"steward:{i[1]}" for i in items if i[3] == "Create"])
                staged, links, deactivate, done_map = [], [], set(), {}
                for cr_id, nr, _dom, typ, master_id, payload, version, form in items:
                    key = f"steward:{nr}"
                    if typ == "Create":
                        master_id = made.get(key)
                        if master_id is None:
                            mx += 1
                            master_id = f"{d.prefix}-{mx:06d}"
                    if typ in ("Create", "Change"):
                        record = request_record(d, json.loads(payload), form)
                        values = restrict(d, d.standardise(record))
                        if typ == "Change":  # only the changed fields are steward values; the rest stays empty
                            given = set(record)
                            values = {c: (values.get(c) if f.get("json") in given or f.get("parent") in given else
                                          ([] if c in d.union_cols else None))
                                      for c, f in [(x["column"], x) for x in d.scalars + d.lists + d.structs]} | \
                                     {k: values[k] for k in d.derived_cols if k in values}
                        staged.append({**values, "source_key": key, "source_system": "steward", "source_id": nr,
                                       "idempotency_key": key, "received_at": t, "dq_failures": [], "staged_at": t})
                        links.append((key, master_id, "steward", t))
                    else:
                        deactivate.add(master_id)
                    done_map[cr_id] = (master_id, version)
                if staged:
                    _df(s, staged, f"lake.staged.{name}").createOrReplaceTempView(f"staged_cr_{name}")
                    s.sql(f"MERGE INTO lake.staged.{name} t USING staged_cr_{name} s ON t.source_key = s.source_key "
                          "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
                if links:
                    s.createDataFrame(links, "source_key STRING, master_id STRING, method STRING, linked_at TIMESTAMP") \
                        .createOrReplaceTempView(f"xref_cr_{name}")
                    s.sql(f"MERGE INTO lake.golden.{name}_xref t USING xref_cr_{name} s ON t.source_key = s.source_key "
                          "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
                known = {r.master_id for r in s.table(f"lake.golden.{name}").select("master_id").collect()}
                targets = sorted({m for m, _ in done_map.values()} & (known | {l[1] for l in links}))
                survive_masters(s, d, targets, deactivate)
                known = {r.master_id for r in s.table(f"lake.golden.{name}").select("master_id").collect()}
            for cr_id, (master_id, version) in done_map.items():
                if master_id in known and conn.execute(
                        "UPDATE change_request SET state = 'Deployed', master_id = coalesce(master_id, %s), version = version + 1, "
                        "updated_at = now() WHERE id = %s AND state = 'Approved' AND version = %s",
                        (master_id, cr_id, version)).rowcount:
                    conn.execute("INSERT INTO change_request_event (change_request_id, actor_id, from_state, to_state, comment) "
                                 "VALUES (%s, %s, 'Approved', 'Deployed', %s)", (cr_id, SYSTEM_USER, f"Applied to {master_id}"))
            conn.commit()


# ---------------------------------------------------------------- timer: steward decisions (pairs, quarantine)
def _master_of(s: SparkSession, d: Domain, uid: str) -> str | None:
    if uid.startswith("g:"):
        return uid[2:]
    rows = s.table(f"lake.golden.{d.name}_xref").where(F.col("source_key") == uid[2:]).select("master_id").collect()
    return rows[0].master_id if rows else None


def _run_again(s: SparkSession, conn, d: Domain, st: dict, target: str, action: str) -> str:
    """correct or reprocess: one held record, or with rule:<id> everything that rule holds."""
    held = s.table(f"lake.quarantine.{d.name}").where(F.col("status") == "open")
    held = held.where(F.array_contains("dq_failures", target[5:])) if target.startswith("rule:") else held.where(F.col("source_key") == target)
    keys = [r.source_key for r in held.select("source_key").distinct().collect()]
    if not keys:
        return "skipped: not held"
    with RAW_LOCK:  # never beside a raw batch staging the same record
        if action == "correct":
            raw = s.table(f"lake.raw.{d.name}").where(F.col("source_key") == target).orderBy(F.desc("received_at"), F.desc("kafka_offset")).first()
            flow = st["flows"].get(raw.source_system) if raw else None
            if flow is None:
                return "skipped: no flow for its source"
            corrections.settle(conn, d.name, target, json.loads(raw.record), flow["mapping"])
            conn.commit()  # stage() reads the corrections on its own connection
        left = rerun(s, d, st, keys)
    return f"{len(keys) - len(left)} passed, {len(left)} still held"


def apply_steward_actions(batch: DataFrame, _batch_id: int) -> None:
    """Decisions stewards recorded in the control plane (steward_action): confirm or reject a possible duplicate pair,
    release, discard, correct or run again a quarantined record. This job is the one writer of the golden tables (ADR-0020)."""
    if not DB_DSN:
        return
    import psycopg
    s = batch.sparkSession
    with psycopg.connect(DB_DSN) as conn:
        acts = conn.execute("SELECT a.id, a.domain, a.kind, a.target, a.action, coalesce(a.comment, ''), u.username FROM steward_action a "
                            "JOIN app_user u ON u.id = a.actor_id WHERE a.applied_at IS NULL AND a.domain = ANY(%s) ORDER BY a.at LIMIT 100",
                            (list(D),)).fetchall()
        for act_id, name, kind, target_raw, action, _comment, who_raw in acts:
            if setup(name) is None:
                continue
            d, t, outcome = model_domain(D[name], setup(name)), now(), action
            target, who = target_raw.replace("'", "''"), who_raw.replace("'", "''")  # SQL string literals
            try:
                if kind == "quarantine" and action in ("correct", "reprocess"):
                    # the stage writes no golden table: the match query masters what passes, as any new record
                    outcome = _run_again(s, conn, D[name], setup(name), target_raw, action)
                    conn.execute("UPDATE steward_action SET applied_at = %s, outcome = %s WHERE id = %s", (t, outcome, act_id))
                    conn.commit()
                    continue
                with GOLDEN_LOCK:
                    if kind == "pair":
                        p = s.table(f"lake.matched.{name}_pairs").where(F.col("pair_id") == target_raw).collect()
                        if not p or p[0].status != "open":
                            outcome = "skipped: pair not open"
                        elif action == "reject":
                            s.sql(f"UPDATE lake.matched.{name}_pairs SET status = 'rejected', decided_at = current_timestamp(), "
                                  f"decided_by = '{who}' WHERE pair_id = '{target}'")
                            outcome = "kept apart"
                        else:
                            a, b = _master_of(s, d, p[0].left_uid), _master_of(s, d, p[0].right_uid)
                            survivor = b if p[0].right_uid.startswith("g:") else a if p[0].left_uid.startswith("g:") else min(a or "", b or "")
                            other = a if survivor == b else b
                            if not a or not b:
                                outcome = "skipped: a record of the pair has no master"
                            elif a != b:
                                # every source record of the other master now belongs to the survivor; the other is deactivated
                                s.sql(f"MERGE INTO lake.golden.{name}_xref t USING (SELECT source_key, '{survivor}' AS master_id, 'steward' AS method, "
                                      f"current_timestamp() AS linked_at FROM lake.golden.{name}_xref WHERE master_id = '{other}') x "
                                      "ON t.source_key = x.source_key WHEN MATCHED THEN UPDATE SET *")
                                survive_masters(s, d, [survivor, other], deactivate={other}, merged={other: survivor})
                                outcome = f"merged {other} into {survivor}"
                            else:
                                outcome = f"already one record ({survivor})"
                            s.sql(f"UPDATE lake.matched.{name}_pairs SET status = 'confirmed', decided_at = current_timestamp(), "
                                  f"decided_by = '{who}' WHERE pair_id = '{target}'")
                    else:
                        q = s.table(f"lake.quarantine.{name}").where((F.col("source_key") == target_raw) & (F.col("status") == "open"))
                        if q.count() == 0:
                            outcome = "skipped: not held"
                        else:
                            if action == "release":
                                # accepted as it is: into staged, then the match query masters it like any new source record
                                cols = [f.name for f in s.table(f"lake.staged.{name}").schema.fields]
                                q.select(*cols).createOrReplaceTempView(f"released_{name}")
                                s.sql(f"MERGE INTO lake.staged.{name} t USING released_{name} r ON t.source_key = r.source_key "
                                      "WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *")
                                s.createDataFrame([(target_raw, target_raw)], "key STRING, value STRING").write.format("kafka") \
                                    .option("kafka.bootstrap.servers", KAFKA).option("topic", f"staged.{name}").save()
                            status = "released" if action == "release" else "discarded"
                            s.sql(f"UPDATE lake.quarantine.{name} SET status = '{status}', resolved_at = current_timestamp(), "
                                  f"resolved_by = '{who}' WHERE source_key = '{target}' AND status = 'open'")
                            outcome = status
            except Exception as e:  # noqa: BLE001 - recorded on the decision, retried by nobody: a steward decides again
                conn.rollback()
                outcome = f"failed: {str(e)[:200]}"
            conn.execute("UPDATE steward_action SET applied_at = %s, outcome = %s WHERE id = %s", (t, outcome, act_id))
            conn.commit()
