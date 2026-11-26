sap.ui.define([
	"repoio/proto/controller/BaseController",
	"repoio/proto/util/templates",
	"repoio/proto/util/requests",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast"
], function (BaseController, Tpl, Req, JSONModel, MessageToast) {
	"use strict";

	var FAV = "repoio-cat-favs", RECENT = "repoio-cat-recent",
		EMPTY = function () { return { domains: [], types: [], systems: [] }; };

	/* Templates catalog (J3). In the product the templates API returns the published templates of the caller's granted domains
	   only (rule 14); the page never filters for security, it shows what it receives. */
	return BaseController.extend("repoio.proto.controller.TemplatesCatalog", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ q: "", f: EMPTY(), opts: {}, groups: [], quick: [], active: 0, record: null }), "cat");
			this.router().getRoute("catalog").attachPatternMatched(this._onMatched, this);
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_onMatched: function (oEvent) {
			var that = this, q = ((oEvent.getParameter("arguments") || {})["?query"]) || {}, C = this.getOwnerComponent();
			Promise.all([C.getModel("templates").dataLoaded(), C.getModel("workflows").dataLoaded(), C.getModel("requests").dataLoaded(), this.data().dataLoaded(), C.bundleReady]).then(function () {
				var m = that.getView().getModel("cat");
				m.setProperty("/record", q.record || null);
				if (q.domain) { m.setProperty("/f/domains", [q.domain]); }
				that._apply();
			});
		},
		_domain: function (id) { return (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0]; },
		_sysName: function (k) { return (this._T().systemNames || {})[k] || k; },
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
		_card: function (t, favs) {
			var that = this, T = this._T(), ar = this.lang() === "ar", S = new Tpl.Studio(T, t.domain), type = (T.types.filter(function (x) { return x.key === t.type; })[0] || {}),
				wf = Req.workflow(T, this.getOwnerComponent().getModel("workflows").getData(), t.id), chips = [], d = this._domain(t.domain),
				sf = S.scopeField(t.target), list = sf && (S.def(sf) || {}).list;
			if (S.scoped(t)) { chips.push({ text: t.accountType ? this._valText(list, t.accountType) : this.text("ts.scopeAll"), icon: "sap-icon://customer", state: "Information" }); }
			chips.push({ text: this._sysName(t.target), icon: "sap-icon://it-system", state: "None" });
			if (t.settings.matchCheck) { chips.push({ text: this.text("cat.chip.match"), icon: "sap-icon://duplicate", state: "None" }); }
			(t.settings.attachments || []).forEach(function (k) {
				var a = T.attachKinds.filter(function (x) { return x.key === k; })[0];
				if (a) { chips.push({ text: ar ? a.ar : a.en, icon: "sap-icon://attachment", state: "None" }); }
			});
			if (type.secondApproval) { chips.push({ text: this.text("cat.chip.second"), icon: "sap-icon://shield", state: "Warning" }); }
			if ((t.customFields || []).length) { chips.push({ text: this.text("cat.chip.custom", [t.customFields.length]), icon: "sap-icon://add-product", state: "Indication05" }); }
			var steps = wf.use ? Req.steps(this.getOwnerComponent().getModel("requests").getData(), t, wf.use) : [],
				used = (t.usage && t.usage.requests) || 0;
			return {
				id: t.id, name: ar ? t.ar : t.en, desc: ar ? t.descAr : t.descEn, typeIcon: type.icon, type: t.type,
				where: (d ? this.domainName(d) : t.domain) + " · " + this.text("ts.type." + t.type), version: "v" + t.version,
				chips: chips, ok: !!wf.use, fav: favs.indexOf(t.id) >= 0,
				flowText: steps.map(function (s) { return that._stepText(s); }).join("  →  "),
				gapText: wf.pending.length ? this.text("cat.gapPending", [ar ? wf.pending[0].ar : wf.pending[0].en, wf.pending[0].version, this.text("wl.st." + wf.pending[0].status)]) : this.text("cat.gapNone"),
				usedText: used ? this.text("cat.used", [used.toLocaleString(ar ? "ar-EG" : "en-US")]) : this.text("cat.usedNone"),
				search: [t.id, t.en, t.ar, t.descEn, t.descAr].join(" ").toLowerCase()
			};
		},
		_apply: function () {
			var that = this, T = this._T(), m = this.getView().getModel("cat"), f = m.getProperty("/f"), q = (m.getProperty("/q") || "").trim().toLowerCase(),
				favs = this.store(FAV) || [], recent = this.store(RECENT) || [], recId = m.getProperty("/record"), rec = recId ? this._record(recId) : null,
				ar = this.lang() === "ar";
			// What the templates API returns for this user: published versions of the granted domains
			var mine = T.templates.filter(function (t) { return T.grants.indexOf(t.domain) >= 0 && t.status === "published"; });
			if (rec) {
				var typeOf = {}; T.types.forEach(function (x) { typeOf[x.key] = x; });
				mine = mine.filter(function (t) { return t.domain === rec.domain && (typeOf[t.type] || {}).target; });
				m.setProperty("/recordText", this.text("cat.recordText", [ar ? rec.rec.name : (rec.rec.nameEn || rec.rec.name), rec.rec.id]));
			}
			var cards = mine.map(function (t) { return that._card(t, favs); }),
				pass = function (c, t) {
					return (!q || c.search.indexOf(q) >= 0) && (!f.domains.length || f.domains.indexOf(t.domain) >= 0) &&
						(!f.types.length || f.types.indexOf(t.type) >= 0) && (!f.systems.length || f.systems.indexOf(t.target) >= 0);
				};
			var groups = [];
			T.grants.forEach(function (g) {
				var items = cards.filter(function (c, i) { return mine[i].domain === g && pass(c, mine[i]); });
				// Ready templates first, then the most used
				items.sort(function (a, b) { return (b.ok - a.ok) || (mine.filter(function (t) { return t.id === b.id; })[0].usage.requests - mine.filter(function (t) { return t.id === a.id; })[0].usage.requests); });
				if (!items.length) { return; }
				var d = that._domain(g);
				groups.push({ key: g, title: d ? that.domainName(d) : g, icon: d && d.icon, color: d && d.color, items: items,
					sub: that.text("cat.groupSub", [items.length, items.filter(function (c) { return c.ok; }).length]) });
			});
			m.setProperty("/groups", groups);
			// Favourites first, then recently used, while the filters are clear
			var all = {}; cards.forEach(function (c) { all[c.id] = c; });
			var quick = [];
			if (!q && !f.domains.length && !f.types.length && !f.systems.length && !rec) {
				favs.concat(recent).forEach(function (id) { if (all[id] && all[id].ok && !quick.some(function (c) { return c.id === id; })) { quick.push(all[id]); } });
			}
			m.setProperty("/quick", quick.slice(0, 4));
			var doms = T.grants.map(function (g) { var d = that._domain(g); return d ? that.domainName(d) : g; });
			m.setProperty("/summary", this.text("cat.summary", [mine.length, doms.join(ar ? "، " : ", ")]));
			m.setProperty("/opts", {
				domains: T.grants.map(function (g) { var d = that._domain(g); return { key: g, text: d ? that.domainName(d) : g }; }),
				types: T.types.map(function (x) { return { key: x.key, text: that.text("ts.type." + x.key) }; }),
				systems: Object.keys(T.systemNames).filter(function (k) { return mine.some(function (t) { return t.target === k; }); }).map(function (k) { return { key: k, text: T.systemNames[k] }; })
			});
			var n = f.domains.length + f.types.length + f.systems.length;
			m.setProperty("/active", n);
			m.setProperty("/clearText", this.text("md.clear", [n]));
			var me = T.me, open = this.getOwnerComponent().getModel("requests").getProperty("/requests").filter(function (r) { return r.requester === me && Req.isOpen(r); }).length;
			m.setProperty("/mineText", this.text("cat.mine", [open]));
		},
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
