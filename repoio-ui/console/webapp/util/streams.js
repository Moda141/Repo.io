sap.ui.define(["repoio/console/util/api", "repoio/console/util/liveFormat"], function (api, F) {
	"use strict";
	/* The mastering job's streams, one per domain (GET /api/v1/streams, openspec/changes/stream-status), as the page shows them:
	   the two queries of a domain are one stream with four stages. */
	var STAGES = { ingest: ["standardise", "dq"], master: ["match", "survivorship"] }, WORST = ["failed", "stopped", "running"], SLOT = 300000, SLOTS = 12;

	function latest(parts, key) { return parts.map(function (p) { return p[key]; }).filter(Boolean).sort().pop() || ""; }

	/* The last hour in 5 minute slots, the newest last; a slot without a report stays empty */
	function hour(history, now) {
		var by = {}, last = Math.floor(now / SLOT), out = [];
		history.forEach(function (h) { by[Math.floor(Date.parse(h.at) / SLOT)] = h.records; });
		for (var i = SLOTS - 1; i >= 0; i--) { out.push(by[last - i] === undefined ? null : by[last - i]); }
		return out;
	}

	function stream(s, now) {
		var status = WORST.filter(function (w) { return s.parts.some(function (p) { return p.state === w; }); })[0] || "stopped",
			ingest = s.parts.filter(function (p) { return p.part === "ingest"; })[0] || {},
			waiting = s.parts.reduce(function (n, p) { return n + p.waiting; }, 0),
			slowest = s.parts.reduce(function (m, p) { return p.waiting && p.rate ? Math.max(m, p.waiting / p.rate) : m; }, 0),
			failed = s.parts.filter(function (p) { return p.error; })[0] || {};
		return { domain: s.domain, name: F.NAME[s.domain], from: "raw." + s.domain, to: "golden." + s.domain, status: status,
			busy: s.parts.some(function (p) { return p.busy; }), waiting: waiting, catchUp: Math.round(slowest), batchAt: latest(s.parts, "batchAt"), reportedAt: latest(s.parts, "reportedAt"),
			startedAt: latest(s.parts, "startedAt"), records: ingest.records, rate: ingest.rate, held: s.held, heldLastHour: s.heldLastHour || 0, error: failed.error || "", errorAt: failed.errorAt || "",
			stages: Object.keys(STAGES).reduce(function (a, k) {
				var p = s.parts.filter(function (x) { return x.part === k; })[0];
				return a.concat(STAGES[k].map(function (n) { return { key: n, state: !p || p.state === "stopped" ? "idle" : p.state === "failed" ? "error" : "ok" }; }));
			}, []),
			history: hour(s.history, now) };
	}

	return {
		read: function () { return api.get("api/v1/streams").then(function (r) { return (r || []).map(function (s) { return stream(s, Date.now()); }); }); }
	};
});
