sap.ui.define(["repoio/console/util/api"], function (api) {
	"use strict";

	/* Reference data on the platform (openspec/changes/reference-data): the calls, and the API's lists and values in the
	   words the two pages show. The server checks files, decides who approves and filters by system. */
	var URL = "api/v1/refdata/lists", PLURAL = { customer: "customers", vendor: "vendors", product: "products", employee: "employees" };

	function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
	function when(s) { return s ? String(s).replace("T", " ").slice(0, 16) : ""; }
	function path(code) { return URL + "/" + encodeURIComponent(code); }

	return {
		list: function (l) {
			return { code: l.code, en: l.nameEn, ar: l.nameAr, kind: l.kind, parent: l.parentList || "", children: l.children || [], levels: l.levels || [], leafOnly: l.leavesOnly,
				domains: uniq(l.scope.map(function (s) { return PLURAL[s.domain]; })), systems: uniq(l.scope.map(function (s) { return s.system; })), scope: l.scope,
				owner: l.owner, backup: l.backup, version: l.version, updated: when(l.updatedAt), origin: l.origin, approved: l.approved, retired: l.retired,
				open: l.open || null, waiting: l.open ? l.open.changes : 0 };
		},
		value: function (v) {
			return { code: v.code, en: v.nameEn, ar: v.nameAr, level: v.level, parents: v.parents || [], systems: v.systems || [], codes: v.codes || {}, retired: v.retired };
		},
		when: when,
		lists: function () { return api.get(URL).then(function (r) { return (r || []).map(this.list); }.bind(this)); },
		detail: function (code) {
			var that = this;
			return api.get(path(code)).then(function (d) {
				return { list: that.list(d.list), values: d.values.map(that.value), history: d.history || [],
					proposed: (d.proposed || []).map(function (c) { return { action: c.action, value: that.value(c.value) }; }) };
			});
		},
		/* The choices a form offers for one domain and system */
		choices: function (code, domain, system) {
			return api.get(path(code) + "/values", { domain: String(domain).replace(/s$/, ""), system: system }).then(function (r) { return (r || []).map(this.value); }.bind(this));
		},
		create: function (b) { return api.post(URL, b).then(function (r) { return r.body; }); },
		remove: function (code) { return api.del(path(code)); },
		upload: function (code, file, commit) {
			return api.upload(path(code) + "/upload?commit=" + !!commit + "&file=" + encodeURIComponent(file.name), file).then(function (r) { return r.body; });
		},
		decide: function (code, batch, approve, note) {
			return api.post(path(code) + "/batches/" + batch + (approve ? "/approve" : "/reject"), { note: note || null });
		},
		retire: function (code, value) { return api.post(path(code) + "/values/" + encodeURIComponent(value) + "/retire", {}); },
		/* The template file, saved by the browser */
		download: function (code) {
			var a = document.createElement("a");
			a.href = path(code) + "/template.xlsx"; a.download = code.toLowerCase() + ".xlsx";
			document.body.appendChild(a); a.click(); a.remove();
		}
	};
});
