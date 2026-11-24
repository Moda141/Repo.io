#!/usr/bin/env python3
"""Copy the OpenAPI documents of the console's API reference into docs/site/api/.

Source: repoio-ui/design-reference/openui5-prototype/webapp/model/apidocs.json
(one OpenAPI 3.1 document per API). Delivery-tracking fields (x-milestone,
x-repoio.milestone / status) and the console's sample-content note are dropped:
the docs describe the API, not its schedule.
"""
import json, os, re
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, "repoio-ui/design-reference/openui5-prototype/webapp/model/apidocs.json")
OUT = os.path.join(HERE, "api")


def scrub(o):
    if isinstance(o, dict):
        return {k: scrub(v) for k, v in o.items() if k not in ("x-milestone",)}
    if isinstance(o, list):
        return [scrub(v) for v in o]
    if isinstance(o, str):
        return re.sub(r"\n*>\s*Sample documentation in the console prototype\.[^\n]*", "", o).strip() if "Sample documentation" in o else o
    return o


def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith(".json"):
            os.remove(os.path.join(OUT, f))
    docs = json.load(open(SRC, encoding="utf-8"))["docs"]
    for i, d in enumerate(docs):
        d = scrub(d)
        x = d.get("x-repoio", {})
        d["x-repoio"] = {k: v for k, v in x.items() if k not in ("milestone", "status")}
        d["x-repoio"]["order"] = i
        json.dump(d, open(os.path.join(OUT, x["id"] + ".json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(x["id"])


if __name__ == "__main__":
    main()
