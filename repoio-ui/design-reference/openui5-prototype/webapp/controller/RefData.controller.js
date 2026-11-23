sap.ui.define([
	"repoio/proto/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/proto/util/visualFilter"
], function (BaseController, JSONModel, VF) {
	"use strict";

	var DIMS = ["kinds", "domains", "systems", "owners", "codes", "origins"],
		EMPTY = function () { return { q: "", kinds: [], domains: [], systems: [], owners: [], codes: [], origins: [] }; },
		KINDS = ["parent", "levels", "flat"];

	/* Reference data management (ADR-0017), in the layout of Test cases. In the product the lists come from the refdata API
	   (filtered by the steward's domain grants on the server); the prototype keeps changes in the page's model. */
	return BaseController.extend("repoio.proto.controller.RefData", {
		onInit: function () {
			var m = new JSONModel({ f: EMPTY(), filterMode: "visual", tab: "all", rows: [], opts: {}, active: 0 });
			this.getView().setModel(m, "rd");
			m.attachPropertyChange(function (e) { if (e.getParameter("path") === "/filterMode") { this._charts(); } }, this);
			this.router().getRoute("refdata").attachPatternMatched(this._onMatched, this);
		},
		_R: function () { return this.getOwnerComponent().getModel("refdata").getData(); },
		_onMatched: function () {
			var that = this;
			Promise.all([this.getOwnerComponent().getModel("refdata").dataLoaded(), this.data().dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () { that._apply(); });
		},
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return this.domainName(d) || id;
		},
		_kind: function (l) { return l.levels && l.levels.length ? "levels" : l.parent || (l.children || []).length ? "parent" : "flat"; },
		_name: function (code) { var l = this._R().lists.filter(function (x) { return x.code === code; })[0]; return l ? (this.lang() === "ar" ? l.ar : l.en) : code; },
		/* "Governorate → Territory", or the levels of a tree list */
		_hier: function (l) {
			var that = this, ar = this.lang() === "ar", sep = " → ";
			if (l.levels && l.levels.length) { return l.levels.map(function (x) { return ar ? x.ar : x.en; }).join(sep); }
			if (l.parent) { return this._name(l.parent) + sep + (ar ? l.ar : l.en); }
			if ((l.children || []).length) { return (ar ? l.ar : l.en) + sep + l.children.map(function (c) { return that._name(c); }).join("، "); }
			return "";
		},
		_keys: function (l) {
			return { kinds: this._kind(l), domains: l.domains, systems: l.systems, owners: [l.owner], origins: [l.origin],
				codes: l.values.some(function (v) { return v.status === "proposed" || !!v.pending; }) ? [l.code] : [] };
		},
		_match: function (l, except, noTab) {
			var m = this.getView().getModel("rd"), f = m.getProperty("/f"), k = this._keys(l), tab = m.getProperty("/tab"), q = (f.q || "").trim().toLowerCase();
			if (!noTab) {
				if (tab === "hier" && this._kind(l) === "flat") { return false; }
				if (tab === "waiting" && !k.codes.length) { return false; }
				if (tab === "unused" && l.usedBy.length) { return false; }
			}
			if (q && [l.code, l.en, l.ar].concat(l.values.map(function (v) { return v.en + " " + v.ar + " " + v.code; })).join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			return DIMS.every(function (d) { var v = [].concat(k[d]); return d === except || !f[d].length || f[d].some(function (x) { return v.indexOf(x) > -1; }); });
		},
		_apply: function () {
			var R = this._R(), m = this.getView().getModel("rd"), f = m.getProperty("/f"), ar = this.lang() === "ar", that = this,
				all = R.lists, owners = {}, doms = {};
			all.forEach(function (l) { owners[l.owner] = that.personLabel(l.owner); l.domains.forEach(function (d) { doms[d] = 1; }); });
			var waiting = all.reduce(function (a, l) { return a + l.values.filter(function (v) { return v.status === "proposed" || !!v.pending; }).length; }, 0),
				hier = all.filter(function (l) { return that._kind(l) !== "flat"; }).length;
			m.setProperty("/summary", this.text("rd.summary", [all.length, hier, waiting]));
			m.setProperty("/opts", {
				kinds: KINDS.map(function (k) { return { key: k, text: that.text("rd.kind." + k) }; }),
				domains: Object.keys(doms).map(function (k) { return { key: k, text: that._domainText(k) }; }),
				systems: Object.keys(R.systemNames).map(function (k) { return { key: k, text: R.systemNames[k] }; }),
				owners: Object.keys(owners).map(function (k) { return { key: k, text: owners[k] }; }),
				origins: ["source", "upload"].map(function (k) { return { key: k, text: that.text("rd.origin." + k) }; })
			});
			var base = all.filter(function (l) { return that._match(l, null, true); }),
				cnt = function (fn) { return base.filter(fn).length; };
			m.setProperty("/tabs", { all: this.text("tl.tab.all", [base.length]),
				hier: this.text("rd.tab.hier", [cnt(function (l) { return that._kind(l) !== "flat"; })]),
				waiting: this.text("rd.tab.waiting", [cnt(function (l) { return l.values.some(function (v) { return v.status === "proposed" || !!v.pending; }); })]),
				unused: this.text("rd.tab.unused", [cnt(function (l) { return !l.usedBy.length; })]) });
			m.setProperty("/tabHint", this.text("rd.tabHint." + m.getProperty("/tab")));
			var n = DIMS.reduce(function (a, d) { return a + f[d].length; }, 0);
			m.setProperty("/active", n);
			m.setProperty("/clearText", this.text("md.clear", [n]));
			var rows = all.filter(function (l) { return that._match(l); }).map(function (l) {
				var appr = l.values.filter(function (v) { return v.status === "approved" && !v.node; }).length,
					w = l.values.filter(function (v) { return v.status === "proposed" || !!v.pending; }).length, seeds = Object.keys(l.seed || {}),
					tpls = {}, kind = that._kind(l);
				l.usedBy.forEach(function (u) { tpls[u.template] = 1; });
				return {
					code: l.code, name: ar ? l.ar : l.en, version: l.version, hierText: that._hier(l),
					hierIcon: kind === "levels" ? "sap-icon://tree" : "sap-icon://chain-link",
					domainText: l.domains.map(function (d) { return that._domainText(d); }).join("، ") || "–",
					systemText: l.systems.map(function (s) { return R.systemNames[s]; }).join(" · "),
					approved: that.text("rd.approvedN", [appr]), waiting: w, waitingText: that.text("rd.waitingN", [w]),
					origin: l.origin, originText: that.text("rd.origin." + l.origin),
					seedText: l.origin === "source" ? seeds.map(function (s) { return l.seed[s].column; }).join(" · ") : l.lastUpload ? l.lastUpload.file : "",
					seedSub: l.origin === "source" ? seeds.map(function (s) { return that.text("rd.seedSub", [R.systemNames[s], l.seed[s].approved, l.seed[s].distinct]); }).join(" · ")
						: l.lastUpload ? that.text("rd.uploadSub", [l.lastUpload.at, that.personLabel(l.lastUpload.by)]) : that.text("rd.noUpload"),
					usedText: l.usedBy.length ? that.text("rd.usedN", [Object.keys(tpls).length]) : that.text("rd.unused"),
					owner: that.personLabel(l.owner), ownerKey: l.owner
				};
			});
			m.setProperty("/rows", rows);
			m.setProperty("/title", this.text("rd.count", [rows.length]));
			this._charts();
		},
		_charts: function () {
			var m = this.getView().getModel("rd");
			if (!this._R().lists || m.getProperty("/filterMode") !== "visual") { return; }
			var that = this, C = this.colors, f = m.getProperty("/f"), R = this._R(),
				cnt = function (dim) { var o = {}; R.lists.filter(function (l) { return that._match(l, dim); }).forEach(function (l) { [].concat(that._keys(l)[dim]).forEach(function (k) { o[k] = (o[k] || 0) + 1; }); }); return o; },
				keep = function (dim) { return function (x) { return x.value || f[dim].indexOf(x.key) > -1; }; },
				byVal = function (a, b) { return b.value - a.value; },
				kd = cnt("kinds"), dm = cnt("domains"), sy = cnt("systems");
			this.byId("vfRdKind").setOption(VF.donut(this, KINDS.map(function (k) { return { key: k, name: that.text("rd.kind." + k), value: kd[k] || 0,
				color: { parent: C.brand, levels: "#7858ff", flat: C.neutral }[k] }; }).filter(keep("kinds")), f.kinds), true);
			this.byId("vfRdDomain").setOption(VF.hbar(this, Object.keys(dm).map(function (k) { return { key: k, name: that._domainText(k), value: dm[k], color: C.brand }; })
				.filter(keep("domains")).sort(byVal), f.domains, { labelWidth: 112, empty: this.text("rd.none") }), true);
			// Values waiting for approval, per list
			var wl = R.lists.filter(function (l) { return that._match(l, "codes"); }).map(function (l) {
				return { key: l.code, name: that._name(l.code), value: l.values.filter(function (v) { return v.status === "proposed" || !!v.pending; }).length, color: C.crit };
			}).filter(keep("codes")).sort(byVal).slice(0, 6);
			this.byId("vfRdWait").setOption(VF.hbar(this, wl, f.codes, { labelWidth: 132, empty: this.text("rd.noneWaiting") }), true);
			this.byId("vfRdSystem").setOption(VF.donut(this, Object.keys(R.systemNames).map(function (k) { return { key: k, name: R.systemNames[k], value: sy[k] || 0,
				color: { c4c: C.brand, erp: C.info, sf: "#7858ff" }[k] }; }).filter(keep("systems")), f.systems), true);
		},
		onVfSelect: function (oEvent) {
			var d = oEvent.getParameter("data"), dim = oEvent.getSource().data("dim"), m = this.getView().getModel("rd");
			if (!d || !d.key) { return; }
			m.setProperty("/f/" + dim, VF.toggle(m.getProperty("/f/" + dim), d.key));
			this._apply();
		},
		onFilter: function () { this._apply(); },
		onTab: function () { this._apply(); },
		onClear: function () { var m = this.getView().getModel("rd"), f = EMPTY(); f.q = m.getProperty("/f/q"); m.setProperty("/f", f); this._apply(); },
		onTemplates: function () { this.router().navTo("templates"); },
		onOpen: function (oEvent) { this.router().navTo("refList", { id: oEvent.getSource().getBindingContext("rd").getProperty("code") }); }
	});
});
