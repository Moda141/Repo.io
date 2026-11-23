sap.ui.define([
	"repoio/proto/controller/BaseController",
	"repoio/proto/util/templates",
	"sap/ui/model/json/JSONModel",
	"sap/ui/core/Fragment",
	"repoio/proto/util/visualFilter"
], function (BaseController, Tpl, JSONModel, Fragment, VF) {
	"use strict";

	var EMPTY = function () { return { q: "", status: [], types: [], scopes: [], systems: [], domains: [] }; },
		ST_ORDER = ["published", "inReview", "approved", "draft", "archived"],
		STATUS = {
		draft: ["None", "sap-icon://edit"], inReview: ["Warning", "sap-icon://pending"], approved: ["Information", "sap-icon://approvals"],
		published: ["Success", "sap-icon://sys-enter-2"], archived: ["None", "sap-icon://inbox"]
	};

	/* Template authoring (J6, ADR-0015): the templates of the steward's granted domains. In the product the list comes from
	   the templates API, filtered by role→domain grants on the server; new templates and their versions are stored in the
	   control plane. The prototype keeps changes in the page's model for the session. */
	return BaseController.extend("repoio.proto.controller.TemplatesList", {
		STATUS: STATUS,
		onInit: function () {
			var m = new JSONModel({ f: EMPTY(), filterMode: "visual", rows: [], opts: {}, active: 0 });
			this.getView().setModel(m, "tl");
			// Charts follow the filter mode: drawn when the visual filters show
			m.attachPropertyChange(function (e) { if (e.getParameter("path") === "/filterMode") { this._charts(); } }, this);
			this.router().getRoute("templates").attachPatternMatched(this._onMatched, this);
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_onMatched: function () {
			var that = this;
			Promise.all([this.getOwnerComponent().getModel("templates").dataLoaded(), this.data().dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				that._apply();
			});
		},
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return this.domainName(d) || id;
		},
		/* The keys each filter looks at: status, request type, what the template is for (C4C account type, or all types),
		   source system and domain */
		_keys: function (t) {
			var w = t.draft || t, tg = w.target || t.target, scoped = (this._T().scopeSystems || []).indexOf(tg) >= 0;
			return { status: t.status, types: t.type, scopes: scoped && w.accountType ? tg + ":" + w.accountType : "all", systems: tg, domains: t.domain };
		},
		_scopeName: function (k, domain) {
			if (k === "all") { return this.text("ts.scopeAll"); }
			var x = k.split(":");
			return this._valText(this._scopeList(domain, x[0]), x[1]);
		},
		/* Does a template pass every filter except the one named (so a chart counts what the other filters leave)? */
		_match: function (t, except) {
			var f = this.getView().getModel("tl").getProperty("/f"), k = this._keys(t), q = (f.q || "").trim().toLowerCase();
			if (q && [t.id, t.en, t.ar].join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			return ["status", "types", "scopes", "systems", "domains"].every(function (d) { return d === except || !f[d].length || f[d].indexOf(k[d]) > -1; });
		},
		_apply: function () {
			var T = this._T(), m = this.getView().getModel("tl"), ar = this.lang() === "ar", that = this, f = m.getProperty("/f");
			this._all = T.templates.filter(function (t) { return T.grants.indexOf(t.domain) >= 0; });
			var all = this._all, review = 0, requests = 0, scopes = {};
			all.forEach(function (t) {
				var w = t.draft || t;
				if (w.status === "inReview" || w.status === "approved") { review++; }
				requests += t.usage.requests;
				scopes[that._keys(t).scopes] = that._scopeName(that._keys(t).scopes, t.domain);
			});
			m.setProperty("/summary", this.text("tl.summary", [all.length, review, requests.toLocaleString(ar ? "ar-EG" : "en-US")]));
			m.setProperty("/opts", {
				status: ST_ORDER.map(function (k) { return { key: k, text: that.text("ts.st." + k) }; }),
				types: T.types.map(function (x) { return { key: x.key, text: that.text("ts.type." + x.key) }; }),
				scopes: Object.keys(scopes).map(function (k) { return { key: k, text: scopes[k] }; }),
				systems: [{ key: "c4c", text: "SAP C4C" }, { key: "erp", text: "SAP ERP" }],
				domains: T.grants.map(function (g) { return { key: g, text: that._domainText(g) }; })
			});
			var n = ["status", "types", "scopes", "systems", "domains"].reduce(function (a, d) { return a + f[d].length; }, 0);
			m.setProperty("/active", n);
			m.setProperty("/clearText", this.text("md.clear", [n]));
			var rows = all.filter(function (t) { return that._match(t); }).map(function (t) {
				var s = STATUS[t.status], u = t.usage, rate = u.requests ? u.rejected / u.requests * 100 : null,
					draft = t.draft ? that.text("tl.draftOf", [t.draft.version, that.text("ts.st." + t.draft.status)]) : "";
				return {
					id: t.id, name: ar ? t.ar : t.en, desc: ar ? t.descAr : t.descEn, domainText: that._domainText(t.domain),
					typeText: that.text("ts.type." + t.type), scopeText: that._scopeText(t), typeIcon: (T.types.filter(function (x) { return x.key === t.type; })[0] || {}).icon,
					versionText: "v" + t.version, statusText: that.text("ts.st." + t.status), statusState: s[0], statusIcon: s[1], draftText: draft,
					owner: that.personLabel(t.owner), updated: (t.draft || t).updated, requests: u.requests ? u.requests.toLocaleString(ar ? "ar-EG" : "en-US") : "–",
					rejectText: rate === null ? "–" : rate.toLocaleString(ar ? "ar-EG" : "en-US", { maximumFractionDigits: 1 }) + "%",
					rejectState: rate === null ? "None" : rate >= 10 ? "Error" : rate >= 5 ? "Warning" : "Success"
				};
			});
			m.setProperty("/rows", rows);
			m.setProperty("/title", this.text("tl.count", [rows.length]));
			this._charts();
		},
		/* Visual filters: status, request type, what it is for, source system. Each counts the templates the other filters leave. */
		_charts: function () {
			if (!this._all || this.getView().getModel("tl").getProperty("/filterMode") !== "visual") { return; }
			var that = this, C = this.colors, f = this.getView().getModel("tl").getProperty("/f"),
				cnt = function (dim) { var o = {}, dom = {}; that._all.filter(function (t) { return that._match(t, dim); }).forEach(function (t) { var k = that._keys(t)[dim]; o[k] = (o[k] || 0) + 1; dom[k] = t.domain; }); o._dom = dom; return o; },
				keep = function (dim) { return function (x) { return x.value || f[dim].indexOf(x.key) > -1; }; },
				byVal = function (a, b) { return b.value - a.value; },
				st = cnt("status"), ty = cnt("types"), sc = cnt("scopes"), sy = cnt("systems"),
				stCol = { published: C.pos, inReview: C.crit, approved: C.info, draft: C.neutral, archived: "#d5dadd" };
			this.byId("vfTlStatus").setOption(VF.donut(this, ST_ORDER.map(function (k) { return { key: k, name: that.text("ts.st." + k), value: st[k] || 0, color: stCol[k] }; }).filter(keep("status")), f.status), true);
			this.byId("vfTlType").setOption(VF.hbar(this, this._T().types.map(function (x) { return { key: x.key, name: that.text("ts.type." + x.key), value: ty[x.key] || 0, color: C.brand }; })
				.filter(keep("types")).sort(byVal), f.types, { labelWidth: 132, empty: this.text("tl.none") }), true);
			this.byId("vfTlScope").setOption(VF.hbar(this, Object.keys(sc).filter(function (k) { return k !== "_dom"; }).map(function (k) { return { key: k, name: that._scopeName(k, sc._dom[k]), value: sc[k], color: C.brand }; })
				.concat(f.scopes.filter(function (k) { return !sc[k]; }).map(function (k) { return { key: k, name: k, value: 0 }; })).sort(byVal).slice(0, 6), f.scopes, { labelWidth: 112, empty: this.text("tl.none") }), true);
			this.byId("vfTlSystem").setOption(VF.donut(this, ["c4c", "erp"].map(function (k) { return { key: k, name: k === "erp" ? "SAP ERP" : "SAP C4C", value: sy[k] || 0, color: k === "erp" ? C.info : C.brand }; }).filter(keep("systems")), f.systems), true);
		},
		onVfSelect: function (oEvent) {
			var d = oEvent.getParameter("data"), dim = oEvent.getSource().data("dim"), m = this.getView().getModel("tl");
			if (!d || !d.key) { return; }
			m.setProperty("/f/" + dim, VF.toggle(m.getProperty("/f/" + dim), d.key));
			this._apply();
		},
		onClear: function () { var m = this.getView().getModel("tl"), f = EMPTY(); f.q = m.getProperty("/f/q"); m.setProperty("/f", f); this._apply(); },
		onFilter: function () { this._apply(); },
		/* What the template is for: the account type (or all) and the target system, both set by its author */
		_scopeList: function (domain, sys) { var T = this._T(), f = (T.scope[domain] || {})[sys], l; (T.schema[domain] || []).forEach(function (g) { g.fields.forEach(function (x) { if (x.path === f) { l = x.list; } }); }); return l; },
		_valText: function (list, code) {
			var v = ((this._T().refLists[list] || {}).values || []).filter(function (x) { return x.code === code; })[0];
			return v ? (this.lang() === "ar" ? v.ar : v.en) : code;
		},
		_scopeText: function (t) {
			var w = t.draft || t;
			var tg = w.target || t.target, scoped = (this._T().scopeSystems || []).indexOf(tg) >= 0;
			return (scoped ? (w.accountType ? this._valText(this._scopeList(t.domain, tg), w.accountType) : this.text("ts.scopeAll")) + " · " : "") + (tg === "erp" ? "SAP ERP" : "SAP C4C");
		},
		onOpen: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("tl").getObject();
			this.router().navTo("template", { id: o.id });
		},

		/* New template: domain, request type, names. The starter layout for the type comes from the registry. */
		onNew: function () {
			var that = this, T = this._T();
			var m = new JSONModel({
				domain: T.grants[0], type: "", ar: "", en: "", target: "c4c", systems: [], hint: this.text("nt.hint"),
				domains: T.grants.map(function (g) { return { key: g, text: that._domainText(g) }; }),
				types: T.types.map(function (t) { return { key: t.key, icon: t.icon, text: that.text("ts.type." + t.key), desc: that.text("ts.typeDesc." + t.key), selected: false }; })
			});
			(this._pNew || (this._pNew = Fragment.load({ id: this.getView().getId(), name: "repoio.proto.fragment.NewTemplate", controller: this }).then(function (d) {
				that.getView().addDependent(d); return d;
			}))).then(function (d) { d.setModel(m, "nt"); that.byId("ntTypes").removeSelections(true); that.onNewScope(); d.open(); });
		},
		/* The source systems the domain has tables in (vendors: ERP only). The account type of a C4C template is set later,
		   on its field in the studio (ADR-0015 §1b). */
		onNewScope: function () {
			var T = this._T(), m = this.byId("ntDialog").getModel("nt"), d = m.getData(), sys = T.systems[d.domain] || ["c4c", "erp"];
			m.setProperty("/systems", sys.map(function (k) { return { key: k, text: k === "erp" ? "SAP ERP" : "SAP C4C" }; }));
			if (sys.indexOf(d.target) < 0) { m.setProperty("/target", sys[0]); }
			m.setProperty("/scopeNote", (T.scopeSystems || []).indexOf(m.getProperty("/target")) >= 0 ? this.text("nt.scopeHint") : this.text("nt.scopeHintErp"));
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
			var starter = S.starter(d.type), field = S.scopeField(d.target);
			starter.forEach(function (sec) { sec.fields = sec.fields.filter(function (f) { return S.available(f.path, d.target); }); });
			if (d.type === "create" && field && starter.length && !S.onForm({ sections: starter })[field]) { starter[0].fields.unshift({ path: field }); }
			var wfs = T.workflows.filter(function (w) { return w.domain === d.domain && (!w.writeback || w.writeback === d.target) && (!type.secondApproval || w.secondApproval); });
			T.templates.unshift({
				id: id, domain: d.domain, type: d.type, target: d.target, accountType: "", en: d.en, ar: d.ar, descEn: "", descAr: "", status: "draft", version: 1, owner: T.me, approver: "",
				updated: this.getOwnerComponent().getModel("users").getProperty("/now") ? this.getOwnerComponent().getModel("users").getProperty("/now").replace("T", " ").slice(0, 16) : "",
				sections: starter,
				settings: { matchCheck: !!type.matchDefault, matchFields: type.matchDefault ? ["name", "mobile"] : [], attachments: type.secondApproval ? [d.domain === "vendors" ? "bank" : "tax"] : [],
					workflows: wfs.length === 1 ? [wfs[0].id] : [] },
				usage: { requests: 0, rejected: 0, corrected: [] }, history: [], isNew: true
			});
			this.byId("ntDialog").close();
			this.router().navTo("template", { id: id });
		}
	});
});
