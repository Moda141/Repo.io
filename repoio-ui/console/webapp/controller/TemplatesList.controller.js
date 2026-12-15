sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/templates",
	"sap/ui/model/json/JSONModel",
	"sap/ui/core/Fragment",
	"repoio/console/util/visualFilter",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"repoio/console/util/access",
	"repoio/console/util/views"
], function (BaseController, Tpl, JSONModel, Fragment, VF, MessageToast, MessageBox, Access, Views) {
	"use strict";

	var DIMS = ["status", "types", "scopes", "systems", "domains", "owners"],
		EMPTY = function () { return { q: "", status: [], types: [], scopes: [], systems: [], domains: [], owners: [] }; },
		ST_KEYS = ["published", "draft", "inReview", "approved", "archived"],
		REJ = ["high", "mid", "low", "none"],
		STATUS = {
			draft: ["None", "sap-icon://edit"], inReview: ["Warning", "sap-icon://pending"], approved: ["Information", "sap-icon://approvals"],
			published: ["Success", "sap-icon://sys-enter-2"], archived: ["None", "sap-icon://inbox"]
		},
		TABS = { all: null, published: ["published"], work: ["draft", "inReview", "approved"], archived: ["archived"] };

	/* Template authoring (J6, ADR-0015), in the analytical list layout of Test cases. In the product the list comes from the
	   templates API, filtered by role→domain grants on the server; new templates and versions are stored in the control
	   plane. The prototype keeps changes in the page's model for the session. */
	return BaseController.extend("repoio.console.controller.TemplatesList", {
		STATUS: STATUS,
		onInit: function () {
			var m = new JSONModel({ f: EMPTY(), filterMode: "compact", tab: "all", rows: [], opts: {}, active: 0, can: {} });
			this.getView().setModel(m, "tl");
			// Charts follow the filter mode: drawn when the visual filters show
			m.attachPropertyChange(function (e) { if (e.getParameter("path") === "/filterMode") { this._charts(); } }, this);
			this.router().getRoute("templates").attachPatternMatched(this._onMatched, this);
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "templatesList", button: "tlViews", routes: ["templates", "template"], model: "tl", paths: ["/f", "/tab"], after: function () { this._apply(); } });
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_onMatched: function () {
			this._vw.enter();
			var that = this;
			Promise.all([this.getOwnerComponent().getModel("templates").dataLoaded(), this.data().dataLoaded(), this.getOwnerComponent().getModel("users").dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				that._apply();
			});
		},
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return this.domainName(d) || id;
		},
		_sysName: function (k) { return k ? (this._T().systemNames || {})[k] || k : this.text("p.noTarget"); },
		/* Rejected requests over the last 12 weeks: high ≥ 10 %, medium ≥ 5 %, low, or no requests */
		_rej: function (t) {
			var u = t.usage, r = u.requests ? u.rejected / u.requests * 100 : null;
			return { rate: r, key: r === null ? "none" : r >= 10 ? "high" : r >= 5 ? "mid" : "low" };
		},
		/* The keys each filter looks at */
		_keys: function (t) {
			var w = t.draft || t, tg = w.target || t.target, scoped = (this._T().scopeSystems || []).indexOf(tg) >= 0;
			return { rej: this._rej(t).key, types: t.type, scopes: scoped && w.accountType ? tg + ":" + w.accountType : "all", systems: tg, domains: t.domain, owners: t.owner,
				status: (t.draft || t).status };
		},
		_canAuthor: function () {
			var d = this.getOwnerComponent().getModel("users").getData(), me = this._T().me;
			if (!d || !d.users) { return false; }
			var e = d.employees.filter(function (x) { return x.name === me; })[0], u = e && d.users.filter(function (x) { return x.employee === e.id; })[0];
			return !!u && Access.access(d, Access.index(d.org), u, e).some(function (a) { return a.perm === "tpl.author"; });
		},
		_scopeName: function (k, domain) {
			if (k === "all") { return this.text("ts.scopeAll"); }
			var x = k.split(":");
			return this._valText(this._scopeList(domain, x[0]), x[1]);
		},
		/* Does a template pass the tab, the search and every filter except the one named (a chart counts what the others leave)? */
		_match: function (t, except, noTab) {
			var m = this.getView().getModel("tl"), f = m.getProperty("/f"), k = this._keys(t), q = (f.q || "").trim().toLowerCase(), tab = TABS[m.getProperty("/tab")];
			if (!noTab && tab && tab.indexOf(t.status) < 0 && !(t.draft && tab.indexOf(t.draft.status) >= 0)) { return false; }
			if (q && [t.id, t.en, t.ar, t.descEn, t.descAr].join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			return DIMS.every(function (d) { return d === except || !f[d].length || f[d].indexOf(k[d]) > -1; });
		},
		/* The main table a template writes to: the table of its first field with a source column */
		_mainTable: function (t) {
			var S = new Tpl.Studio(this._T(), t.domain), w = t.draft || t, tg = w.target || t.target, out = "";
			S.fields(w).some(function (x) { var loc = S.src(x.cfg.path, tg); if (loc && loc !== "request") { var d = S.def(x.cfg.path); out = d.type === "array" ? loc : loc.split(".").slice(0, -1).join("."); } return !!out; });
			return out;
		},
		/* Requests per week, last 12 weeks; the line takes the colour of the rejection level */
		_spark: function (t, rtl) {
			var v = t.usage.weeks || [];
			if (!v.length) { return "<span class=\"repoioDqSparkNone\">—</span>"; }
			var w = 88, h = 22, p = 2, hi = Math.max.apply(null, v.concat([1])), k = this._rej(t).key,
				x = function (i) { var a = p + i * (w - 2 * p) / Math.max(1, v.length - 1); return rtl ? w - a : a; },
				y = function (n) { return h - p - n * (h - 2 * p) / hi; },
				col = { high: "var(--sapNegativeElementColor,#d32030)", mid: "var(--sapCriticalElementColor,#e76500)", low: "var(--sapPositiveElementColor,#30914c)", none: "var(--sapContent_LabelColor,#556b82)" }[k],
				pts = v.map(function (n, i) { return x(i).toFixed(1) + "," + y(n).toFixed(1); }).join(" "), li = v.length - 1;
			return "<svg class=\"repoioDqSpark\" width=\"" + w + "\" height=\"" + h + "\" viewBox=\"0 0 " + w + " " + h + "\" aria-hidden=\"true\">" +
				"<polyline points=\"" + pts + "\" fill=\"none\" stroke=\"" + col + "\" stroke-width=\"1.5\"/>" +
				"<circle cx=\"" + x(li).toFixed(1) + "\" cy=\"" + y(v[li]).toFixed(1) + "\" r=\"2.5\" fill=\"" + col + "\"/></svg>";
		},
		_apply: function () {
			var T = this._T(), m = this.getView().getModel("tl"), ar = this.lang() === "ar", that = this, f = m.getProperty("/f"),
				fmt = function (n) { return n.toLocaleString("en-US"); };
			this._all = T.templates.filter(function (t) { return T.grants.indexOf(t.domain) >= 0; });
			var all = this._all, review = 0, requests = 0, high = 0, scopes = {}, owners = {};
			all.forEach(function (t) {
				var w = t.draft || t, k = that._keys(t);
				if (w.status === "inReview" || w.status === "approved") { review++; }
				if (k.rej === "high") { high++; }
				requests += t.usage.requests;
				scopes[k.scopes] = that._scopeName(k.scopes, t.domain);
				owners[t.owner] = that.personLabel(t.owner);
			});
			// Everyone with the page sees the templates of the domains their role grants; creating and changing templates needs
			// the template-author permission in that domain (tpl.author). In the product the RBAC API answers this.
			m.setProperty("/canAuthor", this._canAuthor());
			m.setProperty("/summary", this.text("tl.summary3", [all.length, review]));
			void high; void requests; void fmt;
			m.setProperty("/opts", {
				status: ST_KEYS.map(function (k) { return { key: k, text: that.text("ts.st." + k) }; }),
				types: T.types.map(function (x) { return { key: x.key, text: that.text("ts.type." + x.key) }; }),
				scopes: Object.keys(scopes).map(function (k) { return { key: k, text: scopes[k] }; }),
				systems: Object.keys(T.systemNames).map(function (k) { return { key: k, text: T.systemNames[k] }; }),
				domains: T.grants.map(function (g) { return { key: g, text: that._domainText(g) }; }),
				owners: Object.keys(owners).map(function (k) { return { key: k, text: owners[k] }; })
			});
			// Tabs count what the filters leave
			var base = all.filter(function (t) { return that._match(t, null, true); }), tabN = function (k) { return base.filter(function (t) { return !TABS[k] || TABS[k].indexOf(t.status) >= 0 || (t.draft && TABS[k].indexOf(t.draft.status) >= 0); }).length; };
			m.setProperty("/tabs", { all: this.text("tl.tab.all", [tabN("all")]), published: this.text("tl.tab.published", [tabN("published")]),
				work: this.text("tl.tab.work", [tabN("work")]), archived: this.text("tl.tab.archived", [tabN("archived")]) });
			m.setProperty("/tabHint", this.text("tl.tabHint." + m.getProperty("/tab")));
			var n = DIMS.reduce(function (a, d) { return a + f[d].length; }, 0);
			m.setProperty("/active", n);
			m.setProperty("/clearText", this.text("md.clear", [n]));
			var rtl = this.isRtl ? this.isRtl() : ar;
			var rows = all.filter(function (t) { return that._match(t); }).map(function (t) {
				var w = t.draft || t, s = STATUS[t.status], u = t.usage, rj = that._rej(t), tg = w.target || t.target,
					table = that._mainTable(t);
				return {
					id: t.id, name: ar ? t.ar : t.en, isCustom: t.origin === "custom" || (t.customFields || []).length > 0,
					originText: t.origin === "custom" ? that.text("tl.tag.custom") : that.text("tl.tag.mixed"), versionText: "v" + t.version + (t.draft ? " → v" + t.draft.version : ""),
					sysText: that._sysName(tg), whereSub: that._domainText(t.domain) + (table ? " · " + table : ""),
					typeText: that.text("ts.type." + t.type), typeIcon: (T.types.filter(function (x) { return x.key === t.type; })[0] || {}).icon,
					scopeText: that._scopeName(that._keys(t).scopes, t.domain),
					rejectText: rj.rate === null ? "–" : rj.rate.toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%",
					rejectState: { high: "Error", mid: "Warning", low: "Success", none: "None" }[rj.key],
					rejectIcon: { high: "sap-icon://error", mid: "sap-icon://alert", low: "sap-icon://sys-enter-2", none: "" }[rj.key],
					rejectSub: u.requests ? that.text("tl.rejSub", [fmt(u.rejected)]) : that.text("tl.noRequests"),
					requests: u.requests ? fmt(u.requests) : "–",
					correctedText: u.corrected && u.corrected.length ? that.text("tl.topCorrected", [new Tpl.Studio(T, t.domain).label(u.corrected[0].path, that.lang())]) : "",
					spark: that._spark(t, rtl),
					statusText: that.text("ts.st." + t.status), statusState: s[0], statusIcon: s[1],
					draftText: t.draft ? that.text("tl.draftOf", [t.draft.version, that.text("ts.st." + t.draft.status)]) : "",
					highlight: w.status === "inReview" ? "Warning" : "None"
				};
			});
			m.setProperty("/rows", rows);
			m.setProperty("/title", this.text("tl.count", [rows.length]));
			this.byId("tlTable").removeSelections(true);
			this.onSelect();
			this._charts();
		},
		/* Visual filters: rejection, request type, domain, source system. Each counts the templates the other filters leave. */
		_charts: function () {
			if (!this._all || this.getView().getModel("tl").getProperty("/filterMode") !== "visual") { return; }
			var that = this, C = this.colors, f = this.getView().getModel("tl").getProperty("/f"), T = this._T(),
				cnt = function (dim) { var o = {}; that._all.filter(function (t) { return that._match(t, dim); }).forEach(function (t) { var k = that._keys(t)[dim]; o[k] = (o[k] || 0) + 1; }); return o; },
				keep = function (dim) { return function (x) { return x.value || f[dim].indexOf(x.key) > -1; }; },
				byVal = function (a, b) { return b.value - a.value; },
				st = cnt("status"), ty = cnt("types"), dm = cnt("domains"), sy = cnt("systems"),
				stCol = { published: C.pos, draft: C.neutral, inReview: C.crit, approved: C.info, archived: "#a9b4be" },
				syCol = { c4c: C.brand, erp: C.info, sf: "#7858ff" };
			this.byId("vfTlStatus").setOption(VF.donut(this, ST_KEYS.map(function (k) { return { key: k, name: that.text("ts.st." + k), value: st[k] || 0, color: stCol[k] }; }).filter(keep("status")), f.status), true);
			this.byId("vfTlType").setOption(VF.hbar(this, T.types.map(function (x) { return { key: x.key, name: that.text("ts.type." + x.key), value: ty[x.key] || 0, color: C.brand }; })
				.filter(keep("types")).sort(byVal), f.types, { labelWidth: 132, empty: this.text("tl.none") }), true);
			this.byId("vfTlDomain").setOption(VF.hbar(this, T.grants.map(function (g) { return { key: g, name: that._domainText(g), value: dm[g] || 0, color: C.brand }; })
				.filter(keep("domains")).sort(byVal), f.domains, { labelWidth: 112, empty: this.text("tl.none") }), true);
			this.byId("vfTlSystem").setOption(VF.donut(this, Object.keys(T.systemNames).map(function (k) { return { key: k, name: T.systemNames[k], value: sy[k] || 0, color: syCol[k] || C.brand }; }).filter(keep("systems")), f.systems), true);
		},
		onVfSelect: function (oEvent) {
			var d = oEvent.getParameter("data"), dim = oEvent.getSource().data("dim"), m = this.getView().getModel("tl");
			if (!d || !d.key) { return; }
			m.setProperty("/f/" + dim, VF.toggle(m.getProperty("/f/" + dim), d.key));
			this._apply();
		},
		onTab: function () { this._apply(); },
		onClear: function () { var m = this.getView().getModel("tl"), f = EMPTY(); f.q = m.getProperty("/f/q"); m.setProperty("/f", f); this._apply(); },
		onRefData: function () { this.router().navTo("refdata"); },
		/* Selection: new version (published, no draft yet), archive (published, no draft), delete (drafts only) */
		_selected: function () {
			var T = this._T(), t = this.byId("tlTable");
			return t ? t.getSelectedItems().map(function (it) { var id = it.getBindingContext("tl").getProperty("id"); return T.templates.filter(function (x) { return x.id === id; })[0]; }) : [];
		},
		onSelect: function () {
			var s = this._selected(), au = !!this.getView().getModel("tl").getProperty("/canAuthor"), pub = au && s.length > 0 && s.every(function (t) { return t.status === "published" && !t.draft; });
			this.getView().getModel("tl").setProperty("/can", { newVersion: pub, archive: pub,
				delete: au && s.length > 0 && s.every(function (t) { return (t.status === "draft") || (t.draft && t.draft.status === "draft"); }) });
		},
		onNewVersions: function () {
			var s = this._selected(), me = this._T().me, now = (this.getOwnerComponent().getModel("users").getProperty("/now") || "").replace("T", " ").slice(0, 16), that = this;
			s.forEach(function (t) {
				var w = {};
				["en", "ar", "descEn", "descAr", "sections", "settings", "target", "accountType"].forEach(function (k) { w[k] = JSON.parse(JSON.stringify(t[k] === undefined ? "" : t[k])); });
				t.draft = Object.assign(w, { status: "draft", version: t.version + 1, owner: me, approver: "", updated: now });
			});
			if (s.length === 1) { this.router().navTo("template", { id: s[0].id }); return; }
			MessageToast.show(that.text("tl.versionsOpened", [s.length]));
			this._apply();
		},
		onArchive: function () {
			var s = this._selected(), that = this;
			MessageBox.confirm(this.text("tl.archiveQ", [s.length]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				s.forEach(function (t) { t.status = "archived"; });
				that._apply();
			} });
		},
		onDelete: function () {
			var s = this._selected(), T = this._T(), that = this;
			MessageBox.confirm(this.text("tl.deleteQ", [s.length]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				s.forEach(function (t) { if (t.draft) { t.draft = null; } else { T.templates.splice(T.templates.indexOf(t), 1); } });
				that._apply();
			} });
		},
		_scopeList: function (domain, sys) { var T = this._T(), f = (T.scope[domain] || {})[sys], l; (T.schema[domain] || []).forEach(function (g) { g.fields.forEach(function (x) { if (x.path === f) { l = x.list; } }); }); return l; },
		_valText: function (list, code) {
			var v = ((this._T().refLists[list] || {}).values || []).filter(function (x) { return x.code === code; })[0];
			return v ? (this.lang() === "ar" ? v.ar : v.en) : code;
		},
		_scopeText: function (t) {
			var w = t.draft || t;
			var tg = w.target || t.target, scoped = (this._T().scopeSystems || []).indexOf(tg) >= 0;
			return (scoped ? (w.accountType ? this._valText(this._scopeList(t.domain, tg), w.accountType) : this.text("ts.scopeAll")) + " · " : "") + this._sysName(tg);
		},
		onOpen: function (oEvent) {
			var o = this.rowContext(oEvent, "tl").getObject();
			this.router().navTo("template", { id: o.id });
		},

		/* New template: domain, request type, names. The starter layout for the type comes from the registry. */
		onNew: function () {
			var that = this, T = this._T();
			var m = new JSONModel({
				domain: T.grants[0], type: "", ar: "", en: "", target: "c4c", systems: [], origin: "source", hint: this.text("nt.hint"),
				domains: T.grants.map(function (g) { return { key: g, text: that._domainText(g) }; }),
				types: T.types.map(function (t) { return { key: t.key, icon: t.icon, text: that.text("ts.type." + t.key), desc: that.text("ts.typeDesc." + t.key), selected: false }; })
			});
			(this._pNew || (this._pNew = Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.NewTemplate", controller: this }).then(function (d) {
				that.getView().addDependent(d); return d;
			}))).then(function (d) { d.setModel(m, "nt"); that.byId("ntTypes").removeSelections(true); that.onNewScope(); d.open(); });
		},
		/* The source systems the domain has tables in (vendors: ERP only). The account type of a C4C template is set later,
		   on its field in the studio (ADR-0015 §1b). */
		onNewScope: function () {
			var T = this._T(), m = this.byId("ntDialog").getModel("nt"), d = m.getData(), sys = T.systems[d.domain] || ["c4c", "erp"];
			m.setProperty("/systems", sys.map(function (k) { return { key: k, text: this._sysName(k) }; }, this));
			if (sys.indexOf(d.target) < 0) { m.setProperty("/target", sys[0]); }
			m.setProperty("/scopeNote", (T.scopeSystems || []).indexOf(m.getProperty("/target")) >= 0 ? this.text("nt.scopeHint") : this.text("nt.scopeHintGen", [this._sysName(m.getProperty("/target"))]));
		},
		onNewType: function (oEvent) {
			var m = this.byId("ntDialog").getModel("nt"), o = oEvent.getParameter("listItem").getBindingContext("nt").getObject();
			m.setProperty("/type", o.key);
			m.setProperty("/hint", this.text("nt.hint." + o.key));
			this.onNewScope();
		},
		onNewCancel: function () { this.byId("ntDialog").close(); },
		onNewClosed: function () {},
		onNewCreate: function () {
			var T = this._T(), m = this.byId("ntDialog").getModel("nt"), d = m.getData(), S = new Tpl.Studio(T, d.domain),
				type = T.types.filter(function (t) { return t.key === d.type; })[0], n = 1, id;
			do { id = "TPL_" + d.domain.replace(/s$/, "").toUpperCase() + "_" + d.type.toUpperCase() + (n > 1 ? "_" + n : ""); n++; } while (T.templates.some(function (t) { return t.id === id; }));
			// The starter keeps only the fields the source system has a column for; a create starter gets the system's
			// account-type field first (C4C: its value is set on the field in the studio; ERP: a choice on the form)
			// A custom template starts empty: the author defines its fields (ADR-0015 §1c)
			var custom = d.origin === "custom", starter = custom ? [{ id: "s1", en: "Details", ar: "التفاصيل", fields: [] }] : S.starter(d.type), field = S.scopeField(d.target);
			starter.forEach(function (sec) { sec.fields = sec.fields.filter(function (f) { return S.available(f.path, d.target); }); });
			if (!custom && d.type === "create" && field && starter.length && !S.onForm({ sections: starter })[field]) { starter[0].fields.unshift({ path: field }); }
			T.templates.unshift({
				id: id, domain: d.domain, type: d.type, target: d.target, accountType: "", origin: custom ? "custom" : "source", customFields: [], en: d.en, ar: d.ar, descEn: "", descAr: "", status: "draft", version: 1, owner: T.me, approver: "",
				updated: this.getOwnerComponent().getModel("users").getProperty("/now") ? this.getOwnerComponent().getModel("users").getProperty("/now").replace("T", " ").slice(0, 16) : "",
				sections: starter,
				settings: { matchCheck: !!type.matchDefault || custom, matchFields: type.matchDefault && !custom ? ["name", "mobile"].filter(function (p) { return S.available(p, d.target); }) : [], attachments: type.secondApproval ? [d.domain === "vendors" ? "bank" : "tax"] : [] },
				usage: { requests: 0, rejected: 0, corrected: [] }, history: [], isNew: true
			});
			this.byId("ntDialog").close();
			this.router().navTo("template", { id: id });
		}
	});
});
