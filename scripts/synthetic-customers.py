#!/usr/bin/env python3
"""Write N made-up customer accounts in the C4C upload format, for load tests.

    python3 scripts/synthetic-customers.py 1000000 > synthetic-1m.csv
    python3 scripts/synthetic-customers.py 1000 --seed 7 -o synthetic-1k.csv

Every row is invented: ids start with SYN-, e-mails use the reserved example.invalid domain and names are drawn
from short word lists. It is never customer data. About 8% of accounts are near duplicates of an earlier one
(a letter changed, spaces in the phone, no e-mail) so matching has work to do, and about 3% miss a required
field or carry a bad phone so the data-quality rules hold them. Some accounts have a second sales-area line.

Spec: openspec/changes/performance-baseline. Not run at 1M in CI: CI uses a few thousand rows.
"""
import argparse
import csv
import random
import sys

HEADER = ["Account ID", "Name", "Account Type", "Mobile", "E-Mail", "State", "City",
          "Sales Organization", "Distribution Channel", "Division"]
KINDS = ["مكتبة", "مدرسة", "دار", "مركز", "شركة", "أكاديمية"]
WORDS = ["النور", "الأمل", "المعرفة", "الفجر", "الرواد", "المستقبل", "الحكمة", "القلم", "الشروق", "الإبداع",
         "الهدى", "الأوائل", "النجاح", "الرسالة", "البيان", "الضياء", "التميز", "الوفاء", "السلام", "الياسمين"]
SUFFIX = ["", "", "", " للغات", " الحديثة", " الدولية", " للنشر", " للتوزيع"]
CITIES = [("01", "القاهرة"), ("02", "الجيزة"), ("03", "الإسكندرية"), ("04", "المنصورة"), ("05", "أسيوط"),
          ("06", "طنطا"), ("07", "الزقازيق"), ("08", "سوهاج")]
TYPES = ["02", "05", "06"]
SALES = [("1000", "10", "01"), ("1000", "20", "01"), ("2000", "10", "02"), ("2000", "20", "02")]
SWAPS = {"ة": "ه", "أ": "ا", "ى": "ي", "إ": "ا"}


def account(rng, i):
    name = f"{rng.choice(KINDS)} {rng.choice(WORDS)}{rng.choice(SUFFIX)}"
    mobile = f"01{rng.choice('0125')}{rng.randrange(10**8):08d}"
    state, city = rng.choice(CITIES)
    return {"Account ID": f"SYN-{i:07d}", "Name": name, "Account Type": rng.choice(TYPES), "Mobile": mobile,
            "E-Mail": f"acct{i}@example.invalid", "State": state, "City": city}


def near_duplicate(rng, base, i):
    a = dict(base, **{"Account ID": f"SYN-{i:07d}"})
    name = a["Name"]
    hits = [k for k in SWAPS if k in name]
    k = rng.choice(hits) if hits else None
    a["Name"] = name.replace(k, SWAPS[k], 1) if k else name + " "
    m = a["Mobile"]
    a["Mobile"] = rng.choice([f"{m[:4]} {m[4:7]} {m[7:]}", "+2" + m, m])
    a["E-Mail"] = rng.choice(["", a["E-Mail"]])
    return a


def held(rng, a):
    what = rng.randrange(3)
    if what == 0:
        a["Name"] = ""
    elif what == 1:
        a["Mobile"] = "12"
    else:
        a["E-Mail"] = "not-an-email"
    return a


def rows(n, seed, dup_share, held_share):
    rng = random.Random(seed)
    recent = []
    for i in range(1, n + 1):
        if recent and rng.random() < dup_share:
            a = near_duplicate(rng, rng.choice(recent), i)
        else:
            a = account(rng, i)
            recent.append(a)
            if len(recent) > 5000:
                recent.pop(rng.randrange(len(recent)))
        if rng.random() < held_share:
            a = held(rng, dict(a))
        areas = rng.sample(SALES, 2 if rng.random() < 0.15 else 1)
        for org, channel, division in areas:
            yield dict(a, **{"Sales Organization": org, "Distribution Channel": channel, "Division": division})


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("n", type=int, help="number of accounts (rows are a bit more: some accounts have two sales areas)")
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--duplicates", type=float, default=0.08, help="share of near duplicates (default 0.08)")
    p.add_argument("--held", type=float, default=0.03, help="share the rules hold (default 0.03)")
    p.add_argument("-o", "--out", help="file to write (default: standard output)")
    a = p.parse_args()
    out = open(a.out, "w", newline="", encoding="utf-8") if a.out else sys.stdout
    w = csv.DictWriter(out, fieldnames=HEADER, lineterminator="\n")
    w.writeheader()
    for r in rows(a.n, a.seed, a.duplicates, a.held):
        w.writerow(r)
    if a.out:
        out.close()


if __name__ == "__main__":
    main()
