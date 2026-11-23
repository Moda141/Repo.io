sap.ui.define([
	"repoio/proto/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/proto/util/visualFilter",
	"sap/m/Dialog", "sap/m/Button", "sap/m/Input", "sap/m/Label", "sap/m/Select", "sap/m/MultiComboBox", "sap/m/CheckBox", "sap/m/VBox",
	"sap/m/RadioButtonGroup", "sap/m/RadioButton", "sap/m/SegmentedButton", "sap/m/SegmentedButtonItem", "sap/m/MessageStrip", "sap/m/MessageToast",
	"sap/ui/core/Item", "sap/m/SuggestionItem"
], function (BaseController, JSONModel, VF, Dialog, Button, Input, Label, Select, MultiComboBox, CheckBox, VBox, RadioButtonGroup, RadioButton,
	SegmentedButton, SegmentedButtonItem, MessageStrip, MessageToast, Item, SuggestionItem) {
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
		/* New list (ADR-0017 §1a): the steward chooses where its values come from — nothing is preselected. A source-system
		   list follows one column of the chosen system; an Excel list is filled from its template after it is created. The
		   hierarchy (flat, under a parent list, or levels) is set here and filled by the source and the Excel template. */
		onNewList: function () {
			var that = this, R = this._R(), T = this.text.bind(this), ar = this.lang() === "ar",
				TM = this.getOwnerComponent().getModel("templates").getData(),
				doms = (this.data().getProperty("/domains") || []).filter(function (d) { return (TM.grants || []).indexOf(d.id) > -1; }),
				used = {};
			R.lists.forEach(function (l) { Object.keys(l.seed || {}).forEach(function (s) { used[s + ":" + l.seed[s].column] = l.code; }); });
			var m = new JSONModel({ ar: "", en: "", code: "", domains: [], systems: [], origin: -1, srcSystem: "", column: "", kind: "flat", parent: "",
				levelsEn: "", levelsAr: "", leafOnly: true, ok: false, cols: [], hint: "" });
			/* Columns of the chosen system and domains, from the source tables mapped to the model (ADR-0015 §1b) */
			var cols = function () {
				var d = m.getData(), out = [], seen = {};
				d.domains.forEach(function (dom) {
					(TM.schema[dom] || []).forEach(function (g) {
						g.fields.forEach(function (f) {
							[f].concat(f.columns || []).forEach(function (c) {
								var col = c === f ? (f.src || {})[d.srcSystem] : f.src && f.src[d.srcSystem] && c.src && c.src[d.srcSystem] ? f.src[d.srcSystem] + "." + c.src[d.srcSystem] : "";
								if (col && !seen[col]) { seen[col] = 1; out.push({ key: col, text: col, info: (ar ? c.ar : c.en) + (used[d.srcSystem + ":" + col] ? " · " + T("rd.nl.hasList", [used[d.srcSystem + ":" + col]]) : "") }); }
							});
						});
					});
				});
				m.setProperty("/cols", out);
			};
			var check = function () {
				var d = m.getData(), code = d.code.toUpperCase(), lv = d.levelsEn.split(",").filter(function (x) { return x.trim(); }),
					lva = d.levelsAr.split(/[,،]/).filter(function (x) { return x.trim(); }), taken = R.lists.some(function (l) { return l.code === code; }),
					colTaken = d.origin === 0 && used[d.srcSystem + ":" + d.column];
				m.setProperty("/hint", taken ? T("rd.nl.codeTaken", [code]) : colTaken ? T("rd.nl.colTaken", [colTaken]) : "");
				m.setProperty("/ok", !!d.ar.trim() && !!d.en.trim() && /^[A-Z][A-Z0-9_]{1,23}$/.test(code) && !taken && d.domains.length > 0 && d.systems.length > 0 &&
					(d.origin === 1 || (d.origin === 0 && !!d.srcSystem && /^[\w]+(\.[\w]+){2,}$/.test(d.column) && !colTaken)) &&
					(d.kind !== "parent" || !!d.parent) && (d.kind !== "levels" || (lv.length >= 2 && lv.length <= 5 && lva.length === lv.length)));
			};
			m.attachPropertyChange(function (e) {
				var p = e.getParameter("path");
				if (p === "/domains" || p === "/srcSystem") { cols(); }
				if (p === "/systems" && m.getProperty("/systems").indexOf(m.getProperty("/srcSystem")) < 0) { m.setProperty("/srcSystem", ""); cols(); }
				check();
			});
			var f = function (label, ctl, req, vis) { var b = new VBox({ items: [new Label({ text: label, required: !!req, labelFor: ctl, wrapping: true }), ctl] }).addStyleClass("repoioRlField"); if (vis) { b.applySettings({ visible: vis }); } return b; };
			var colInput = new Input({ value: "{nl>/column}", valueLiveUpdate: true, textDirection: "LTR", showSuggestion: true, startSuggestion: 0, placeholder: "schema.table.column",
				suggestionItems: { path: "nl>/cols", template: new SuggestionItem({ key: "{nl>key}", text: "{nl>text}", description: "{nl>info}" }) } });
			var dlg = new Dialog({ title: T("rd.nl.title"), contentWidth: "36rem", content: [new VBox({ items: [
				f(T("ts.cf.nameAr"), new Input({ value: "{nl>/ar}", textDirection: "RTL", valueLiveUpdate: true }), true),
				f(T("ts.cf.nameEn"), new Input({ value: "{nl>/en}", textDirection: "LTR", valueLiveUpdate: true }), true),
				f(T("rd.nl.code"), new Input({ value: "{nl>/code}", textDirection: "LTR", valueLiveUpdate: true, maxLength: 24, placeholder: "EDU_STAGE" }), true),
				f(T("tl.vf.domain"), new MultiComboBox({ width: "100%", selectedKeys: "{nl>/domains}", items: doms.map(function (d) { return new Item({ key: d.id, text: that.domainName(d) }); }) }), true),
				f(T("rd.nl.systems"), new MultiComboBox({ width: "100%", selectedKeys: "{nl>/systems}", items: Object.keys(R.systemNames).map(function (k) { return new Item({ key: k, text: R.systemNames[k] }); }) }), true),
				// Where the values come from: no default
				f(T("rd.c.origin"), new RadioButtonGroup({ selectedIndex: "{nl>/origin}", columns: 2, buttons: [
					new RadioButton({ text: T("rd.origin.source") }), new RadioButton({ text: T("rd.origin.upload") })] }), true),
				f(T("rd.nl.srcSystem"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/srcSystem}",
					items: { path: "nl>/systems", template: new Item({ key: "{nl>}", text: { path: "nl>", formatter: function (k) { return R.systemNames[k]; } } }) } }), true, "{= ${nl>/origin} === 0 }"),
				f(T("rd.nl.column"), colInput, true, "{= ${nl>/origin} === 0 && !!${nl>/srcSystem} }"),
				new MessageStrip({ text: T("rd.nl.srcNote"), type: "Information", showIcon: true, visible: "{= ${nl>/origin} === 0 }" }),
				new MessageStrip({ text: T("rd.nl.xlsNote"), type: "Information", showIcon: true, visible: "{= ${nl>/origin} === 1 }" }),
				f(T("rd.c.hier"), new SegmentedButton({ selectedKey: "{nl>/kind}", items: ["flat", "parent", "levels"].map(function (k) {
					return new SegmentedButtonItem({ key: k, text: T(k === "flat" ? "rd.flat" : k === "parent" ? "rd.nl.underParent" : "rd.kind.levels") }); }) }), false),
				f(T("rd.nl.parent"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/parent}",
					items: [new Item({ key: "", text: "" })].concat(R.lists.filter(function (l) { return !(l.levels || []).length; }).map(function (l) { return new Item({ key: l.code, text: (ar ? l.ar : l.en) + " · " + l.code }); })) }), true, "{= ${nl>/kind} === 'parent' }"),
				f(T("rd.nl.levelsEn"), new Input({ value: "{nl>/levelsEn}", textDirection: "LTR", valueLiveUpdate: true, placeholder: "Stage, Grade" }), true, "{= ${nl>/kind} === 'levels' }"),
				f(T("rd.nl.levelsAr"), new Input({ value: "{nl>/levelsAr}", textDirection: "RTL", valueLiveUpdate: true, placeholder: "المرحلة، الصف" }), true, "{= ${nl>/kind} === 'levels' }"),
				new CheckBox({ text: T("rd.hint.leafOnly"), selected: "{nl>/leafOnly}", visible: "{= ${nl>/kind} === 'levels' }" }),
				new MessageStrip({ text: "{nl>/hint}", type: "Warning", showIcon: true, visible: "{= !!${nl>/hint} }" })
			] }).addStyleClass("sapUiSmallMargin repoioRlForm")],
				beginButton: new Button({ text: T("rd.nl.create"), type: "Emphasized", enabled: "{nl>/ok}", press: function () {
					var d = m.getData(), code = d.code.toUpperCase(), now = (that.getOwnerComponent().getModel("users").getProperty("/now") || "2026-11-23T16:00").replace("T", " ").slice(0, 16),
						lv = d.kind === "levels" ? d.levelsEn.split(",").map(function (x, i) { return { en: x.trim(), ar: d.levelsAr.split(/[,،]/)[i].trim() }; }) : [],
						l = { code: code, en: d.en.trim(), ar: d.ar.trim(), domains: d.domains, systems: d.systems, parent: d.kind === "parent" ? d.parent : "", children: [],
							levels: lv, leafOnly: d.kind === "levels" && d.leafOnly, owner: R.me, version: 1, updated: now, origin: d.origin === 0 ? "source" : "upload",
							lastSync: "", lastUpload: null, syncNew: [], seed: {}, values: [], usedBy: [],
							history: [{ at: now, who: R.me, en: "List created", ar: "أُنشئت القائمة" }] };
					if (d.origin === 0) {
						l.seed[d.srcSystem] = { column: d.column, distinct: 0, approved: 0 };
						// Prototype: what the first profile of the column would find; in the product POST /refdata/lists/{code}/sync does it
						l.syncNew = [1, 2, 3].map(function (n) { return { code: "V" + n, en: d.en.trim() + " " + n, ar: d.ar.trim() + " " + n, systems: [d.srcSystem], found: (function () { var o = {}; o[d.srcSystem] = 40 * n + 7; return o; })(), note: T("rd.nl.sampleNote") }; });
					}
					R.lists.push(l);
					if (l.parent) { R.lists.filter(function (x) { return x.code === l.parent; })[0].children.push(code); }
					TM.refLists[code] = { en: l.en, ar: l.ar, values: [], seed: l.seed };
					dlg.close();
					MessageToast.show(T("rd.nl.created", [code]));
					that.router().navTo("refList", { id: code });
				} }),
				endButton: new Button({ text: T("common.cancel"), press: function () { dlg.close(); } }),
				afterClose: function () { dlg.destroy(); } });
			dlg.setModel(m, "nl");
			this.getView().addDependent(dlg);
			dlg.open();
		},
		onOpen: function (oEvent) { this.router().navTo("refList", { id: oEvent.getSource().getBindingContext("rd").getProperty("code") }); }
	});
});
