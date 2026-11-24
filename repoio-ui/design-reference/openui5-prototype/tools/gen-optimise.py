#!/usr/bin/env python3
"""Generate model/optimise.json — the decision optimisation sample (ADR-0013).

Sample values only. In the product these inputs come from the M3 jobs: the labelled pairs and
their Splink scores (the match quality set), the pair volume per score band from the last full
re-match, the blocking candidates measured by the training job (comparison counts and the true
pairs each captures), the stewards' grants, capacity and out-of-office from the user directory,
and the connected components of the pair graph from the match stage. The solvers run server-side
(OR-Tools); the console only shows their proposals.

Deterministic. Calibration (isotonic regression, pool-adjacent-violators) is computed here, as the
API would, so the page only applies the business costs.
"""
import json
import os
import random

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "webapp", "model")
BANDS = [round(0.50 + i * 0.01, 2) for i in range(50)]       # score bands 0.50 … 0.99


def load(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return json.load(f)


def pav(xs, ys):
    """Isotonic (non-decreasing) regression of ys on sorted xs — pool adjacent violators."""
    blocks = [[y, 1.0] for y in ys]
    i = 0
    while i < len(blocks) - 1:
        if blocks[i][0] / blocks[i][1] > blocks[i + 1][0] / blocks[i + 1][1]:
            blocks[i][0] += blocks[i + 1][0]
            blocks[i][1] += blocks[i + 1][1]
            del blocks[i + 1]
            i = max(i - 1, 0)
        else:
            i += 1
    out = []
    for s, n in blocks:
        out += [s / n] * int(n)
    return out


# ADR-0019: waiting tasks of the Customer create (C4C) v1 steward review step (owner = SLA owner, handler = who works on it),
# the team members and the step's completed durations in hours (60 tasks: 12 within 8 h, 36 within 1 day, 55 within 2, 59 within 3).
APPROVALS = {'_comment': "ADR-0019 sample: the waiting tasks of the published Customer create (C4C) v1 steward review step, the team's members and the step's "
             'history. In the product: GET /workflows/{id}/versions/{v}/steps/{step}/tasks, POST /workflows/assignment-proposals (CP-SAT in '
             'repoio-service), GET .../steps/{step}/durations. owner = accountable for the SLA; handler = who works on it now.',
 'version': 1,
 'team': 'customer_stewards',
 'lead': 'سارة عادل',
 'domain': 'customers',
 'slaHours': 72,
 'started30': 214,
 'target': 90,
 'options': [{'key': 'PT8H', 'hours': 8},
             {'key': 'P1D', 'hours': 24},
             {'key': 'P2D', 'hours': 48},
             {'key': 'P3D', 'hours': 72},
             {'key': 'P5D', 'hours': 120}],
 'members': [{'name': 'سارة عادل', 'domains': ['customers'], 'capacity': 5, 'ooo': False},
             {'name': 'منى فاروق', 'domains': ['customers'], 'capacity': 4, 'ooo': False},
             {'name': 'كريم فؤاد', 'domains': ['customers'], 'capacity': 4, 'ooo': True, 'delegate': ''},
             {'name': 'حسام الدين', 'domains': ['customers'], 'capacity': 4, 'ooo': False}],
 'tasks': [{'cr': 'CR-2026-0518',
            'requester': 'طارق عبد الله',
            'age': 3.4,
            'owner': 'كريم فؤاد',
            'handler': '',
            'via': '',
            'records': ['GR-C-000412']},
           {'cr': 'CR-2026-0521',
            'requester': 'دينا فاروق',
            'age': 2.1,
            'owner': 'سارة عادل',
            'handler': 'منى فاروق',
            'via': 'delegation',
            'records': ['GR-C-000184']},
           {'cr': 'CR-2026-0525',
            'requester': 'طارق عبد الله',
            'age': 1.7,
            'owner': 'حسام الدين',
            'handler': 'سارة عادل',
            'via': 'assigned',
            'records': ['GR-C-000233']},
           {'cr': 'CR-2026-0530',
            'requester': 'دينا فاروق',
            'age': 0.6,
            'owner': 'منى فاروق',
            'handler': 'منى فاروق',
            'via': '',
            'records': ['GR-C-000377']},
           {'cr': 'CR-2026-0533', 'requester': 'حسام الدين', 'age': 2.6, 'owner': '', 'handler': '', 'via': '', 'records': ['GR-C-000519']},
           {'cr': 'CR-2026-0536',
            'requester': 'طارق عبد الله',
            'age': 1.9,
            'owner': '',
            'handler': '',
            'via': '',
            'records': ['GR-C-000602'],
            'earlier': ['منى فاروق']},
           {'cr': 'CR-2026-0538', 'requester': 'دينا فاروق', 'age': 1.2, 'owner': '', 'handler': '', 'via': '', 'records': ['GR-C-000655']},
           {'cr': 'CR-2026-0540', 'requester': 'طارق عبد الله', 'age': 0.8, 'owner': '', 'handler': '', 'via': '', 'records': ['GR-C-000377']},
           {'cr': 'CR-2026-0541', 'requester': 'دينا فاروق', 'age': 0.3, 'owner': '', 'handler': '', 'via': '', 'records': ['GR-C-000701']}],
 'durations': [3,
               5,
               6,
               7,
               7,
               8,
               8,
               8,
               6,
               4,
               5,
               7,
               10,
               12,
               13,
               14,
               15,
               16,
               17,
               18,
               18,
               19,
               20,
               20,
               21,
               21,
               22,
               22,
               23,
               23,
               24,
               24,
               24,
               11,
               13,
               15,
               26,
               28,
               29,
               30,
               31,
               32,
               33,
               34,
               35,
               36,
               37,
               38,
               40,
               41,
               42,
               44,
               45,
               46,
               48,
               52,
               60,
               66,
               71,
               97]}

def main():
    rules = load("rules.json")
    model = next(m for m in rules["models"] if m["repo"] == "customer-master")
    rnd = random.Random(20261122)
    share = {"teacher": 0.55, "retailer": 0.15, "callCenter": 0.20, "student": 0.07, "charityStudent": 0.03}
    # How over-confident the raw score is per segment (shared phones make teachers and students look alike)
    bias = {"teacher": 0.10, "retailer": 0.04, "callCenter": 0.06, "student": 0.14, "charityStudent": 0.16}
    monthly = model["stats"]["pairs"]                       # candidate pairs per band in the last full re-match (30 days)
    thresholds = {}
    for seg in model["segments"]:
        k = seg["key"]
        daily = [round(v * share[k] / 30.0, 2) for v in monthly]
        # Labelled pairs: sampled across bands; truth drawn from a true rate below the raw score
        lab = []
        for _ in range(520):
            s = rnd.choice(BANDS)
            true_rate = s ** (1 + bias[k] * 12)
            lab.append([s, 1 if rnd.random() < true_rate else 0])
        lab.sort()
        cal = pav([x[0] for x in lab], [x[1] for x in lab])
        calib = []
        for b in BANDS:
            v = [c for (s, _), c in zip(lab, cal) if s == b]
            calib.append(round(sum(v) / len(v), 4) if v else None)
        for i in range(len(calib)):                          # fill empty bands from the neighbours (still monotone)
            if calib[i] is None:
                prev = next((calib[j] for j in range(i - 1, -1, -1) if calib[j] is not None), 0.0)
                calib[i] = prev
        rel = []
        for g in range(10):                                  # reliability table: 10 groups of 0.05
            sub = [x for x in lab if 0.50 + g * 0.05 <= x[0] < 0.55 + g * 0.05 - 1e-9]
            if sub:
                rel.append({"from": round(0.50 + g * 0.05, 2), "score": round(sum(x[0] for x in sub) / len(sub), 3),
                            "observed": round(sum(x[1] for x in sub) / len(sub), 3), "n": len(sub)})
        gap = max(abs(r["score"] - r["observed"]) for r in rel)
        ece = sum(abs(r["score"] - r["observed"]) * r["n"] for r in rel) / sum(r["n"] for r in rel)   # expected calibration error
        thresholds[k] = {"labelled": len(lab), "matches": sum(x[1] for x in lab), "daily": daily, "calibrated": calib,
                         "reliability": rel, "maxGap": round(gap, 3), "ece": round(ece, 3)}

    # Blocking candidates (measured by the training job on real data; per micro-batch of 5 000 records)
    cands = [
        {"key": "name_state", "fields": ["name_first_token", "state_id"], "comparisons": 1_420_000, "p": 0.58},
        {"key": "phones", "fields": ["phones"], "comparisons": 310_000, "p": 0.71},
        {"key": "national_id", "fields": ["national_id"], "comparisons": 24_000, "p": 0.22},
        {"key": "name", "fields": ["name_first_token"], "comparisons": 9_800_000, "p": 0.86},
        {"key": "mobile_territory", "fields": ["mobile_1", "main_territory_id"], "comparisons": 260_000, "p": 0.52},
        {"key": "parent_state", "fields": ["parent_name_std", "state_id"], "comparisons": 380_000, "p": 0.27},
        {"key": "name_territory", "fields": ["name_first_token", "main_territory_id"], "comparisons": 520_000, "p": 0.49},
        {"key": "email", "fields": ["email"], "comparisons": 41_000, "p": 0.12},
    ]
    n_true = 412
    for c in cands:
        c["captured"] = []
    for i in range(n_true):
        has_phone = rnd.random() < 0.82
        for c in cands:
            p = c["p"]
            if c["key"] in ("phones", "mobile_territory"):
                p = (p / 0.82) if has_phone else 0.0
            if c["key"] == "name" and rnd.random() < 0.1:
                p = 0.0
            if rnd.random() < min(p, 1.0):
                c["captured"].append(i)
    for c in cands:
        del c["p"]
    blocking = {"customer-master": {"budget": 2_500_000, "truePairs": n_true, "batch": 5000,
                                    "current": [["name_first_token", "state_id"], ["phones"], ["national_id"]], "candidates": cands}}

    # Stewards on the customer domain (grants, daily capacity, out of office — from the user directory)
    stewards = [
        {"name": "سارة عادل", "domains": ["customers"], "capacity": 12, "ooo": False},
        {"name": "أحمد ناصر", "domains": ["customers"], "capacity": 10, "ooo": False},
        {"name": "هالة سمير", "domains": ["vendors"], "capacity": 10, "ooo": False},
        {"name": "كريم فؤاد", "domains": ["customers"], "capacity": 10, "ooo": True},
        {"name": "منى فاروق", "domains": ["customers"], "capacity": 8, "ooo": False},
        {"name": "محمد", "domains": ["customers", "vendors", "products"], "capacity": 6, "ooo": False},
    ]

    # Conflicting components of the pair graph (weights are Splink match weights, log2 odds)
    def comp(cid, seg, title_en, title_ar, why_en, why_ar, recs, edges, must=(), cannot=()):
        return {"id": cid, "segment": seg, "en": title_en, "ar": title_ar, "whyEn": why_en, "whyAr": why_ar, "records": recs,
                "edges": [{"a": a, "b": b, "w": w, "prob": round(1 / (1 + 2 ** (-w)), 3)} for a, b, w in edges],
                "must": [list(x) for x in must], "cannot": [list(x) for x in cannot]}
    clusters = [
        comp("CL-7012", "teacher", "Teachers sharing a school phone", "معلمون يشتركون في تليفون مدرسة",
             "B and C share the school landline, so closure chains A to C.",
             "B وC يشتركان في تليفون المدرسة الأرضي، فالربط المتسلسل يوصل A بـ C.",
             [{"id": "GR-C-004512", "name": "أحمد محمود السيد", "src": "golden", "info": "01099990000 · الجيزة"},
              {"id": "C4C-1186402", "name": "أحمد محمود السيد", "src": "c4c", "info": "01001234567 · 0233451120"},
              {"id": "C4C-1192207", "name": "محمود السيد علي", "src": "c4c", "info": "0233451120 · الجيزة"},
              {"id": "ERP-0050871", "name": "أحمد محمود", "src": "s4", "info": "01001234567"}],
             [(0, 1, 9.2), (1, 2, 3.1), (0, 2, -6.5), (3, 0, 4.0), (3, 1, 2.5), (3, 2, -4.0)]),
        comp("CL-7019", "charityStudent", "Siblings on one guardian phone", "إخوة على تليفون ولي أمر واحد",
             "Three children share the guardian's mobile; only one of them appears twice.",
             "ثلاثة أطفال يشتركون في موبايل ولي الأمر، وواحد منهم فقط مكرر.",
             [{"id": "GR-C-813300", "name": "يوسف خالد عبد الله", "src": "golden", "info": "01155550123 · ولي الأمر: خالد عبد الله"},
              {"id": "ERP-0071144", "name": "يوسف خالد", "src": "s4", "info": "01155550123"},
              {"id": "C4C-1203311", "name": "مريم خالد عبد الله", "src": "c4c", "info": "01155550123 · ولي الأمر: خالد عبد الله"},
              {"id": "C4C-1203312", "name": "عمر خالد عبد الله", "src": "c4c", "info": "01155550123 · ولي الأمر: خالد عبد الله"}],
             [(0, 1, 8.1), (0, 2, 2.6), (1, 2, -3.0), (2, 3, 2.8), (0, 3, -2.5), (1, 3, -1.0)], cannot=[(2, 3)]),
        comp("CL-7026", "retailer", "A bookshop and its branches", "مكتبة وفروعها",
             "The branches share the head office's tax number but are separate outlets: a relationship, not a merge.",
             "الفروع تشترك في الرقم الضريبي مع المركز الرئيسي لكنها منافذ منفصلة: علاقة وليست دمجًا.",
             [{"id": "GR-C-120044", "name": "مكتبة النور", "src": "golden", "info": "ض.ر 512-338-771 · المعادي"},
              {"id": "ERP-0010442", "name": "مكتبة النور للنشر والتوزيع", "src": "s4", "info": "ض.ر 512-338-771 · المعادي"},
              {"id": "C4C-0981201", "name": "مكتبة النور - فرع مدينة نصر", "src": "c4c", "info": "ض.ر 512-338-771 · مدينة نصر"},
              {"id": "C4C-0981207", "name": "مكتبة النور - فرع الدقي", "src": "c4c", "info": "ض.ر 512-338-771 · الدقي"}],
             [(0, 1, 7.0), (0, 2, 2.2), (0, 3, 2.0), (2, 3, -3.5), (1, 2, -2.5), (1, 3, -2.5)], must=[(0, 1)]),
    ]

    out = {"_comment": " ".join(__doc__.strip().split("\n\n")[1].split()),
           "bands": BANDS, "costs": {"falseMerge": 50, "falseSplit": 10, "review": 1, "capacity": 25, "fmCeiling": 0.5},
           "thresholds": {"customer-master": thresholds}, "blocking": blocking, "stewards": stewards, "clusters": clusters,
           "approvals": APPROVALS}
    with open(os.path.join(ROOT, "optimise.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("optimise.json:", {k: (v["labelled"], v["matches"], v["maxGap"], v["ece"], round(sum(v["daily"]))) for k, v in thresholds.items()},
          [(c["key"], len(c["captured"])) for c in cands])


if __name__ == "__main__":
    main()
