sap.ui.define(["repoio/console/util/api", "repoio/console/util/liveFormat"], function (api, F) {
	"use strict";

	/* Data quality tests on the platform (openspec/changes/data-quality-tests-m3): the only caller of /api/v1/dq. The service
	   checks a test, decides who approves it and runs it; the pages show its answers. */
	var URL = "api/v1/dq", PLURAL = { customer: "customers", vendor: "vendors", product: "products", employee: "employees" };

	function body(r) { return r.body; }
	function path(no) { return URL + "/tests/" + no; }
	function run(r) {
		return { d: F.local(r.at).slice(0, 16), day: F.day(r.at), kind: r.kind, version: r.version, pass: typeof r.passRate === "number" ? r.passRate : null, checked: r.checked, failed: r.failed, error: r.error || "" };
	}
	/* The version that runs, else the one being written; "next" is a version that waits beside the running one */
	function test(repoOf) {
		return function (t) {
			var v = t.live || t.open, next = t.live ? t.open : null;
			return { id: "DQ-" + t.id, no: t.id, key: "test_" + t.id, domain: t.domain, level: t.level, repo: t.level === "repository" ? repoOf(t.domain) : "", source: t.source || "",
				schema: "raw", table: t.level === "repository" ? "staged." + t.domain : t.domain, column: t.column, check: t.check, author: "builder",
				status: t.live ? t.paused ? "disabled" : "active" : t.open.status, running: t.running, owner: v.author, reviewer: v.approver || "", version: v.version,
				ar: v.nameAr, en: v.nameEn, params: v.params, threshold: v.threshold, severity: v.severity, reason: v.reason || "", changed: F.day(v.updatedAt),
				open: t.open, live: t.live, next: next, runs: (t.results || []).map(run), versions: t.versions || [], created: F.day(t.createdAt), createdBy: t.createdBy };
		};
	}

	return {
		PLURAL: PLURAL,
		at: F.local,
		tests: function (repoOf) { return api.get(URL + "/tests").then(function (r) { return { settings: r.settings, tests: r.tests.map(test(repoOf)) }; }); },
		test: function (no, repoOf) { return api.get(path(no)).then(test(repoOf)); },
		/* x: { target: {domain, level, source}, column, check } and the panel's name, settings, threshold and severity */
		input: function (x, submit, revision) {
			return { revision: revision, domain: x.target.domain, level: x.target.level, source: x.target.source || null, column: x.column, check: x.check, nameAr: x.ar, nameEn: x.en,
				params: x.params, threshold: x.threshold, severity: x.severity, reason: x.reason || null, submit: !!submit };
		},
		create: function (input) { return api.post(URL + "/tests", input).then(body); },
		save: function (no, input) { return api.put(path(no), input).then(body); },
		preview: function (input) { return api.post(URL + "/tests/preview", input).then(body); },
		approve: function (t) { return api.post(path(t.no) + "/approve", { revision: t.open.revision }); },
		reject: function (t, note) { return api.post(path(t.no) + "/reject", { revision: t.open.revision, note: note }); },
		pause: function (no, paused) { return api.post(path(no) + (paused ? "/pause" : "/resume"), {}); },
		remove: function (no) { return api.del(path(no)); },
		run: function (nos) { return api.post(URL + "/runs", { tests: nos }); },
		failing: function (no) { return api.get(path(no) + "/failing"); }
	};
});
