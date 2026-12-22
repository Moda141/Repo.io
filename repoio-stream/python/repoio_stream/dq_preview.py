"""Tries a data quality test on a sample (openspec/changes/data-quality-tests-m3): the gate's own code on values the
service read for its caller. Answers which of them fail, by position: this side reads no record, and the service masks
what it shows. Inside the platform's network only, no published port."""
from __future__ import annotations

from http.server import BaseHTTPRequestHandler
from http.server import ThreadingHTTPServer
import json
import os
import threading

import pandas as pd

from . import dq_tests
from .control import _db, list_values
from .dq import Gate

PORT = int(os.environ.get("REPOIO_DQ_PREVIEW_PORT", "8090"))
MAX_BYTES = 20_000_000
_ONE = threading.Lock()


def evaluate(test: dict, rows: list[dict]) -> dict:
    """{checked, failed: [positions]} for the test over the rows ({column: value})."""
    t = dict(test, id=0, gate="flag")
    df = pd.DataFrame([{c: r.get(c) for c in dq_tests.columns(t)} for r in rows], columns=dq_tests.columns(t), dtype="object")
    if df.empty:
        return {"checked": 0, "failed": []}
    out = Gate({"dq": {"expectations": []}}, [t]).run(df)
    checked = len(df) if t["check"] == "notNull" else int(dq_tests.prepare(t, df).notna().sum())
    return {"checked": checked, "failed": [i for i, f in enumerate(out["dq_failures"]) if f]}


def answer(body: dict) -> tuple[int, dict]:
    test = body["test"]
    if test["check"] in dq_tests.TABLE_CHECKS:
        return 400, {"error": "A check on the whole table is measured by a run, not on a sample."}
    if test["check"] == "inList":
        with _db() as c:
            test["values"] = list_values(c, test["params"].get("list"), test.get("source"))
    why = dq_tests.problem(test)
    if why:
        return 400, {"error": why[0].upper() + why[1:] + "."}
    with _ONE:
        return 200, evaluate(test, body["rows"])


class _Handler(BaseHTTPRequestHandler):
    def do_POST(self):  # noqa: N802 - the name http.server calls
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if self.path != "/evaluate" or not 0 < size <= MAX_BYTES:
                code, out = 404 if self.path != "/evaluate" else 413, {"error": "Send a test and its rows to /evaluate."}
            else:
                code, out = answer(json.loads(self.rfile.read(size)))
        except (KeyError, TypeError, ValueError) as e:
            code, out = 400, {"error": f"The test cannot be read: {e}"}
        except Exception as e:  # noqa: BLE001 - answered to the service; the worker goes on
            print(f"repoio: data quality preview failed: {type(e).__name__}", flush=True)
            code, out = 500, {"error": "The test could not run on the sample."}
        data = json.dumps(out).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):  # one line per call filled the log
        pass


def serve() -> None:
    server = ThreadingHTTPServer(("0.0.0.0", PORT), _Handler)
    threading.Thread(target=server.serve_forever, name="dq-preview", daemon=True).start()
    print(f"repoio: data quality previews on port {PORT}", flush=True)
