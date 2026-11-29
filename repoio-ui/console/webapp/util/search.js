/*
 * Explore / global search — PROTOTYPE STAND-IN for GET /search (ADR-0014).
 * In the product the server answers from the search index, filtered by the caller's role→domain grants before anything
 * is returned (hiding results in the UI is presentation, never authorization). Golden-record detail is always read from
 * the repository (Iceberg), never from the index. Here the index is built in the browser from the sample models so the
 * page can be tried: Arabic-aware normalisation, prefix matching on every word, IDs and phone numbers, facets.
 */
sap.ui.define(["repoio/console/util/people", "repoio/console/util/sensitive"], function (people, Sens) {
	"use strict";

	/* Arabic + Latin normalisation, one output character per input character where possible (so matches can be
	   highlighted in the original text): diacritics and tatweel removed, alef/yaa/taa-marbuta folded, Arabic-Indic digits. */
	var MAP = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي" };
	function normChar(c) {
		var code = c.charCodeAt(0);
		if ((code >= 0x064B && code <= 0x065F) || code === 0x0670 || code === 0x0640) { return ""; }   // harakat, tatweel
		if (code >= 0x0660 && code <= 0x0669) { return String(code - 0x0660); }                           // ٠-٩
		if (code >= 0x06F0 && code <= 0x06F9) { return String(code - 0x06F0); }                           // ۰-۹
		return (MAP[c] || c).toLowerCase();
	}
	function norm(s) { var o = ""; s = String(s || ""); for (var i = 0; i < s.length; i++) { o += normChar(s[i]); } return o; }
	function tokens(s) { return norm(s).split(/[^0-9a-z؀-ۿ]+/).filter(Boolean); }
	/* Phone numbers: +20 / 0020 / spaces / dashes are ignored, so 0100 123 4567 finds 01001234567 */
	function digits(s) { var d = String(s || "").replace(/[^\d٠-٩]/g, ""); d = norm(d); return d.replace(/^0020|^20(?=1)/, "0"); }

	/* Highlight the query words in a text (HTML-escaped; FormattedText) */
	function esc(s) { return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
	function highlight(text, q) {
		var t = String(text || ""), qs = tokens(q), n = [], idx = [];
		if (!qs.length) { return esc(t); }
		for (var i = 0; i < t.length; i++) { var c = normChar(t[i]); for (var k = 0; k < c.length; k++) { n.push(c[k]); idx.push(i); } }
		var ns = n.join(""), marks = new Array(t.length + 1).join("0").split("");
		qs.forEach(function (w) {
			var re = new RegExp("(^|[^0-9a-z\\u0600-\\u06FF])(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "g"), m;
			while ((m = re.exec(ns))) {
				var from = m.index + m[1].length;
				for (var j = from; j < from + m[2].length; j++) { marks[idx[j]] = "1"; }
				if (re.lastIndex === m.index) { re.lastIndex++; }
			}
		});
		var out = "", open = false;
		for (var p = 0; p < t.length; p++) {
			if (marks[p] === "1" && !open) { out += "<strong>"; open = true; }
			if (marks[p] !== "1" && open) { out += "</strong>"; open = false; }
			out += esc(t[p]);
		}
		return out + (open ? "</strong>" : "");
	}

	/* ---------- the index (built once from the sample models) ---------- */
	function build(C, T, ar) {
		var M = function (n) { return C.getModel(n) ? C.getModel(n).getData() : {}; }, D = M("data"), G = M("golden"), DQ = M("dq"), W = M("workflows"),
			A = M("analytics"), S = M("stewardship"), NAV = M("nav"), docs = [],
			L = function (o, en, a) { return ar ? (o[a] || o[en]) : (o[en] || o[a]); },
			dom = {}, repoName = {};
		(D.domains || []).forEach(function (d) { dom[d.id] = ar ? d.name : (d.nameEn || d.en || d.name); });
		Object.keys(D.repos || {}).forEach(function (k) { repoName[k] = D.repos[k].name; });
		var add = function (o) { o.k = tokens([o.title, o.alt, o.keys].join(" ")); o.kd = (o.phones || []).map(digits); o.nid = /[\d_\-.]/.test(o.id || "") ? norm(o.id) : ""; docs.push(o); };   // only code-like IDs (GR-C-…, DQ-101, WF_…) match as IDs

		// Pages (the navigation tree; in the product, only the pages the caller may open)
		var routes = { home: "home", feeds: "feeds", domains: "domains", connections: "connections", ontologyExplorer: "ontology" };
		(function walk(items, parent) {
			(items || []).forEach(function (n) {
				if (n.group || n.items) { walk(n.items, n.group ? null : n); }
				if (!n.group) {
					var r = C.getRouter().getRoute(n.route || routes[n.key] || "") ? (n.route || routes[n.key]) : null;
					add({ type: "page", raw: n, id: n.key, title: T("nav." + n.key), sub: parent ? T("nav." + parent.key) : "", desc: T("scope." + n.key) === "scope." + n.key ? "" : T("scope." + n.key),
						icon: n.icon || "sap-icon://chain-link", route: r || "page", args: r ? {} : { key: n.key }, keys: n.key });
				}
			});
		})(NAV.items, null);
		(D.domains || []).forEach(function (d) {
			add({ type: "domain", raw: d, id: d.id, title: dom[d.id], alt: ar ? d.nameEn : d.name, sub: L(d, "team", "teamAr"), desc: ar ? d.desc : (d.descEn || d.desc),
				domain: d.id, owner: d.owner, updated: d.updated, icon: d.icon, route: "domain", args: { domain: d.id },
				metric: d.quality, metricState: d.qualityState, stat: d.golden });
		});
		Object.keys(D.repos || {}).forEach(function (k) {
			var r = D.repos[k];
			add({ type: "repository", raw: r, id: r.code || k, title: r.name, sub: dom[r.domainId], desc: (r.tags || []).join(" · ") + (r.model ? " · " + r.model : ""),
				domain: r.domainId, owner: (r.owners || [])[0] && r.owners[0].name, updated: (r.deployed || "").slice(0, 10), icon: "sap-icon://database",
				route: "repository", args: { repo: k }, keys: k + " " + (r.tags || []).join(" "), metric: r.quality, metricState: r.qualityState, stat: r.golden,
				sources: r.sourceIds });
		});
		Object.keys(D.sources || {}).forEach(function (k) {
			var s = D.sources[k];
			add({ type: "source", raw: s, id: k, title: s.name, sub: s.type, desc: s.host, owner: s.owner, updated: (s.sync || "").slice(0, 10), icon: "sap-icon://connected",
				route: "connections", args: { conn: k }, keys: s.type, sources: [k], metric: s.quality, metricState: s.qualityState });
			(s.tables || []).forEach(function (t) {
				var doms = {}; (t.usedIn || []).forEach(function (u) { var rr = (D.repos || {})[u.id]; if (rr) { doms[rr.domainId] = 1; } });
				add({ type: "table", raw: t, id: s.name + "." + t.schema + "." + t.name, title: t.name, sub: s.name + " › " + t.schema, desc: T("ex.tableDesc", [(t.rows || 0).toLocaleString("en-US"), t.cols]),
					domain: Object.keys(doms)[0] || "", updated: (t.profiled || "").slice(0, 10), icon: "sap-icon://table-view", route: "table",
					args: { source: k, schema: t.schema, table: t.id }, keys: t.id + " " + t.schema, sources: [k], metric: t.quality, metricState: t.qualityState });
			});
		});
		// Sensitive values (phones, national IDs) are searchable only by people with access to the repository (ADR-0022)
		var UU = M("users"), meName = (M("templates") || {}).me;
		Object.keys((G.repos || {})).forEach(function (rk) {
			var rows = G.repos[rk].rows || [], details = G.repos[rk].details || {}, sens = Sens.hasAccess(UU, rk, meName);
			rows.forEach(function (r) {
				var det = details[r.id] || {}, a = {};
				(det.prov || []).forEach(function (p) { a[p.col] = p.value; });
				add({ type: "golden", raw: { row: r, a: a, rows: det.sourceRows || [], history: det.history || [] }, id: r.id, title: r.name, sub: (dom[(D.repos[rk] || {}).domainId] || "") + " › " + (repoName[rk] || rk), desc: [r.stateName, r.territory].filter(Boolean).join(" · "),
					domain: (D.repos[rk] || {}).domainId, owner: r.changedBy, updated: r.changed, icon: "sap-icon://employee", route: "goldenRecord",
					args: { repo: rk, id: r.id }, keys: [r.segment, r.territory, sens ? a.national_id : ""].concat((det.sourceRows || []).map(function (x) { return x.key; })).filter(Boolean).join(" "),
					phones: sens ? [r.mobile, a.mobile_1, a.mobile_2, a.phone, a.whatsapp, a.contact_mobile].filter(Boolean) : [],
					sources: r.sources, metric: r.quality, metricState: r.quality >= 90 ? "Success" : r.quality >= 75 ? "Warning" : "Error" });
			});
		});
		(S.requests || []).forEach(function (q) {
			var rec = (q.records || [])[0] || {};
			add({ type: "request", raw: q, id: q.id, title: rec.name || q.id, sub: (dom[(D.repos[q.repo] || {}).domainId] || "") + " › " + (repoName[q.repo] || q.repo),
				desc: T("ex.requestDesc", [q.ref || "—"]), domain: (D.repos[q.repo] || {}).domainId, owner: q.requester, updated: rec.changed,
				icon: "sap-icon://request", route: "matches", args: { id: q.id }, phones: [rec.mobile_1, rec.mobile_2].filter(Boolean), keys: q.segment });
		});
		(DQ.tests || []).forEach(function (t) {
			var rd = (D.repos || {})[t.repo];
			add({ type: "test", raw: t, id: t.id, title: ar ? (t.ar || t.en) : (t.en || t.ar), alt: ar && t.ar ? t.en : !ar && t.en ? t.ar : "", sub: [t.repo ? repoName[t.repo] : "", t.table, t.column].filter(Boolean).join(" › "),
				desc: T("ex.testDesc", [t.dim, t.check, t.threshold]), domain: rd ? rd.domainId : "", owner: t.owner, icon: "sap-icon://quality-issue",
				route: "dqTest", args: { id: t.id }, keys: [t.key, t.column, t.dim, t.check, t.severity].join(" "), status: t.status });
		});
		(W.workflows || []).forEach(function (w) {
			add({ type: "workflow", raw: w, id: w.id, title: ar ? (w.ar || w.en) : (w.en || w.ar), alt: ar && w.ar ? w.en : !ar && w.en ? w.ar : "", sub: dom[w.domain] || w.domain, desc: T("ex.wfDesc", [w.version, w.steps, w.status]),
				domain: w.domain, owner: w.owner, updated: (w.changed || "").slice(0, 10), icon: "sap-icon://process", route: "workflows", args: {}, keys: w.template + " " + w.status });
		});
		(A.reports || []).forEach(function (r) {
			add({ type: "report", raw: r, id: r.id, title: ar ? (r.ar || r.en) : (r.en || r.ar), alt: ar && r.ar ? r.en : !ar && r.en ? r.ar : "", sub: dom[r.domain] || r.domain, desc: r.source, domain: r.domain, owner: r.owner,
				updated: (r.changed || "").slice(0, 10), icon: "sap-icon://area-chart", route: "report", args: { id: r.id }, keys: r.type + " " + r.source });
		});
		var onto = D.ontology || {};
		(onto.concepts || []).forEach(function (c) {
			add({ type: "concept", raw: c, id: c.id, title: ar ? (c.nameAr || c.nameEn) : (c.nameEn || c.nameAr), alt: ar ? c.nameEn : c.nameAr, sub: T("nav.ontologyExplorer"),
				desc: ar ? c.descAr : c.descEn, owner: c.owner, icon: "sap-icon://tree", route: "ontology", args: {}, keys: ((c.links || {}).glossary || []).join(" ") });
		});
		people.names().forEach(function (n) {
			var p = people.get(n);
			add({ type: "person", raw: p, id: p.email || n, title: ar ? n : p.en, alt: ar ? p.en : n, sub: ar ? p.role_ar : p.role_en, desc: ar ? p.team_ar : p.team_en,
				icon: "sap-icon://person-placeholder", person: n, phones: [p.phone], keys: p.email });
		});
		return docs;
	}

	var WEIGHT = { page: 1.25, golden: 1.15, domain: 1.1, repository: 1.1, table: 1, test: 1, request: 1, workflow: 1, report: 1, source: 1, concept: 0.95, person: 0.9 };
	/* Every query word must match (a word prefix in the title/alt/keywords, an ID, or a phone); title matches rank first */
	function search(docs, q) {
		var qs = tokens(q), qd = digits(q), nq = norm(q).trim(), codeQ = /[\d_\-.]/.test(nq);
		if (nq === "*") { return docs.map(function (d) { return { d: d, s: 1 }; }).sort(function (a, b) { return String(a.d.title).localeCompare(String(b.d.title)); }); }
		if (!qs.length && qd.length < 4) { return []; }
		var out = [];
		docs.forEach(function (d) {
			var s = 0;
			if (d.nid && nq && d.nid === nq) { s = 100; }
			else if (codeQ && d.nid && nq.length >= 3 && d.nid.indexOf(nq) > -1) { s = 40; }   // part of an ID only when the query looks like one
			if (qd.length >= 6 && d.kd.some(function (p) { return p.indexOf(qd) > -1; })) { s = Math.max(s, 60); }
			if (!s) {
				var tt = tokens(d.title), all = true, t = 0;
				qs.forEach(function (w) {
					if (tt.some(function (x) { return x === w; })) { t += 12; }
					else if (tt.some(function (x) { return x.indexOf(w) === 0; })) { t += 8; }
					else if (d.k.some(function (x) { return x.indexOf(w) === 0; })) { t += 3; }
					else if (w.length >= 3 && norm(d.desc).indexOf(w) > -1) { t += 1; }
					else { all = false; }
				});
				if (all) { s = t + (norm(d.title).indexOf(qs.join(" ")) === 0 ? 6 : 0); }
			}
			if (s) { out.push({ d: d, s: s * (WEIGHT[d.type] || 1) }); }
		});
		return out.sort(function (a, b) { return b.s - a.s || String(a.d.title).localeCompare(String(b.d.title)); });
	}

	return { build: build, search: search, highlight: highlight, norm: norm, digits: digits };
});
