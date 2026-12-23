sap.ui.define(["repoio/console/util/api"], function (api) {
	"use strict";
	/* Why a run failed, for its own page (openspec/changes/run-error-details): a pull's error and log from the service, which
	   reads them from Airflow; the rows an upload rejected from the ingest API. */
	function time(iso) { return iso ? String(iso).slice(11, 19) : ""; }

	return {
		needs: function (run) { return run.status === "failed" || run.status === "timedOut" || run.rejected > 0; },
		/* { reason, where, log, cut, note } of a failed pull */
		log: function (dagId, runId) {
			return api.get("api/v1/jobs/" + encodeURIComponent(dagId) + "/runs/" + encodeURIComponent(runId) + "/log").then(function (r) {
				var l = r.log || { lines: [] }, e = l.error;
				return { reason: e ? e.message || e.type : "", type: e ? e.type : "", where: e ? e.trace.join("\n") : "", cut: !!l.cut,
					log: l.lines.map(function (x) { return [time(x.at), (x.level || "").toUpperCase(), x.text].filter(Boolean).join("  "); }).join("\n") };
			});
		},
		rows: function (batchId, ar) {
			return api.get("ingest/v1/batches/" + encodeURIComponent(batchId) + "/errors").then(function (list) {
				return (list || []).map(function (x) { return { line: x.line, id: x.sourceId || "", field: x.field || "", text: (ar && x.messageAr) || x.message }; });
			});
		}
	};
});
