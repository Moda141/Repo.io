/* A golden record's journey played on its column lineage (openspec/changes/customer-journey-lineage §Play): the steps
   from the moment its first source record came in to now, each naming the cards it lights, the links that flow and,
   for field changes, the values before and after — built from the record's answer the page already holds (source rows,
   change log, requests); no extra read. The golden record's values at a step are today's values with every change
   after that step undone, so a step shows the record as it was then (masked as the page masks today's values). */
sap.ui.define([], function () {
	"use strict";

	var HOME = "golden", GONE = "gone_", MATCH = "t_match", STD = "t_std";

	function byTime(a, b) { return a.at === b.at ? a.order - b.order : !a.at ? 1 : !b.at ? -1 : a.at < b.at ? -1 : 1; }

	/* d: the record's details as the page shows them (values already masked); L: Journey.lineage's answer;
	   ctx: { text(key, args), srcName(id), col(attribute) → label, created: "yyyy-mm-dd hh:mm" } */
	function steps(d, L, ctx) {
		var T = ctx.text, has = {}, out = [];
		L.nodes.forEach(function (n) { has[n.key] = true; });
		var flow = function (pairs) { return pairs.filter(function (p) { return has[p[0]] && has[p[1]]; }); };
		(d.sourceRows || []).forEach(function (s, i) {
			var src = "src_" + i, stg = "stg_" + i, dq = (s.dq || []).length;
			out.push({ at: s.synced || "", order: 0, kind: "received", icon: "sap-icon://download", lit: [src, stg, STD].filter(function (k) { return has[k]; }),
				flow: flow([[src, STD], [STD, stg]]), title: T("jp.received", [ctx.srcName(s.source)]),
				desc: [T("jr.key", [s.key]), dq ? T("jr.dq", [dq]) : ""].filter(Boolean).join(" \u00b7 "), state: dq ? "Warning" : "None" });
			if (s.method || s.linked) {
				out.push({ at: s.linked || s.synced || "", order: 2, kind: "linked", icon: "sap-icon://combine", lit: [stg, MATCH, HOME], flow: flow([[stg, MATCH], [MATCH, HOME]]),
					title: s.method ? T("jr.link." + s.method, [ctx.srcName(s.source)]) : T("jp.linked", [ctx.srcName(s.source)]), desc: T("jr.key", [s.key]), state: "None" });
			}
		});
		if (ctx.created) {
			out.push({ at: ctx.created, order: 1, kind: "created", icon: "sap-icon://create-entry-time", lit: [MATCH, HOME], flow: [], title: T("jr.created", [d.masterId]), desc: "", state: "Success" });
		}
		// field changes: one step per moment and origin, with the values before and after
		var groups = {};
		(d.history || []).forEach(function (h) {
			if (h.col === "*" || h.col === "status" || h.col === "records_moved_to") { return; }
			if (h.col === "merged_from") {
				String(h.new || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (id) {
					out.push({ at: h.at, order: 3, kind: "merged", icon: "sap-icon://combine", lit: [GONE + id, MATCH, HOME].filter(function (k) { return has[k]; }),
						flow: flow([[GONE + id, MATCH], [MATCH, HOME]]), appear: [GONE + id], title: T("jr.mergedFrom", [id]), desc: "", state: "Information" });
				});
				return;
			}
			if (h.col === "merged_into") { return; }
			var k = h.at + "|" + (h.cr || h.source || "");
			(groups[k] = groups[k] || { at: h.at, cr: h.cr, source: h.source, cols: {} }).cols[h.col] = { old: h.old, new: h.new };
		});
		Object.keys(groups).forEach(function (k) {
			var g = groups[k], cols = Object.keys(g.cols);
			out.push({ at: g.at, order: 4, kind: "changed", icon: g.cr ? "sap-icon://request" : "sap-icon://edit", lit: [HOME], flow: [], changed: g.cols,
				title: T("jr.changed", [cols.map(ctx.col).join("، ")]), desc: g.cr ? T("jr.byRequest", [g.cr]) : T("jr.bySystem", [ctx.srcName(g.source)]),
				by: g.cr ? g.cr : ctx.srcName(g.source), state: "None" });
		});
		(d.requests || []).forEach(function (r) {
			if (!r.submitted) { return; }
			out.push({ at: r.submitted, order: 5, kind: "request", icon: "sap-icon://customer-order-entry", lit: [HOME], flow: [], title: T("jr.request", [r.id]),
				desc: ctx.crStatus ? ctx.crStatus(r.status) : r.status, state: "None" });
		});
		out.sort(byTime);
		// what is on the lineage by each step: a card shows from its first step on; merged records from their merge
		var seen = {};
		out.forEach(function (s) { s.lit.forEach(function (k) { seen[k] = true; }); s.shown = Object.keys(seen); });
		return out;
	}

	/* the golden record's values as they were just after step i: today's values with the later changes undone */
	function valuesAt(now, hist, at) {
		var v = Object.assign({}, now);
		(hist || []).filter(function (h) { return h.at > at && h.col !== "*" && !/^(merged_from|merged_into|records_moved_to|source_keys)$/.test(h.col); })
			.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; })
			.forEach(function (h) { v[h.col] = h.old; });
		return v;
	}

	return { steps: steps, valuesAt: valuesAt, HOME: HOME };
});
