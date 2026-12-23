sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/visualFilter",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"repoio/console/util/refApi",
	"repoio/console/util/refNewList",
	"repoio/console/util/refUpload",
	"repoio/console/util/refPick",
	"repoio/console/util/directory",
	"repoio/console/util/views"
], function (BaseController, JSONModel, VF, MessageToast, MessageBox, Ref, NewList, Upload, pick, Directory, Views) {
	"use strict";

	var DIMS = ["kinds", "domains", "systems", "owners", "codes", "origins"],
		EMPTY = function () { return { q: "", kinds: [], domains: [], systems: [], owners: [], codes: [], origins: [] }; },
		KINDS = ["parent", "levels", "flat"];

	/* Reference data management (ADR-0017, openspec/changes/reference-data), in the layout of Test cases. */
	return BaseController.extend("repoio.console.controller.RefData", {
		onInit: function () {
			var m = new JSONModel({ f: EMPTY(), filterMode: "compact", tab: "all", rows: [], opts: {}, active: 0, can: {} });
			this.getView().setModel(m, "rd");
			m.attachPropertyChange(function (e) { if (e.getParameter("path") === "/filterMode") { this._charts(); } }, this);
			Directory.me().then(function (me) { this._me = me; }.bind(this));
			this.router().getRoute("refdata").attachPatternMatched(this._onMatched, this);
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "refData", button: "rdViews", routes: ["refdata", "refList"], model: "rd", paths: ["/f", "/tab"], after: function () { this._apply(); } });
		},
		_R: function () { return { lists: this._lists || [], systemNames: this.getOwnerComponent().getModel("templates").getProperty("/systemNames") || {} }; },
		_onMatched: function () {
			this._vw.enter();
			var that = this;
			Promise.all([this.data().dataLoaded(), this.getOwnerComponent().getModel("templates").dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () { that._read(); });
		},
		/* The lists are read on every visit: another steward may have uploaded or decided meanwhile */
		_read: function () {
			var that = this;
			return Ref.lists().then(function (l) { that._lists = l; that._apply(); }, function (e) { that._fail(e); });
		},
		_fail: function (e) { MessageBox.error((e && e.detail) || this.text("p.rf.failed")); },
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return this.domainName(d) || id;
		},
		_kind: function (l) { return l.kind === "flat" && l.children.length ? "parent" : l.kind; },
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
				codes: l.waiting ? [l.code] : [] };
		},
		_match: function (l, except, noTab) {
			var m = this.getView().getModel("rd"), f = m.getProperty("/f"), k = this._keys(l), tab = m.getProperty("/tab"), q = (f.q || "").trim().toLowerCase();
			if (!noTab) {
				if (tab === "hier" && this._kind(l) === "flat") { return false; }
				if (tab === "waiting" && !k.codes.length) { return false; }
			}
			if (q && [l.code, l.en, l.ar].join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			return DIMS.every(function (d) { var v = [].concat(k[d]); return d === except || !f[d].length || f[d].some(function (x) { return v.indexOf(x) > -1; }); });
		},
		_apply: function () {
			var R = this._R(), m = this.getView().getModel("rd"), f = m.getProperty("/f"), ar = this.lang() === "ar", that = this,
				all = R.lists, owners = {}, doms = {};
			all.forEach(function (l) { owners[l.owner] = that.personLabel(l.owner); l.domains.forEach(function (d) { doms[d] = 1; }); });
			var waiting = all.reduce(function (a, l) { return a + l.waiting; }, 0),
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
				waiting: this.text("rd.tab.waiting", [cnt(function (l) { return l.waiting > 0; })]) });
			m.setProperty("/tabHint", this.text("rd.tabHint." + m.getProperty("/tab")));
			var n = DIMS.reduce(function (a, d) { return a + f[d].length; }, 0);
			m.setProperty("/active", n);
			m.setProperty("/clearText", this.text("md.clear", [n]));
			var rows = all.filter(function (l) { return that._match(l); }).map(function (l) {
				return {
					code: l.code, name: ar ? l.ar : l.en, version: l.version, hierText: that._hier(l),
					hierIcon: that._kind(l) === "levels" ? "sap-icon://tree" : "sap-icon://chain-link",
					domainText: l.domains.map(function (d) { return that._domainText(d); }).join("، ") || "–",
					systemText: l.systems.map(function (s) { return R.systemNames[s] || s; }).join(" · "),
					approved: that.text("rd.approvedN", [l.approved]), waiting: l.waiting, waitingText: that.text("rd.waitingN", [l.waiting]),
					origin: l.origin, originText: that.text("rd.origin." + l.origin), seedText: "", seedSub: that.text("rd.updatedAt", [l.updated]),
					ownerKey: l.owner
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
				return { key: l.code, name: that._name(l.code), value: l.waiting, color: C.crit };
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
		onNewList: function () {
			var that = this;
			NewList.open(this, this._lists || [], function (l) { that.router().navTo("refList", { id: l.code }); });
		},
		_sel: function () {
			var L = this._lists || [];
			return this.byId("rdTable").getSelectedItems().map(function (i) { var c = i.getBindingContext("rd").getProperty("code"); return L.filter(function (l) { return l.code === c; })[0]; }).filter(Boolean);
		},
		onSelect: function () {
			var s = this._sel(), me = this._me;
			this.getView().getModel("rd").setProperty("/can", { sync: false,
				// only the owner deletes a list, and only one no other list hangs under; the server checks both again
				del: s.length === 1 && s[0].owner === me && !s[0].children.length });
		},
		_forList: function (title, then) { pick(this, this.text(title), this._sel(), this._lists || [], this.onNewList.bind(this), then); },
		onDownloadSel: function () {
			var that = this;
			this._forList("rd.x.download", function (l) { Ref.download(l.code).then(null, function (e) { that._fail(e); }); });
		},
		onUploadSel: function () {
			var that = this;
			this._forList("rd.upload", function (l) { Upload.open(that, l, function () { that._read(); }); });
		},
		onSyncSel: function () { /* source-system origin: the next slice (model/pages.json, later) */ },
		onDelete: function () {
			var that = this, l = this._sel()[0];
			MessageBox.confirm(this.text("rd.del.q", [this._name(l.code)]), { emphasizedAction: MessageBox.Action.CANCEL, onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				Ref.remove(l.code).then(function () { MessageToast.show(that.text("rd.del.done", [1])); return that._read(); }, function (e) { that._fail(e); });
			} });
		},
		onOpen: function (oEvent) { this.router().navTo("refList", { id: this.rowContext(oEvent, "rd").getProperty("code") }); }
	});
});
