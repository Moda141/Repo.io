sap.ui.define(["repoio/console/util/api", "repoio/console/util/liveFormat", "repoio/console/util/dqNames"], function (api, F, DqNames) {
	"use strict";
	/* The records the data quality step held (quarantine.<domain>): how the API's answer reads on the page, and a steward's
	   decisions on them. The mastering job applies a decision (openspec/changes/held-record-correction). */
	var PAGE = 50;

	function path(domain, rest) { return "api/v1/stewardship/" + domain + "/quarantine" + (rest ? "/" + rest : ""); }

	/* total, byRule and oldest count every held record, not the page's */
	function totals(r, repo) {
		var items = (r && r.items) || [];
		return { total: r && typeof r.total === "number" ? r.total : items.length, byRule: (r && r.byRule) || {}, bySource: (r && r.bySource) || {},
			oldest: (r && r.oldest) || "", repo: repo };
	}
	/* The data-quality rules a domain's stream applies (match-rules-in-model §5): a hold is shown as an error, a flag as a warning */
	function rules(domain, list) {
		DqNames.set((list || []).map(function (r) { return { key: r.id, ar: r.nameAr, en: r.nameEn }; }));
		return (list || []).map(function (r) {
			return { key: r.id, domain: domain, col: r.column, cols: r.columns && r.columns.length ? r.columns : [r.column], expect: r.expected || "",
				severity: r.severity === "hold" ? "error" : "warning", ge: r.kind };
		});
	}
	function item(domain, q, repo) {
		var fails = Array.isArray(q.dqFailures) ? q.dqFailures : [];
		return { id: q.sourceKey, repo: repo, domain: domain, source: q.sourceSystem, sourceKey: q.sourceKey, rule: fails[0] || "", also: fails.slice(1),
			record: { id: "", source: q.sourceSystem, name: q.name || q.sourceId, changed: F.day(q.receivedAt) }, run: q.batchId ? String(q.batchId).slice(0, 8).toUpperCase() : "",
			held: F.minute(q.receivedAt), status: q.pendingAction ? "pending" : "held", pending: q.pendingAction || "", values: q.values || {},
			decisions: (q.decisions || []).map(function (d) { return { action: d.action, note: d.comment || "", by: d.by, at: F.minute(d.at), failed: /^failed/.test(d.outcome || "") }; }) };
	}

	return {
		PAGE: PAGE,
		totals: totals,
		rules: rules,
		item: item,
		page: function (domain, repo, offset, limit, filters) {
			return api.get(path(domain), Object.assign({ limit: limit || PAGE, offset: offset }, filters || {})).then(function (r) {
				return { items: (r.items || []).map(function (q) { return item(domain, q, repo); }), totals: totals(r, repo), rules: rules(domain, r.rules) };
			});
		},
		/* release | discard | correct | reprocess; values: with correct, attribute → new value */
		decide: function (x, action, comment, values) {
			return api.post(path(x.domain, encodeURIComponent(x.sourceKey)), { action: action, comment: comment || null, values: values });
		},
		reprocessRule: function (domain, rule) { return api.post(path(domain, "reprocess"), { rule: rule }); }
	};
});
