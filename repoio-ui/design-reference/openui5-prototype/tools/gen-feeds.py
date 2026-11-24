#!/usr/bin/env python3
"""Generate model/feeds.json — the Feeds page sample (ARCHITECTURE.md §2.7, J13).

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

    # Discussions (ADR-0012): posts to a domain channel, comments, likes, mentions
    def cm(cid, by, at, ar, en, likes=()):
        return {"id": cid, "by": by, "at": at, "ar": ar, "en": en, "likes": list(likes)}

    posts = [
        dict(by="سارة عادل", domain="customers", repo="customer-master", at="2026-11-17 08:40", likes=["أحمد ناصر", "هالة سمير", "كريم فؤاد", "منى فاروق", "محمد"],
             ar="تصحيح صيغة أرقام الموبايل في C4C اتطبّق على 1,240 عميل. لو لسه شايفين رقم بصيغة غلط في منطقتكم، ابعتوه هنا.",
             en="The C4C mobile number format fix is live for 1,240 customers. If you still see a malformed number in your territory, post it here.",
             comments=[cm("C-901", "أحمد ناصر", "2026-11-17 08:55", "تمام، هراجع القاهرة النهارده.", "Great, I'll check Cairo today."),
                       cm("C-902", "محمد", "2026-11-17 09:10", "@سارة عادل ممكن نضيف اختبار جودة على الصيغة عشان ميرجعش تاني؟",
                          "@سارة عادل can we add a data quality test on the format so it doesn't come back?", ["سارة عادل", "منى فاروق", "أحمد ناصر"])]),
        dict(by="أحمد ناصر", domain="customers", repo="customer-master", at="2026-11-16 19:05", likes=["هالة سمير", "سارة عادل", "كريم فؤاد"],
             obj={"kind": "pair", "id": "MP-39013", "title": "محمد منصور", "route": "matches", "args": {"id": "MP-39013"}},
             ar="دمجت محمد منصور بعد ما اتأكدت من المدرسة والموبايل. لو حد عنده معلومة إنهم شخصين مختلفين يقولي قبل بكرة.",
             en="I merged Mohamed Mansour after checking the school and the mobile. If anyone knows they are two different people, tell me before tomorrow.",
             comments=[cm("C-903", "هالة سمير", "2026-11-16 19:40", "نفس الشخص، كان عندي في مهام الميدان الشهر اللي فات.", "Same person — he was in my field tasks last month.")]),
        dict(by="كريم فوزي", domain="products", repo="catalog", at="2026-11-14 11:20", likes=["نور الدين", "محمد", "سارة عادل", "منى حسن"],
             obj={"kind": "workflow", "id": "WF_BOOK_CREATE", "title_en": "Book creation", "title_ar": "إنشاء كتاب", "route": "workflows", "args": {}},
             ar="الإصدار 4 من workflow إنشاء الكتب نزل: بقى فيه فحص ISBN قبل الموافقة.",
             en="Version 4 of the book creation workflow is out: it now checks the ISBN before approval.", comments=[]),
        dict(by="هالة سمير", domain="vendors", repo="vendor-master", at="2026-11-13 10:00", likes=["عمر طارق"],
             ar="@محمد محتاجين نتفق مين يوافق على تغيير الحسابات البنكية للموردين قبل ما نفعّل الـ workflow.",
             en="@محمد we need to agree who approves vendor bank account changes before we switch the workflow on.",
             comments=[cm("C-904", "محمد", "2026-11-13 10:25", "خلينا نخليها data owner الموردين ومعاه المالية كموافقة تانية.",
                          "Let's make it the vendor data owner, with finance as the second approval.", ["هالة سمير"]),
                       cm("C-905", "عمر طارق", "2026-11-13 11:02", "موافق، هحدّث الـ workflow.", "Agreed, I'll update the workflow.")]),
        dict(by="منى فاروق", domain="customers", repo="schools", at="2026-11-12 09:30", likes=["سارة عادل", "طارق عبد الله", "محمد", "أحمد ناصر", "هالة سمير", "كريم فؤاد"],
             ar="اختبارات جودة قائمة المدارس كلها ناجحة الأسبوع ده. شكرًا لفريق المدارس على التنضيف.",
             en="All the school list quality tests passed this week. Thanks to the schools team for the clean-up.", comments=[]),
        dict(by="ياسر جمال", domain="stores", repo="", at="2026-11-10 13:15", likes=["محمد"],
             ar="من أول ديسمبر، فتح أي فرع جديد هيمشي على workflow فتح متجر.",
             en="From 1 December, every new branch opening goes through the store opening workflow.", comments=[]),
    ]
    for i, p in enumerate(posts):
        p["type"] = "post"
        p["actor"] = p.pop("by")
        p.setdefault("obj", None)
        p["followers"] = []
        p["id"] = "PO-%04d" % (720 - i)
        ev.append(p)

    ev.sort(key=lambda e: e["at"], reverse=True)
    n = 0
    for e in ev:
        if e["type"] != "post":
            e["id"] = "EV-%05d" % (48210 - n)
            n += 1
            e["likes"] = rnd.sample(stewards, rnd.choice([0, 0, 1, 2, 3]))
            e["comments"] = []
    # A conversation on the newest merge: I ask, Ahmed answers (a reply to me → the tray)
    merge = next(e for e in ev if e["type"] == "match.merge")
    merge["comments"] = [cm("C-906", "محمد", "2026-11-16 20:02", "@أحمد ناصر الاتنين في نفس المدرسة؟", "@أحمد ناصر are both in the same school?"),
                         cm("C-907", "أحمد ناصر", "2026-11-16 20:15", "أيوه، ونفس الموبايل كمان.", "Yes, and the same mobile too.", ["محمد"])]

    # The notification tray of the signed-in user (ADR-0012): needs you + conversations
    req = {r["id"]: r for r in stew["requests"]}
    pair = {x["id"]: x for x in stew["pairs"]}
    about = {"CR-2026-0601": req["CR-2026-0601"]["records"][0]["name"],
             "MP-40109": " ↔ ".join(r["name"] for r in pair["MP-40109"]["records"]),
             "CR-2026-0676": rows["GR-C-475999"]["name"]}
    notes = [
        {"id": "N-311", "group": "needs", "kind": "approval", "actor": req["CR-2026-0601"]["requester"], "at": "2026-11-17 08:12", "unread": True,
         "args": ["CR-2026-0601"], "about": about["CR-2026-0601"], "target": {"route": "matches", "args": {"id": "CR-2026-0601"}}},
        {"id": "N-310", "group": "needs", "kind": "assigned", "actor": "سارة عادل", "at": "2026-11-16 16:30", "unread": True,
         "args": ["MP-40109"], "about": about["MP-40109"], "target": {"route": "matches", "args": {"id": "MP-40109"}}},
        {"id": "N-309", "group": "needs", "kind": "conflict", "actor": "", "at": "2026-11-16 11:05", "unread": False,
         "args": ["CR-2026-0676"], "about": about["CR-2026-0676"], "target": {"route": "goldenRecord", "args": {"repo": "customer-master", "id": "GR-C-475999"}}},
        {"id": "N-308", "group": "talk", "kind": "reply", "actor": "أحمد ناصر", "at": "2026-11-16 20:15", "unread": True,
         "args": [], "target": {"item": merge["id"], "comment": "C-907"}},
        {"id": "N-307", "group": "talk", "kind": "likes", "actor": "سارة عادل", "at": "2026-11-17 09:20", "unread": True,
         "args": [3], "target": {"item": "PO-0720", "comment": "C-902"}},
        {"id": "N-306", "group": "talk", "kind": "mention", "actor": "هالة سمير", "at": "2026-11-13 10:00", "unread": False,
         "args": [], "target": {"item": "PO-0717"}},
    ]
    out = {"_comment": " ".join(__doc__.strip().split("\n\n")[1].split()), "now": NOW, "lastVisit": LAST_VISIT,
           "me": stew["me"], "follows": {"domains": ["customers"], "records": ["GR-C-000184"]}, "saved": [], "events": ev,
           "notifications": notes}
    with open(os.path.join(ROOT, "feeds.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    by = {}
    for e in ev:
        by[e["domain"]] = by.get(e["domain"], 0) + 1
    print("feeds.json:", len(ev), "events", by)


if __name__ == "__main__":
    main()
