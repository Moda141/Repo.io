#!/usr/bin/env python3
"""Generate model/feeds.json — the Feeds page sample (README §2.7, J13).

Sample values only. In the product: the `activity` table is a control-plane read-model
fanned out from events the platform already emits (ChangeRequest transitions,
changes.<entity>, match confirmations, workflow versions, relationship changes) — no new
event pipeline — and GET /feeds/activity returns only events of domains the caller holds a
grant for (server-side). Follows and saved items are per-user preferences in the control
plane. Announcements are not copied here: the page reads the same published announcements
as Administration → Announcements and the Home strip.

Deterministic: every event is derived from the other sample models (stewardship.json,
golden.json, workflows.json), so each card opens a record, pair or workflow that exists.
"""
import json
import os
import random

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "webapp", "model")
NOW = "2026-11-17 09:30"
SINCE = "2026-10-25"          # older golden-field changes stay in the audit log only
LAST_VISIT = "2026-11-15 18:00"


def load(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return json.load(f)


def main():
    stew, gold, wfs, data = load("stewardship.json"), load("golden.json"), load("workflows.json"), load("sample-data.json")
    rnd = random.Random(20261117)
    stewards = ["سارة عادل", "أحمد ناصر", "هالة سمير", "كريم فؤاد", "محمد", "منى فاروق"]
    repos = data["repos"]
    ev = []

    def add(**e):
        e.setdefault("repo", "")
        e["domain"] = repos[e["repo"]]["domainId"] if e["repo"] in repos else e.get("domain", "")
        # people who follow the object (shown like "liked by" on the card)
        e["followers"] = rnd.sample(stewards, rnd.randint(0, 4))
        ev.append(e)

    # Match decisions (match confirmations, J5)
    for d in stew["decided"]:
        add(type="match." + d["decision"], at=d["at"], actor=d["by"], repo="customer-master",
            obj={"kind": "pair", "id": d["id"], "title": d["names"], "route": "matches", "args": {"id": d["id"]}},
            note=d.get("note", ""), prob=d.get("prob"), segment=d.get("segment", ""))

    g = gold["repos"]["customer-master"]
    rows = {r["id"]: r for r in g["rows"]}
    for gid, x in g["details"].items():
        r = rows.get(gid, {})
        title, sub = r.get("name", gid), r.get("stateName", "")
        # Change requests on the record (submitted; the step shows where it is now)
        for q in x.get("requests", []):
            add(type="request.submitted", at=q["at"] + " " + "%02d:%02d" % (rnd.randint(8, 17), rnd.randint(0, 59)), actor=q["by"],
                repo="customer-master", obj={"kind": "record", "id": gid, "title": title, "sub": sub, "route": "goldenRecord",
                                             "args": {"repo": "customer-master", "id": gid}},
                cr=q["id"], field=q["what"], step=q["step"])
        # Golden field changes (survivorship applied a source value)
        for h in x.get("history", []):
            if h["at"] < SINCE or h["at"] > NOW:
                continue
            add(type="golden.changed", at=h["at"], actor="", repo="customer-master",
                obj={"kind": "record", "id": gid, "title": title, "sub": sub, "route": "goldenRecord", "args": {"repo": "customer-master", "id": gid}},
                field=h["col"], old=h["old"], new=h["new"], source=h["source"], rule=h["rule"], version=h["version"], cr=h.get("cr", ""))
        for rel in x.get("relationships", []):
            if rel["since"] < "2026-01-01" or rel["type"] == "same_as":
                continue
            add(type="relationship.added", at=rel["since"] + " 10:00", actor=rnd.choice(stewards), repo="customer-master",
                obj={"kind": "record", "id": gid, "title": title, "sub": sub, "route": "goldenRecord", "args": {"repo": "customer-master", "id": gid}},
                relType=rel["type"], target=rel["targetName"])

    # Workflow versions (published / sent for review / retired) — every domain has some
    for w in wfs["workflows"]:
        if w["status"] == "draft":
            continue
        add(type="workflow." + w["status"], at=w["changed"], actor=w["owner"], domain=w["domain"],
            obj={"kind": "workflow", "id": w["id"], "title_en": w["en"], "title_ar": w["ar"], "route": "workflows", "args": {}},
            version=w["version"], steps=w["steps"], writeback=bool(w.get("writeback")))

    ev.sort(key=lambda e: e["at"], reverse=True)
    for i, e in enumerate(ev):
        e["id"] = "EV-%05d" % (48210 - i)
    out = {"_comment": " ".join(__doc__.strip().split("\n\n")[1].split()), "now": NOW, "lastVisit": LAST_VISIT,
           "me": stew["me"], "follows": {"domains": ["customers"], "records": ["GR-C-000184"]}, "saved": [], "events": ev}
    with open(os.path.join(ROOT, "feeds.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    by = {}
    for e in ev:
        by[e["domain"]] = by.get(e["domain"], 0) + 1
    print("feeds.json:", len(ev), "events", by)


if __name__ == "__main__":
    main()
