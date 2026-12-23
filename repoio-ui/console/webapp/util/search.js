sap.ui.define(["repoio/console/util/api", "repoio/console/util/liveFormat", "repoio/console/util/navAccess"], function (api, F, NavAccess) {
	"use strict";

	/* Global search (ADR-0014): the question to GET /api/v1/search, a result as the panel shows it, and the console's own pages. */
	var ICON = { golden: "sap-icon://employee", request: "sap-icon://request", repository: "sap-icon://database", domain: "sap-icon://org-chart", table: "sap-icon://table-view", test: "sap-icon://quality-issue",
			list: "sap-icon://list", template: "sap-icon://document-text", person: "sap-icon://person-placeholder", page: "sap-icon://chain-link" },
		PLURAL = F.PLURAL, CODE = { golden: 1, request: 1, test: 1, list: 1, template: 1 };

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

	/* The repository a domain's golden records open in */
	function repoOf(repos, d) {
		var k = Object.keys(repos || {}).filter(function (x) { return repos[x].domainKey === d; });
		return k.filter(function (x) { return repos[x].modelApi; })[0] || k[0] || d;
	}
	function plural(d) { return typeof PLURAL === "function" ? PLURAL(d) : PLURAL[d]; }

	/* One result of the service, ready to show and to open */
	function doc(C, h, ar) {
		var D = C.getModel("data").getData(), T = function (k, a) { return C.bundle.getText(k, a); }, dom = (D.domains || []).filter(function (x) { return x.id === plural(h.domain); })[0],
			domain = dom ? ar ? dom.name : dom.nameEn || dom.name : "", src = h.source ? ((D.sources || {})[h.source] || {}).name || h.source : "", label = function (p, k) { return C.bundle.hasText(p + k) ? T(p + k) : k; },
			o = { type: h.type, id: h.id, code: !!CODE[h.type], title: (ar ? h.titleAr || h.titleEn : h.titleEn || h.titleAr) || h.id, icon: ICON[h.type], domain: h.domain || "", source: h.source || "", owner: h.owner || "",
				desc: h.detail || "", statusText: "", updated: h.updated ? F.local(h.updated).slice(0, 16) : "", quality: h.quality, phones: h.phones || [], keys: h.sourceKeys || [], score: h.score, sub: domain };
		switch (h.type) {
			case "golden": o.route = "goldenRecord"; o.args = { repo: repoOf(D.repos, h.domain), id: h.id }; o.sub = [domain, h.detail].filter(Boolean).join(" · "); o.statusText = label("sr.st.", h.status || ""); break;
			case "request": o.route = "request"; o.args = { id: h.id }; o.code = false; o.sub = [domain, h.detail].filter(Boolean).join(" · "); o.statusText = label("sr.st.", h.status || ""); break;
			case "repository": o.route = "repository"; o.args = { repo: h.id }; break;
			case "table": o.title = src; o.route = "table"; o.args = { source: h.source, schema: "raw", table: h.domain }; o.sub = "raw." + h.domain; break;
			case "test": o.route = "dqTest"; o.args = { id: h.id }; o.sub = [domain, h.detail].filter(Boolean).join(" · "); o.statusText = label("dq.st.", h.status || ""); break;
			case "list": o.route = "refList"; o.args = { id: h.id }; o.desc = T("sr.values", [h.detail]); break;
			case "template": o.route = h.status === "published" ? "newRequest" : "template"; o.args = { id: h.id }; o.desc = ""; break;
			case "person": o.person = h.id; o.sub = h.detail || ""; break;
		}
		return o;
	}

	/* Pages and domains: part of the console, matched on their names here. Every word begins a word of the name. */
	function local(C, q, ar, routes, args) {
		var qs = tokens(q), out = [], T = function (k) { return C.bundle.getText(k); }, live = C.getModel("templates").getProperty("/grants"), pages = C.getModel("view").getProperty("/pages"),
			add = function (o, more) {
				var ts = tokens(o.title), all = ts.concat(tokens(more));
				if (qs.length && !qs.every(function (w) { return all.some(function (x) { return x.indexOf(w) === 0; }); })) { return; }
				o.score = !qs.length ? 1 : norm(o.title).indexOf(qs.join(" ")) === 0 ? 21 : 10;
				out.push(Object.assign({ id: "", code: false, icon: ICON[o.type], domain: "", owner: "", desc: "", statusText: "", updated: "", phones: [], keys: [], sub: "" }, o));
			};
		(function walk(items, parent) {
			(items || []).forEach(function (n) {
				if (!NavAccess.sees(pages, live, n)) { return; }
				if (n.group || n.items) { walk(n.items, n.group ? null : n); }
				var r = n.route || routes[n.key];
				if (!n.group && r && C.getRouter().getRoute(r)) { add({ type: "page", title: T("nav." + n.key), sub: parent ? T("nav." + parent.key) : "", icon: n.icon || ICON.page, route: r, args: args[n.key] || {} }, n.key); }
			});
		})(C.getModel("nav").getProperty("/items"), null);
		(C.getModel("data").getProperty("/domains") || []).forEach(function (d) {
			add({ type: "domain", title: ar ? d.name : d.nameEn || d.name, desc: ar ? d.desc : d.descEn || d.desc, domain: String(d.id).replace(/s$/, ""), icon: d.icon || ICON.domain, route: "domain", args: { domain: d.id } }, [d.name, d.nameEn, d.id].join(" "));
		});
		return out;
	}

	return {
		norm: norm, highlight: highlight, doc: doc, local: local,
		ask: function (p) { Object.keys(p).forEach(function (k) { if (!p[k] && k !== "q") { delete p[k]; } }); return api.getQuiet("api/v1/search", p); }
	};
});
