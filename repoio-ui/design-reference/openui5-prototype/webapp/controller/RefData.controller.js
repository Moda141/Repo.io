sap.ui.define([
	"repoio/proto/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/proto/util/visualFilter",
	"sap/m/Dialog", "sap/m/Button", "sap/m/Input", "sap/m/Label", "sap/m/Select", "sap/m/MultiComboBox", "sap/m/CheckBox", "sap/m/VBox",
	"sap/m/RadioButtonGroup", "sap/m/RadioButton", "sap/m/SegmentedButton", "sap/m/SegmentedButtonItem", "sap/m/MessageStrip", "sap/m/MessageToast",
	"sap/ui/core/Item", "sap/ui/core/ListItem", "sap/m/MessageBox"
], function (BaseController, JSONModel, VF, Dialog, Button, Input, Label, Select, MultiComboBox, CheckBox, VBox, RadioButtonGroup, RadioButton,
	SegmentedButton, SegmentedButtonItem, MessageStrip, MessageToast, Item, ListItem, MessageBox) {
	"use strict";

	var DIMS = ["kinds", "domains", "systems", "owners", "codes", "origins"],
		EMPTY = function () { return { q: "", kinds: [], domains: [], systems: [], owners: [], codes: [], origins: [] }; },
		KINDS = ["parent", "levels", "flat"];

	/* Reference data management (ADR-0017), in the layout of Test cases. In the product the lists come from the refdata API
	   (filtered by the steward's domain grants on the server); the prototype keeps changes in the page's model. */
	return BaseController.extend("repoio.proto.controller.RefData", {
		onInit: function () {
			var m = new JSONModel({ f: EMPTY(), filterMode: "visual", tab: "all", rows: [], opts: {}, active: 0, can: {} });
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
		/* New list (ADR-0017 §1a): the steward chooses where its values come from — nothing is preselected. A source-system
		   list follows one column of the chosen system; an Excel list is filled from its template after it is created. The
		   hierarchy (flat, under a parent list, or levels) is set here and filled by the source and the Excel template. */
		onNewList: function () {
			var that = this;
			Promise.all([this.getOwnerComponent().getModel("sync").dataLoaded(), this.data().dataLoaded()]).then(function () { that._newList(); });
		},
		_newList: function () {
			var that = this, R = this._R(), T = this.text.bind(this), ar = this.lang() === "ar",
				TM = this.getOwnerComponent().getModel("templates").getData(),
				doms = (this.data().getProperty("/domains") || []).filter(function (d) { return (TM.grants || []).indexOf(d.id) > -1; }),
				used = {};
			R.lists.forEach(function (l) { Object.keys(l.seed || {}).forEach(function (s) { used[s + ":" + l.seed[s].column] = l.code; }); });
			/* Every connected source system in the Connections hub (ADR-0006/0016) — not only SAP — with the tables its catalog
			   discovered and their columns. File uploads are left out: that is the Excel origin. */
			var S = this.getOwnerComponent().getModel("sync").getData(), catalog = {}, conns = [],
				SYS = { c4c: "c4c", hana: "erp" };
			(this.data().getProperty("/connections") || []).filter(function (c) { return c.type !== "file"; }).forEach(function (c) {
				var sys = SYS[c.type] || c.id, t = catalog[c.id] = {};
				conns.push({ key: c.id, text: ar ? c.name : c.nameEn, sys: sys, info: R.systemNames[sys] || "" });
				var add = function (table, cols) {
					t[table] = { cols: {} };
					cols.forEach(function (col) {
						var full = table + "." + col.name, feeds = Object.keys(used).filter(function (k) { return k.split(":")[0] === sys && (k.slice(sys.length + 1) === full || k.slice(-full.length - 1) === "." + full); })[0];
						t[table].cols[col.name] = { key: col.name, en: col.label || col.name, ar: "", feeds: feeds ? used[feeds] : "" };
					});
				};
				((S.catalog || {})[c.id] || []).forEach(function (table) { add(table, (S.source || {})[table] || []); });
				((c.props || {}).resources || []).forEach(function (r) { add(r.name, (r.columns || []).map(function (n) { return { name: n }; })); });
			});
			var m = new JSONModel({ origin: -1, srcSystem: "", table: "", column: "", tables: [], cols: [], ar: "", en: "", domains: [],
				kind: "flat", parent: "", levelsEn: "", levelsAr: "", leafOnly: true, ok: false, hint: "" });
			var setTables = function () {
				var c = catalog[m.getProperty("/srcSystem")] || {};
				m.setProperty("/tables", Object.keys(c).sort().map(function (t) { return { key: t, text: t }; }));
				m.setProperty("/table", ""); m.setProperty("/cols", []); m.setProperty("/column", "");
			};
			var setCols = function () {
				var t = (catalog[m.getProperty("/srcSystem")] || {})[m.getProperty("/table")];
				m.setProperty("/cols", t ? Object.keys(t.cols).sort().map(function (k) { var c = t.cols[k];
					return { key: k, text: k, info: (ar ? c.ar : c.en) + (c.feeds ? " · " + T("rd.nl.hasList", [c.feeds]) : "") }; }) : []);
				m.setProperty("/column", "");
			};
			var pickCol = function () {
				var t = (catalog[m.getProperty("/srcSystem")] || {})[m.getProperty("/table")], c = t && t.cols[m.getProperty("/column")];
				if (c) { m.setProperty("/en", c.en); }
			};
			/* The list code is made from the English name; the steward never types it */
			var codeOf = function (en) {
				var base = (en || "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "LIST", code = base, n = 2;
				while (R.lists.some(function (l) { return l.code === code; })) { code = base.slice(0, 21) + "_" + n++; }
				return code;
			};
			var check = function () {
				var d = m.getData(), lv = d.levelsEn.split(",").filter(function (x) { return x.trim(); }),
					lva = d.levelsAr.split(/[,،]/).filter(function (x) { return x.trim(); }),
					t = (catalog[d.srcSystem] || {})[d.table], feeds = t && t.cols[d.column] && t.cols[d.column].feeds;
				m.setProperty("/hint", d.origin === 0 && feeds ? T("rd.nl.colTaken", [feeds]) : "");
				m.setProperty("/ok", (d.origin === 1 || (d.origin === 0 && !!d.column && !feeds)) && !!d.ar.trim() && !!d.en.trim() && d.domains.length > 0 &&
					(d.kind !== "parent" || !!d.parent) && (d.kind !== "levels" || (lv.length >= 2 && lv.length <= 5 && lva.length === lv.length)));
			};
			m.attachPropertyChange(function (e) {
				var p = e.getParameter("path");
				if (p === "/origin") { m.setProperty("/srcSystem", ""); setTables(); }
				if (p === "/srcSystem") { setTables(); }
				if (p === "/table") { setCols(); }
				if (p === "/column") { pickCol(); }
				check();
			});
			var f = function (label, ctl, req, vis) { var b = new VBox({ items: [new Label({ text: label, required: !!req, labelFor: ctl, wrapping: true }), ctl] }).addStyleClass("repoioRlField"); if (vis) { b.applySettings({ visible: vis }); } return b; };
			var src = "{= ${nl>/origin} === 0 }", chosen = "{= ${nl>/origin} === 1 || (${nl>/origin} === 0 && !!${nl>/column}) }";
			var dlg = new Dialog({ title: T("rd.nl.title"), contentWidth: "36rem", content: [new VBox({ items: [
				// 1. Where the values come from — first, and no default; the rest of the form follows from it
				f(T("rd.c.origin"), new RadioButtonGroup({ selectedIndex: "{nl>/origin}", columns: 2, buttons: [
					new RadioButton({ text: T("rd.origin.source") }), new RadioButton({ text: T("rd.origin.upload") })] }), true),
				// 2a. Source system → table → column
				f(T("rd.nl.srcSystem"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/srcSystem}",
					showSecondaryValues: true, items: [new ListItem({ key: "", text: "" })].concat(conns.map(function (c) { return new ListItem({ key: c.key, text: c.text, additionalText: c.key }); })) }), true, src),
				f(T("rd.nl.table"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/table}", textDirection: "LTR",
					items: { path: "nl>/tables", template: new Item({ key: "{nl>key}", text: "{nl>text}" }), templateShareable: false } }), true, "{= ${nl>/origin} === 0 && !!${nl>/srcSystem} }"),
				f(T("rd.nl.column"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/column}", showSecondaryValues: true,
					items: { path: "nl>/cols", template: new ListItem({ key: "{nl>key}", text: "{nl>text}", additionalText: "{nl>info}" }), templateShareable: false } }), true, "{= ${nl>/origin} === 0 && !!${nl>/table} }"),
				new MessageStrip({ text: "{nl>/hint}", type: "Warning", showIcon: true, visible: "{= !!${nl>/hint} }" }),
				new MessageStrip({ text: T("rd.nl.srcNote"), type: "Information", showIcon: true, visible: "{= ${nl>/origin} === 0 && !!${nl>/column} && !${nl>/hint} }" }),
				new MessageStrip({ text: T("rd.nl.xlsNote"), type: "Information", showIcon: true, visible: "{= ${nl>/origin} === 1 }" }),
				// 3. The list itself, once its origin is settled
				f(T("ts.cf.nameAr"), new Input({ value: "{nl>/ar}", textDirection: "RTL", valueLiveUpdate: true }), true, chosen),
				f(T("ts.cf.nameEn"), new Input({ value: "{nl>/en}", textDirection: "LTR", valueLiveUpdate: true }), true, chosen),
				f(T("tl.vf.domain"), new MultiComboBox({ width: "100%", selectedKeys: "{nl>/domains}", items: doms.map(function (d) { return new Item({ key: d.id, text: that.domainName(d) }); }) }), true, chosen),
				f(T("rd.c.hier"), new SegmentedButton({ selectedKey: "{nl>/kind}", items: ["flat", "parent", "levels"].map(function (k) {
					return new SegmentedButtonItem({ key: k, text: T(k === "flat" ? "rd.flat" : k === "parent" ? "rd.nl.underParent" : "rd.kind.levels") }); }) }), false, chosen),
				f(T("rd.nl.parent"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/parent}",
					items: [new Item({ key: "", text: "" })].concat(R.lists.filter(function (l) { return !(l.levels || []).length; }).map(function (l) { return new Item({ key: l.code, text: ar ? l.ar : l.en }); })) }), true, "{= (" + chosen.slice(3, -2) + ") && ${nl>/kind} === 'parent' }"),
				f(T("rd.nl.levelsEn"), new Input({ value: "{nl>/levelsEn}", textDirection: "LTR", valueLiveUpdate: true, placeholder: "Stage, Grade" }), true, "{= (" + chosen.slice(3, -2) + ") && ${nl>/kind} === 'levels' }"),
				f(T("rd.nl.levelsAr"), new Input({ value: "{nl>/levelsAr}", textDirection: "RTL", valueLiveUpdate: true, placeholder: "المرحلة، الصف" }), true, "{= (" + chosen.slice(3, -2) + ") && ${nl>/kind} === 'levels' }"),
				new CheckBox({ text: T("rd.hint.leafOnly"), selected: "{nl>/leafOnly}", visible: "{= (" + chosen.slice(3, -2) + ") && ${nl>/kind} === 'levels' }" })
			] }).addStyleClass("sapUiSmallMargin repoioRlForm")],
				beginButton: new Button({ text: T("rd.nl.create"), type: "Emphasized", enabled: "{nl>/ok}", press: function () {
					var d = m.getData(), code = codeOf(d.en), now = (that.getOwnerComponent().getModel("users").getProperty("/now") || "2026-11-23T16:00").replace("T", " ").slice(0, 16),
						// Systems: a source list starts with its source system; an Excel list with the systems of its domains (the file's `systems` column narrows a value)
						conn = conns.filter(function (c) { return c.key === d.srcSystem; })[0],
						systems = d.origin === 0 ? [conn.sys] : Object.keys(R.systemNames).filter(function (s) { return d.domains.some(function (dm) { return (TM.systems[dm] || []).indexOf(s) > -1; }); }),
						lv = d.kind === "levels" ? d.levelsEn.split(",").map(function (x, i) { return { en: x.trim(), ar: d.levelsAr.split(/[,،]/)[i].trim() }; }) : [],
						l = { code: code, en: d.en.trim(), ar: d.ar.trim(), domains: d.domains, systems: systems, parent: d.kind === "parent" ? d.parent : "", children: [],
							levels: lv, leafOnly: d.kind === "levels" && d.leafOnly, owner: R.me, version: 1, updated: now, origin: d.origin === 0 ? "source" : "upload",
							lastSync: "", lastUpload: null, syncNew: [], seed: {}, values: [], usedBy: [],
							history: [{ at: now, who: R.me, en: "List created", ar: "أُنشئت القائمة" }] };
					if (d.origin === 0) {
						// A source outside SAP becomes a system of its own (its codes get a code_<system> column in the template)
						if (!R.systemNames[conn.sys]) { R.systemNames[conn.sys] = conn.text; }
						l.seed[conn.sys] = { column: d.table + "." + d.column, distinct: 0, approved: 0, connection: d.srcSystem };
						// Prototype: what the first profile of the column would find; in the product POST /refdata/lists/{code}/sync does it
						l.syncNew = [1, 2, 3].map(function (n) { var o = {}; o[conn.sys] = 40 * n + 7;
							return { code: "V" + n, en: d.en.trim() + " " + n, ar: d.ar.trim() + " " + n, systems: [conn.sys], found: o, note: T("rd.nl.sampleNote") }; });
					}
					R.lists.push(l);
					if (l.parent) { R.lists.filter(function (x) { return x.code === l.parent; })[0].children.push(code); }
					TM.refLists[code] = { en: l.en, ar: l.ar, values: [], seed: l.seed };
					dlg.close();
					MessageToast.show(T("rd.nl.created", [ar ? l.ar : l.en]));
					that.router().navTo("refList", { id: code });
				} }),
				endButton: new Button({ text: T("common.cancel"), press: function () { dlg.close(); } }),
				afterClose: function () { dlg.destroy(); } });
			dlg.setModel(m, "nl");
			this.getView().addDependent(dlg);
			dlg.open();
		},
		/* Table actions. Sync, template and upload run on the list's own page (one list); several source lists sync at once. */
		_sel: function () {
			var R = this._R();
			return this.byId("rdTable").getSelectedItems().map(function (i) { var c = i.getBindingContext("rd").getProperty("code"); return R.lists.filter(function (l) { return l.code === c; })[0]; }).filter(Boolean);
		},
		onSelect: function () {
			var s = this._sel();
			this.getView().getModel("rd").setProperty("/can", { one: s.length === 1, sync: s.length > 0 && s.every(function (l) { return l.origin === "source"; }), del: s.length > 0 });
		},
		_run: function (action) {
			var l = this._sel()[0];
			this.getOwnerComponent()._refAction = { code: l.code, action: action };
			this.router().navTo("refList", { id: l.code });
		},
		onDownloadSel: function () { this._run("download"); },
		onUploadSel: function () { this._run("upload"); },
		onSyncSel: function () {
			var that = this, now = this._now(), n = 0, lists = this._sel();
			lists.forEach(function (l) {
				var fresh = (l.syncNew || []).filter(function (x) { return !l.values.some(function (v) { return v.code === x.code; }); });
				fresh.forEach(function (x) { l.values.push(Object.assign({ status: "proposed", source: "seed", by: "", note: "" }, x)); });
				n += fresh.length; l.lastSync = now;
				l.history.unshift({ at: now, who: that._R().me, en: "Synced from source: " + fresh.length + " new codes", ar: "مزامنة من المصدر: " + fresh.length + " رمز جديد" });
			});
			this.byId("rdTable").removeSelections(true); this.onSelect();
			this._apply();
			MessageToast.show(this.text("rd.syncedN", [lists.length, n]));
		},
		_now: function () { return (this.getOwnerComponent().getModel("users").getProperty("/now") || "2026-11-23T16:00").replace("T", " ").slice(0, 16); },
		/* Delete a list: only one nothing depends on — no template or custom field uses it and no child list hangs under it.
		   A list in use is never deleted; its values are retired instead (ADR-0017 §4). */
		onDelete: function () {
			var that = this, R = this._R(), TM = this.getOwnerComponent().getModel("templates").getData(), ar = this.lang() === "ar", ok = [], blocked = [];
			this._sel().forEach(function (l) {
				var tpls = {}; l.usedBy.forEach(function (u) { tpls[u.template] = 1; });
				if (l.usedBy.length) { blocked.push(that.text("rd.del.used", [ar ? l.ar : l.en, Object.keys(tpls).join(", ")])); }
				else if ((l.children || []).length) { blocked.push(that.text("rd.del.children", [ar ? l.ar : l.en, l.children.join(", ")])); }
				else { ok.push(l); }
			});
			var go = function () {
				ok.forEach(function (l) {
					R.lists.splice(R.lists.indexOf(l), 1);
					delete TM.refLists[l.code];
					R.lists.forEach(function (p) { p.children = (p.children || []).filter(function (c) { return c !== l.code; }); });
				});
				that.byId("rdTable").removeSelections(true); that.onSelect();
				that._apply();
				if (blocked.length) { MessageBox.warning(that.text("rd.del.some", [ok.length]), { details: blocked.join("<br/>") }); }
				else { MessageToast.show(that.text("rd.del.done", [ok.length])); }
			};
			if (!ok.length) { go(); return; }
			MessageBox.confirm(this.text("rd.del.q", [ok.map(function (l) { return ar ? l.ar : l.en; }).join("، ")]), {
				emphasizedAction: MessageBox.Action.OK, onClose: function (a) { if (a === MessageBox.Action.OK) { go(); } } });
		},
		onOpen: function (oEvent) { this.router().navTo("refList", { id: oEvent.getSource().getBindingContext("rd").getProperty("code") }); }
	});
});
