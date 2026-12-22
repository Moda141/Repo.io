"""The customer gate suite on Great Expectations (GE owns DQ — CLAUDE.md §4). Row-level results: a record that fails
a `hold` expectation goes to quarantine; `flag` failures continue and lower the quality score."""
from __future__ import annotations

import great_expectations as gx
from great_expectations.data_context.types.base import ProgressBarsConfig
import pandas as pd

from . import dq_tests

_KIND = {
    "not_null": lambda e: gx.expectations.ExpectColumnValuesToNotBeNull(column=e["column"]),
    "equals_true": lambda e: gx.expectations.ExpectColumnValuesToBeInSet(column=e["column"], value_set=[True]),
    "min": lambda e: gx.expectations.ExpectColumnValuesToBeBetween(column=e["column"], min_value=e["value"]),
    "regex": lambda e: gx.expectations.ExpectColumnValuesToMatchRegex(column=e["column"], regex=e["value"]),
}


class Gate:
    def __init__(self, cfg: dict, tests: list[dict] | None = None):
        """The model's own expectations, then the stewards' tests (dq_tests.gate_tests) over their prepared columns."""
        self.tests = {dq_tests.key(t): t for t in tests or []}
        self.expectations = cfg["dq"]["expectations"] + [{"id": k, "severity": t["gate"]} for k, t in self.tests.items()]
        self.context = gx.get_context(mode="ephemeral")
        # no progress bars: one "Calculating Metrics" line per micro-batch filled the log (openspec/changes/stream-restart)
        self.context.variables.progress_bars = ProgressBarsConfig(globally=False, metric_calculations=False)
        ds = self.context.data_sources.add_pandas("staged")
        self.batch_def = ds.add_dataframe_asset("customer").add_batch_definition_whole_dataframe("micro_batch")
        self.suite = gx.ExpectationSuite(name="customer_gate")
        self.ids = []
        for e in self.expectations:
            test = self.tests.get(e["id"])
            self.suite.add_expectation(dq_tests.expectation(test, e["id"]) if test else _KIND[e["kind"]](e))
            self.ids.append(e["id"])
        self.suite = self.context.suites.add(self.suite)

    def run(self, df: pd.DataFrame) -> pd.DataFrame:
        """Adds dq_failures (list of expectation ids), dq_hold (bool) and quality_score (0–100)."""
        df = df.reset_index(drop=True)
        failures: list[list[str]] = [[] for _ in range(len(df))]
        if len(df):
            seen = df.assign(**{k: dq_tests.prepare(t, df) for k, t in self.tests.items()})
            batch = self.batch_def.get_batch(batch_parameters={"dataframe": seen})
            res = batch.validate(self.suite, result_format={"result_format": "COMPLETE"})
            for r in res.results:
                eid = self._id_for(r)
                why = dq_tests.raised(r)
                if why:  # nothing is held by a check that could not run; the log says which
                    print(f"repoio: data quality check {eid} could not run: {why}", flush=True)
                for i in (r.result or {}).get("unexpected_index_list") or []:
                    failures[int(i)].append(eid)
        holds = {e["id"] for e in self.expectations if e["severity"] == "hold"}
        n = len(self.expectations)
        df["dq_failures"] = failures
        df["dq_hold"] = [bool(holds.intersection(f)) for f in failures]
        df["quality_score"] = [round(100.0 * (n - len(set(f))) / n, 1) for f in failures]
        return df

    def _id_for(self, r) -> str:
        cfg = r.expectation_config
        for e, exp in zip(self.expectations, self.suite.expectations):
            if exp.id == cfg.id:
                return e["id"]
        return cfg.type
