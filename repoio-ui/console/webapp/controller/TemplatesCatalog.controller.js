sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/templates",
	"repoio/console/util/requests",
	"repoio/console/util/visualFilter",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast",
	"repoio/console/util/views"
], function (BaseController, Tpl, Req, VF, JSONModel, MessageToast, Views) {
	"use strict";

	var FAV = "repoio-cat-favs", RECENT = "repoio-cat-recent",
		DIMS = ["domains", "types", "systems", "avail"],
		EMPTY = function () { return { domains: [], types: [], systems: [], avail: [] }; };

	/* Templates catalog (J3), in the analytical list layout of Reference data. In the product the templates API returns the
	   published templates of the caller's granted domains only (rule 14); the page never filters for security, it shows what it
	   receives. */
	return BaseController.extend("repoio.console.controller.TemplatesCatalog", {
		onInit: function () {
			var m = new JSONModel({ q: "", f: EMPTY(), opts: {}, rows: [], active: 0, record: null, tab: "all", filterMode: "compact" });
			this.getView().setModel(m, "cat");
			m.attachPropertyChange(function (e) { if (e.getParameter("path") === "/filterMode") { this._charts(); } }, this);
			this.router().getRoute("catalog").attachPatternMatched(this._onMatched, this);
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "templatesCatalog", button: "catViews", routes: ["catalog", "newRequest"], model: "cat", paths: ["/f", "/q", "/tab"], after: function () { this._apply(); } });
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_onMatched: function (oEvent) {
			this._vw.enter();
			var that = this, q = ((oEvent.getParameter("arguments") || {})["?query"]) || {}, C = this.getOwnerComponent();
			Promise.all([C.getModel("templates").dataLoaded(), C.getModel("workflows").dataLoaded(), C.getModel("requests").dataLoaded(), this.data().dataLoaded(), C.bundleReady]).then(function () {
				var m = that.getView().getModel("cat");
				m.setProperty("/record", q.record || null);
				if (q.domain) { var f = EMPTY(); f.domains = [q.domain]; m.setProperty("/f", f); }
				that._apply();
			});
		},
		_domain: function (id) { return (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0]; },
		_domainText: function (id) { return this.text("nav.golden" + id.charAt(0).toUpperCase() + id.slice(1)); },
		_sysName: function (k) { return k ? (this._T().systemNames || {})[k] || k : this.text("p.noTarget"); },
		_valText: function (list, code) {
			var v = ((this._T().refLists[list] || {}).values || []).filter(function (x) { return x.code === String(code); })[0];
			return v ? (this.lang() === "ar" ? v.ar : v.en) : String(code);
		},
		_record: function (id) {
			var recs = this._T().records, out = null;
			Object.keys(recs).forEach(function (d) { recs[d].forEach(function (r) { if (r.id === id) { out = { domain: d, rec: r }; } }); });
			return out;
		},
		/* A step as the requester reads it: the step's name, or what the system does */
		_stepText: function (s) {
			if (s.kind === "apply") { return this.text("cr.step.apply"); }
			if (s.kind === "writeback") { return this.text("cr.step.writeback", [this._sysName(s.system)]); }
			return this.lang() === "ar" ? s.ar : s.en;
		},
		_row: function (t, favs, recent) {
			var that = this, T = this._T(), ar = this.lang() === "ar", S = new Tpl.Studio(T, t.domain), type = (T.types.filter(function (x) { return x.key === t.type; })[0] || {}),
				wf = Req.workflow(T, this.getOwnerComponent().getModel("workflows").getData(), t.id), chips = [],
				sf = S.scopeField(t.target), list = sf && (S.def(sf) || {}).list, used = (t.usage && t.usage.requests) || 0;
			if (t.settings.matchCheck) { chips.push({ text: this.text("cat.chip.match"), icon: "sap-icon://duplicate", state: "None" }); }
			(t.settings.attachments || []).forEach(function (k) {
				var a = T.attachKinds.filter(function (x) { return x.key === k; })[0];
				if (a) { chips.push({ text: ar ? a.ar : a.en, icon: "sap-icon://attachment", state: "None" }); }
			});
			if (type.secondApproval) { chips.push({ text: this.text("cat.chip.second"), icon: "sap-icon://shield", state: "Warning" }); }
			var steps = wf.use ? Req.steps(this.getOwnerComponent().getModel("requests").getData(), t, wf.use) : [];
			return {
				id: t.id, name: ar ? t.ar : t.en, desc: ar ? t.descAr : t.descEn, typeIcon: type.icon, typeText: this.text("ts.type." + t.type), version: "v" + t.version,
				domain: t.domain, domainText: this._domainText(t.domain), type: t.type, target: t.target, avail: wf.use ? "ready" : "gap",
				sysText: this._sysName(t.target),
				scopeText: S.scoped(t) ? (t.accountType ? this._valText(list, t.accountType) : this.text("ts.scopeAll")) : sf ? this.text("rf.scopeOnForm") : "",
				scopeIcon: S.scoped(t) ? "sap-icon://locked" : "sap-icon://edit", scopeState: S.scoped(t) ? "Information" : "None",
				customText: (t.customFields || []).length ? this.text("cat.chip.custom", [t.customFields.length]) : "",
				chips: chips, ok: !!wf.use, fav: favs.indexOf(t.id) >= 0, recent: recent.indexOf(t.id) >= 0,
				flowText: steps.map(function (s) { return that._stepText(s); }).join("  →  "),
				gapText: wf.pending.length ? this.text("cat.gapPending", [ar ? wf.pending[0].ar : wf.pending[0].en, wf.pending[0].version, this.text("wl.st." + wf.pending[0].status)]) : this.text("cat.gapNone"),
				usedText: used ? used.toLocaleString("en-US") : "–", used: used,
				search: [t.id, t.en, t.ar, t.descEn, t.descAr].join(" ").toLowerCase()
			};
		},
		/* Does a row pass the tab, the search and every filter except the one named (a chart counts what the others leave)? */
		_match: function (r, except, noTab) {
			var m = this.getView().getModel("cat"), f = m.getProperty("/f"), q = (m.getProperty("/q") || "").trim().toLowerCase(), tab = m.getProperty("/tab");
			if (!noTab && ((tab === "fav" && !r.fav) || (tab === "recent" && !r.recent) || (tab === "gap" && r.ok))) { return false; }
			if (q && r.search.indexOf(q) < 0) { return false; }
			var keys = { domains: r.domain, types: r.type, systems: r.target, avail: r.avail };
			return DIMS.every(function (d) { return d === except || !f[d].length || f[d].indexOf(keys[d]) > -1; });
		},
		_apply: function () {
			var that = this, T = this._T(), m = this.getView().getModel("cat"), f = m.getProperty("/f"), favs = this.store(FAV) || [], recent = this.store(RECENT) || [],
				recId = m.getProperty("/record"), rec = recId ? this._record(recId) : null, ar = this.lang() === "ar";
			// What the templates API returns for this user: published versions of the granted domains
			var mine = T.templates.filter(function (t) { return T.grants.indexOf(t.domain) >= 0 && t.status === "published"; });
			if (rec) {
				var typeOf = {}; T.types.forEach(function (x) { typeOf[x.key] = x; });
				mine = mine.filter(function (t) { return t.domain === rec.domain && (typeOf[t.type] || {}).target; });
				m.setProperty("/recordText", this.text("cat.recordText", [ar ? rec.rec.name : (rec.rec.nameEn || rec.rec.name), rec.rec.id]));
			}
			// Grants order, then ready templates first, then the most used
			var order = {}; T.grants.forEach(function (g, i) { order[g] = i; });
			this._all = mine.map(function (t) { return that._row(t, favs, recent); }).sort(function (a, b) { return (order[a.domain] - order[b.domain]) || (b.ok - a.ok) || (b.used - a.used); });
			var base = this._all.filter(function (r) { return that._match(r, null, true); }), n = function (fn) { return base.filter(fn).length; };
			m.setProperty("/tabs", { all: this.text("cat.tab.all", [base.length]), fav: this.text("cat.tab.fav", [n(function (r) { return r.fav; })]),
				recent: this.text("cat.tab.recent", [n(function (r) { return r.recent; })]), gap: this.text("cat.tab.gap", [n(function (r) { return !r.ok; })]) });
			m.setProperty("/tabHint", this.text("cat.tabHint." + m.getProperty("/tab")));
			var rows = this._all.filter(function (r) { return that._match(r); });
			m.setProperty("/rows", rows);
			m.setProperty("/title", this.text("cat.count", [rows.length]));
			m.setProperty("/summary", this.text("cat.summary", [mine.length, T.grants.map(function (g) { return that._domainText(g); }).join(ar ? "، " : ", ")]));
			m.setProperty("/opts", {
				domains: T.grants.map(function (g) { return { key: g, text: that._domainText(g) }; }),
				types: T.types.map(function (x) { return { key: x.key, text: that.text("ts.type." + x.key) }; }),
				systems: Object.keys(T.systemNames).filter(function (k) { return mine.some(function (t) { return t.target === k; }); }).map(function (k) { return { key: k, text: T.systemNames[k] }; }),
				avail: ["ready", "gap"].map(function (k) { return { key: k, text: that.text("cat.avail." + k) }; })
			});
			var act = DIMS.reduce(function (a, d) { return a + f[d].length; }, 0);
			m.setProperty("/active", act);
			m.setProperty("/clearText", this.text("md.clear", [act]));
			var me = T.me, open = this.getOwnerComponent().getModel("requests").getProperty("/requests").filter(function (r) { return r.requester === me && Req.isOpen(r); }).length;
			m.setProperty("/mineText", this.text("cat.mine", [open]));
			this._charts();
		},
		/* Visual filters: domain, request type, availability, target system. Each counts the templates the other filters leave. */
		_charts: function () {
			if (!this._all || this.getView().getModel("cat").getProperty("/filterMode") !== "visual") { return; }
			var that = this, C = this.colors, f = this.getView().getModel("cat").getProperty("/f"), T = this._T(),
				cnt = function (dim, key) { var o = {}; that._all.filter(function (r) { return that._match(r, dim); }).forEach(function (r) { o[r[key]] = (o[r[key]] || 0) + 1; }); return o; },
				keep = function (dim) { return function (x) { return x.value || f[dim].indexOf(x.key) > -1; }; },
				byVal = function (a, b) { return b.value - a.value; },
				dm = cnt("domains", "domain"), ty = cnt("types", "type"), av = cnt("avail", "avail"), sy = cnt("systems", "target"),
				syCol = { c4c: C.brand, erp: C.info, org: "#7858ff", sf: "#a78bfa" };
			this.byId("vfCatDomain").setOption(VF.hbar(this, T.grants.map(function (g) { return { key: g, name: that._domainText(g), value: dm[g] || 0, color: C.brand }; })
				.filter(keep("domains")).sort(byVal), f.domains, { labelWidth: 112, empty: this.text("cat.none") }), true);
			this.byId("vfCatType").setOption(VF.hbar(this, T.types.map(function (x) { return { key: x.key, name: that.text("ts.type." + x.key), value: ty[x.key] || 0, color: C.brand }; })
				.filter(keep("types")).sort(byVal), f.types, { labelWidth: 132, empty: this.text("cat.none") }), true);
			this.byId("vfCatAvail").setOption(VF.donut(this, [{ key: "ready", name: this.text("cat.avail.ready"), value: av.ready || 0, color: C.pos },
				{ key: "gap", name: this.text("cat.avail.gap"), value: av.gap || 0, color: C.crit }].filter(keep("avail")), f.avail), true);
			this.byId("vfCatSystem").setOption(VF.donut(this, Object.keys(T.systemNames).map(function (k) { return { key: k, name: T.systemNames[k], value: sy[k] || 0, color: syCol[k] || C.brand }; })
				.filter(keep("systems")), f.systems), true);
		},
		onVfSelect: function (oEvent) {
			var d = oEvent.getParameter("data"), dim = oEvent.getSource().data("dim"), m = this.getView().getModel("cat");
			if (!d || !d.key) { return; }
			m.setProperty("/f/" + dim, VF.toggle(m.getProperty("/f/" + dim), d.key));
			this._apply();
		},
		onTab: function () { this._apply(); },
		onFilter: function () { this._apply(); },
		onClear: function () { this.getView().getModel("cat").setProperty("/f", EMPTY()); this._apply(); },
		onClearRecord: function () { this.router().navTo("catalog", {}, true); },
		onFav: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("cat").getProperty("id"), favs = this.store(FAV) || [], i = favs.indexOf(id);
			if (i >= 0) { favs.splice(i, 1); } else { favs.unshift(id); }
			this.store(FAV, favs);
			MessageToast.show(this.text(i >= 0 ? "cat.unfaved" : "cat.faved"));
			this._apply();
		},
		onStart: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("cat").getObject();
			if (!o.ok) { MessageToast.show(o.gapText); return; }
			var recent = (this.store(RECENT) || []).filter(function (x) { return x !== o.id; });
			recent.unshift(o.id);
			this.store(RECENT, recent.slice(0, 6));
			var rec = this.getView().getModel("cat").getProperty("/record");
			this.router().navTo("newRequest", { id: o.id, "?query": rec ? { record: rec } : undefined });
		},
		onMine: function () { this.router().navTo("openRequests", { "?query": { tab: "mine" } }); },
		onOpenRequests: function () { this.router().navTo("openRequests"); }
	});
});
