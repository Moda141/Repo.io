/* A golden record's lineage and journey, built from the record API's answer and the repository's flows
   (openspec/changes/customer-journey-lineage): no extra read, no sample data.
   - lineage(): per source record, the source system's fields (the flow's mapping) → standardise → its staged record →
     match and survivorship → the golden record, and the golden records merged into it (deactivated); the shape the
     ColumnLineage control draws.
   - values(): the values shown under the column names: the staged record's own, and the golden record's.
   - events(): the record's journey in time order, oldest first. */
sap.ui.define(["repoio/console/util/sourceLogo"], function (Logo) {
	"use strict";

	var HOME = "golden", GONE = "gone_",
		SYSTEM_LINES = { merged_into: "mergedInto", merged_from: "mergedFrom", records_moved_to: "moved", status: "status" },
		LINK_ICON = { "new": "add", match: "combine", fixed: "locked", steward: "employee-approvals", rematch: "synchronize" };

	function flat(k) { return String(k).toLowerCase().replace(/_/g, ""); }
	function filled(v) { return v !== null && v !== undefined && v !== ""; }
	/* what a column holds, from the record's own value: for the mark before its name */
	function kindOf(v) { v = String(v === null || v === undefined ? "" : v).trim(); return /^\d{4}-\d{2}-\d{2}/.test(v) ? "date" : /^[+-]?[\d.,]+$/.test(v) ? "number" : "text"; }
	function sys(source) { return String(source || "").indexOf("c4c") === 0 ? "c4c" : "csv"; }

	/* flows: the repository's flows ({ sourceSystem, mapping: attribute → source field }); attrs: the model's attributes
	   in order; d: the record's details (prov, sourceRows); domain: customer, vendor, … */
	function lineage(domain, d, flows, attrs, srcName, ruleVersion) {
		var nodes = [], edges = [], mapOf = {};
		// attribute → source field, keyed as the stream reads it (model.mapping_of: last path segment, snake case); flows
		// saved by attribute path (mobile1) still find their column (mobile_1)
		(flows || []).forEach(function (f) {
			var m = {};
			Object.keys(f.mapping || {}).forEach(function (k) { m[flat(k.split(".").pop().replace(/([a-z0-9])([A-Z])/g, "$1_$2"))] = f.mapping[k]; });
			mapOf[f.sourceSystem] = m;
		});
		var gold = attrs.filter(function (a) { return d.prov.some(function (p) { return p.col === a && filled(p.value); }); });
		d.sourceRows.forEach(function (s, i) {
			var m0 = mapOf[s.source] || {}, m = {}, src = "src_" + i, stg = "stg_" + i,
				have = attrs.filter(function (a) { return filled((s.values || {})[a]); }),
				mapped = have.filter(function (a) { return m0[flat(a)]; });
			mapped.forEach(function (a) { m[a] = m0[flat(a)]; });
			if (mapped.length) {
				nodes.push({ key: src, level: -2, type: sys(s.source) === "c4c" ? "table" : "file", system: sys(s.source), path: [srcName(s.source), "raw." + domain],
					name: String(s.key || ""), from: srcName(s.source), logo: Logo.of(s.source), title: "raw." + domain, meta: String(s.key || ""), table: { domain: domain, source: s.source },
					cols: mapped.map(function (a) { return [m[a], kindOf(s.values[a])]; }) });
				mapped.forEach(function (a) { edges.push({ from: [src, m[a]], to: [stg, a], via: "t_std" }); });
			}
			nodes.push({ key: stg, level: -1, type: "table", system: "iceberg", path: ["Iceberg", "staged." + domain], name: String(s.key || ""),
				from: "Repo.io", logo: Logo.REPOIO, title: "staged." + domain, meta: String(s.key || ""), dq: (s.dq || []).length ? "warn" : "ok", dqCount: (s.dq || []).length,
				cols: have.map(function (a) { return [a, kindOf(s.values[a])]; }) });
			have.filter(function (a) { return gold.indexOf(a) > -1; }).forEach(function (a) { edges.push({ from: [stg, a], to: [HOME, a], via: "t_match" }); });
		});
		if (nodes.some(function (n) { return n.level === -2; })) { nodes.push({ key: "t_std", level: -1.5, type: "step", name: "standardise", engine: "Model mapping · Great Expectations" }); }
		nodes.push({ key: "t_match", level: -0.5, type: "step", name: "match", engine: "Splink · survivorship" + (ruleVersion ? (/^\d+$/.test(String(ruleVersion)) ? " v" : " ") + ruleVersion : "") });
		nodes.push({ key: HOME, level: 0, type: "table", system: "iceberg", path: ["Iceberg", "golden." + domain], name: "golden." + domain, home: true, from: "Repo.io", logo: Logo.REPOIO,
			title: "golden." + domain, meta: d.masterId || "", cols: gold.map(function (a) { return [a, kindOf((d.prov.filter(function (p) { return p.col === a; })[0] || {}).value)]; }) });
		// golden records merged into this one: deactivated, each a card into the match step (it opens that record)
		merged(d).forEach(function (id) {
			var k = GONE + id;
			nodes.push({ key: k, level: -1, type: "table", system: "iceberg", path: ["Iceberg", "golden." + domain], name: id, badge: "gone", gone: id, from: "Repo.io", logo: Logo.REPOIO, title: "golden." + domain, meta: id,
				cols: [["status", "text"], ["merged_into", "text"]] });
			if (gold[0]) { edges.push({ from: [k, "merged_into"], to: [HOME, gold[0]], via: "t_match" }); }
		});
		return { nodes: nodes, edges: edges, home: HOME, first: gold.indexOf("name") > -1 ? "name" : gold[0] };
	}

	/* the master IDs merged into this record (its change log's "merged_from" lines), each once */
	function merged(d) {
		var out = [];
		(d.history || []).forEach(function (h) {
			if (h.col !== "merged_from") { return; }
			String(h.new || "").split(",").map(function (x) { return x.trim(); }).forEach(function (id) { if (id && out.indexOf(id) < 0) { out.push(id); } });
		});
		return out;
	}

	function values(d) {
		var out = {}, g = {};
		d.prov.forEach(function (p) { g[p.col] = p.value; });
		out[HOME] = g;
		d.sourceRows.forEach(function (s, i) { out["stg_" + i] = s.values || {}; });
		merged(d).forEach(function (id) { out[GONE + id] = { status: "Deactivated", merged_into: d.masterId || "" }; });
		return out;
	}

	/* ctx: { text(key, args), srcName(id), col(attribute) → label, crStatus(status) → label } */
	function events(rec, d, ctx) {
		var out = [], T = ctx.text;
		d.sourceRows.forEach(function (s) {
			var dq = (s.dq || []).length;
			out.push({ at: s.synced, order: 0, icon: "sap-icon://download", title: T("jr.received", [ctx.srcName(s.source)]),
				desc: [T("jr.key", [s.key]), dq ? T("jr.dq", [dq]) : ""].filter(Boolean).join(" \u00b7 "), state: dq ? "Warning" : "None" });
			if (s.method) {
				out.push({ at: s.linked || s.synced, order: 1, icon: "sap-icon://" + (LINK_ICON[s.method] || "chain-link"),
					title: T("jr.link." + s.method, [ctx.srcName(s.source)]), desc: T("jr.key", [s.key]), state: "None" });
			}
		});
		var made = rec._api && rec._api.createdAt ? String(rec._api.createdAt).replace("T", " ").slice(0, 16) : rec.since;
		if (made) { out.push({ at: made, order: 2, icon: "sap-icon://create-entry-time", title: T("jr.created", [rec.id]), desc: "", state: "Success" }); }
		// field changes: one line per moment and origin; merges, moves and status changes on their own
		var groups = {};
		d.history.forEach(function (h) {
			var kind = SYSTEM_LINES[h.col];
			if (h.col === "*" || h.col === "source_keys") { return; }  // the source records tell their own arrival
			if (kind === "mergedInto" || kind === "mergedFrom" || kind === "moved") {
				// one golden record on the other side: the line opens it
				var other = String(h.new || h.old || ""), one = other && other.indexOf(",") < 0 ? other.trim() : "";
				out.push({ at: h.at, order: 3, icon: "sap-icon://combine", title: T("jr." + kind, [other]), desc: one ? T("jr.open") : "", state: "Information", target: one });
				return;
			}
			if (kind === "status") {
				out.push({ at: h.at, order: 3, icon: "sap-icon://status-in-process", title: T("jr.status", [h.old || "\u2014", h.new || "\u2014"]), desc: "", state: "Information" });
				return;
			}
			var k = h.at + "|" + (h.cr || h.source || "");
			(groups[k] = groups[k] || { at: h.at, cr: h.cr, source: h.source, cols: [] }).cols.push(h.col);
		});
		Object.keys(groups).forEach(function (k) {
			var g = groups[k], names = g.cols.filter(function (c, i, a) { return a.indexOf(c) === i; }).map(ctx.col);
			out.push({ at: g.at, order: 3, icon: g.cr ? "sap-icon://request" : "sap-icon://edit", title: T("jr.changed", [names.join("، ")]),
				desc: g.cr ? T("jr.byRequest", [g.cr]) : T("jr.bySystem", [ctx.srcName(g.source)]), state: "None" });
		});
		d.requests.forEach(function (r) {
			out.push({ at: r.submitted || "", order: 4, icon: "sap-icon://customer-order-entry", title: T("jr.request", [r.id]), desc: ctx.crStatus(r.status), state: "None" });
		});
		// a line without a time (a request not yet submitted) goes last
		return out.sort(function (a, b) { return a.at === b.at ? a.order - b.order : !a.at ? 1 : !b.at ? -1 : a.at < b.at ? -1 : 1; });
	}

	return { lineage: lineage, values: values, events: events };
});
