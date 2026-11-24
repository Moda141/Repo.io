sap.ui.define([
	"repoio/proto/controller/BaseController",
	"repoio/proto/util/templates",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/VBox", "sap/m/HBox", "sap/m/FlexBox", "sap/m/Title", "sap/m/Text", "sap/m/Label", "sap/m/Link",
	"sap/m/Button", "sap/m/Input", "sap/m/TextArea", "sap/m/MaskInput", "sap/m/Select", "sap/m/ComboBox", "sap/m/MultiComboBox",
	"sap/m/MultiInput", "sap/m/Token", "sap/m/RadioButtonGroup", "sap/m/RadioButton", "sap/m/StepInput", "sap/m/DatePicker",
	"sap/m/Switch", "sap/m/CheckBox", "sap/m/SegmentedButton", "sap/m/SegmentedButtonItem",
	"sap/m/List", "sap/m/CustomListItem", "sap/m/StandardListItem", "sap/m/Table", "sap/m/Column", "sap/m/ColumnListItem",
	"sap/m/Toolbar", "sap/m/ToolbarSpacer", "sap/m/ObjectStatus", "sap/m/MessageStrip", "sap/m/Panel",
	"sap/m/SelectDialog", "sap/m/Dialog", "sap/m/MessagePopover", "sap/m/MessageItem",
	"sap/ui/core/Item", "sap/ui/core/ListItem", "sap/ui/core/Icon", "sap/ui/core/CustomData",
	"sap/ui/core/dnd/DragInfo", "sap/ui/core/dnd/DropInfo",
	"sap/ui/layout/Grid", "sap/ui/layout/GridData", "sap/ui/unified/FileUploader", "sap/base/i18n/ResourceBundle"
], function (BaseController, Tpl, JSONModel, MessageToast, MessageBox,
	VBox, HBox, FlexBox, Title, Text, Label, Link, Button, Input, TextArea, MaskInput, Select, ComboBox, MultiComboBox,
	MultiInput, Token, RadioButtonGroup, RadioButton, StepInput, DatePicker, Switch, CheckBox, SegmentedButton, SegmentedButtonItem,
	List, CustomListItem, StandardListItem, Table, Column, ColumnListItem, Toolbar, ToolbarSpacer, ObjectStatus, MessageStrip, Panel,
	SelectDialog, Dialog, MessagePopover, MessageItem, Item, ListItem, Icon, CustomData, DragInfo, DropInfo,
	Grid, GridData, FileUploader, ResourceBundle) {
	"use strict";

	var clone = Tpl.clone,
		STATUS = {
			draft: ["None", "sap-icon://edit"], inReview: ["Warning", "sap-icon://pending"], approved: ["Information", "sap-icon://approvals"],
			published: ["Success", "sap-icon://sys-enter-2"], archived: ["None", "sap-icon://inbox"]
		},
		WIDGET_ICON = {
			input: "text", textarea: "text-align-justified", phone: "phone", email: "email", nid: "card", iban: "credit-card",
			select: "drop-down-list", combo: "search", radio: "circle-task-2", valueHelp: "value-help", multiCombo: "multi-select",
			valueHelpMulti: "value-help", number: "number-sign", step: "number-sign", date: "calendar", "switch": "switch-views",
			checkbox: "checklist-item", table: "table-view", cards: "grid", recordPicker: "customer", upload: "attachment"
		},
		TYPE_ICON = {
			text: "text", longtext: "text-align-justified", phone: "phone", email: "email", nid: "card", iban: "credit-card", ref: "list",
			refMulti: "multi-select", number: "number-sign", date: "calendar", bool: "switch-views", array: "table-view", record: "customer",
			attachment: "attachment"
		},
		ic = function (k) { return "sap-icon://" + k; },
		bare = function (o) { return Object.assign({ renderType: "Bare" }, o || {}); };

	/* Template studio (J6, ADR-0015). The working copy is the template's draft version (or the published version, read-only).
	   Saving, submitting, approving and publishing go to the template registry in the product; here they update the page's
	   model for the session. */
	return BaseController.extend("repoio.proto.controller.TemplateStudio", {
		onInit: function () {
			this._m = new JSONModel({ mode: "design", pLang: "ar", fq: "", can: {}, editable: false, dirty: false });
			this.getView().setModel(this._m, "ts");
			this.router().getRoute("template").attachPatternMatched(this._onMatched, this);
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_onMatched: function (oEvent) {
			var that = this, sId = oEvent.getParameter("arguments").id;
			Promise.all([this.getOwnerComponent().getModel("templates").dataLoaded(), this.data().dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				var t = that._T().templates.filter(function (x) { return x.id === sId; })[0];
				if (!t) { that.router().navTo("templates", {}, true); return; }
				that._load(t);
			});
		},
		_load: function (t) {
			this._t = t;
			var src = t.draft || t, w = {};
			["en", "ar", "descEn", "descAr", "status", "version", "owner", "approver", "updated", "sections", "settings", "domain", "type", "target", "accountType", "origin", "customFields"].forEach(function (k) { w[k] = clone(src[k] === undefined ? t[k] : src[k]); });
			w.customFields = w.customFields || [];
			w.origin = w.origin || "source";
			this._w = w;
			this.S = new Tpl.Studio(this._T(), t.domain);
			this.S.setCustom(w.customFields);
			this._sel = null;
			this._pv = null;
			this._rec = null;
			this._m.setProperty("/mode", "design");
			this._m.setProperty("/pLang", this.lang());
			this._m.setProperty("/fq", "");
			this._m.setProperty("/dirty", !!t.isNew);
			this._m.setProperty("/w", w);
			this._state();
			this._refresh();
		},

		/* ---------- labels and texts ---------- */
		_ar: function () { return this.lang() === "ar"; },
		L: function (path, arrayPath, lang) { return this.S.label(path, lang || this.lang(), arrayPath); },
		_anyLabel: function (p, lang) {
			if (typeof p !== "string") { return p; }
			var d = this.S.def(p);
			if (d) { return this.L(p, null, lang); }
			var k = Object.keys(this.S._defs).filter(function (x) { return x.split("/")[1] === p; })[0];
			if (k) { return this.L(p, k.split("/")[0], lang); }
			var a = this._T().attachKinds.filter(function (x) { return x.key === p; })[0];
			if (a) { return (lang || this.lang()) === "ar" ? a.ar : a.en; }
			if ((this._T().systemNames || {})[p]) { return this._sysName(p); }
			var wf = this._T().workflows.filter(function (x) { return x.id === p; })[0];
			if (wf) { return (lang || this.lang()) === "ar" ? wf.ar : wf.en; }
			return p;
		},
		_msg: function (o, lang) {
			var that = this;
			return this.text(o.key, (o.args || []).map(function (a) { return that._anyLabel(a, lang); }));
		},
		_sysName: function (k) { return (this._T().systemNames || {})[k] || k; },
		_scopeField: function () { return this.S.scopeField(this._w.target); },
		_scopeList: function () { var d = this.S.def(this._scopeField()); return d && d.list; },
		_valText: function (list, code, lang) {
			var v = ((this._T().refLists[list] || {}).values || []).filter(function (x) { return x.code === String(code); })[0];
			return v ? ((lang || this.lang()) === "ar" ? v.ar : v.en) : String(code);
		},
		_condText: function (c) {
			var d = this.S.def(c.field) || {}, that = this, val;
			if (c.op === "filled") { val = ""; } else if (Array.isArray(c.value)) { val = c.value.map(function (x) { return d.list ? that._valText(d.list, x) : x; }).join("، "); }
			else if (d.type === "bool") { val = this.text(c.value === true || c.value === "true" ? "ts.yes" : "ts.no"); }
			else { val = d.list ? this._valText(d.list, c.value) : (c.value || ""); }
			return this.text("ts.cond." + (c.effect || "show"), [this.L(c.field), this.text("ts.op." + c.op), val]).trim();
		},

		/* ---------- state ---------- */
		_state: function () {
			var w = this._w, t = this._t, T = this._T(), me = T.me, s = STATUS[w.status], ar = this._ar(),
				dom = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === t.domain; })[0],
				type = T.types.filter(function (x) { return x.key === t.type; })[0];
			var m = this._m, editable = w.status === "draft";
			m.setProperty("/title", (ar ? w.ar : w.en) || this.text("ts.untitled"));
			m.setProperty("/crumb", t.id);
			m.setProperty("/statusText", this.text("ts.st." + w.status));
			m.setProperty("/statusState", s[0]);
			m.setProperty("/statusIcon", s[1]);
			m.setProperty("/versionText", "v" + w.version);
			m.setProperty("/domainText", this.domainName(dom));
			m.setProperty("/typeText", this.text("ts.type." + t.type));
			m.setProperty("/typeIcon", type.icon);
			m.setProperty("/editable", editable);
			// Target system and account type: set by the author (ADR-0015 §1a)
			m.setProperty("/scoped", this.S.scoped(w));
			m.setProperty("/systems", (this._T().systems[t.domain] || ["c4c", "erp"]).map(function (k) { return { key: k, text: this._sysName(k) }; }, this));
			m.setProperty("/targetText", this._sysName(w.target));
			var own = w.owner === me;
			m.setProperty("/can", {
				approve: w.status === "inReview", approveEnabled: w.status === "inReview" && !own, approveTip: own ? this.text("ts.approveOwn") : "",
				publish: w.status === "approved", newVersion: t.status === "published" && !t.draft, archive: t.status === "published" && !t.draft,
				discard: editable
			});
			var strip = "", type2 = "Information";
			if (w.status === "published") { strip = this.text("ts.strip.published", [w.version]); }
			else if (w.status === "archived") { strip = this.text("ts.strip.archived"); }
			else if (w.status === "inReview") { strip = own ? this.text("ts.strip.reviewOwn") : this.text("ts.strip.review", [this.personLabel(w.owner)]); type2 = "Warning"; }
			else if (w.status === "approved") { strip = this.text("ts.strip.approved", [this.personLabel(w.approver)]); type2 = "Success"; }
			else if (t.draft) { strip = this.text("ts.strip.newVersion", [w.version, t.version]); }
			m.setProperty("/strip", strip);
			m.setProperty("/stripType", type2);
		},
		_changed: function (keepProps) {
			this._m.setProperty("/dirty", true);
			this._refresh(keepProps);
		},
		_refresh: function (keepProps) {
			this._issues = this.S.check(this._w);
			var e = this._issues.filter(function (i) { return i.level === "error"; }).length, wn = this._issues.length - e;
			this._m.setProperty("/checksText", e ? this.text("ts.checks.err", [e, wn]) : wn ? this.text("ts.checks.warn", [wn]) : this.text("ts.checks.ok"));
			this._m.setProperty("/checksIcon", e ? "sap-icon://message-error" : wn ? "sap-icon://message-warning" : "sap-icon://message-success");
			this._m.setProperty("/checksType", e ? "Negative" : wn ? "Critical" : "Success");
			this._m.setProperty("/title", (this._ar() ? this._w.ar : this._w.en) || this.text("ts.untitled"));
			if (this._m.getProperty("/mode") === "design") {
				this._renderPalette();
				this._renderCanvas();
				if (!keepProps) { this._renderProps(); }
			} else {
				this._renderPreview();
			}
		},
		onHeadChange: function () { this._changed(true); },
		/* A different source system: the fields re-list from its tables, a fixed account type no longer applies, and the
		   preview starts again. Fields with no column in the new system are flagged by the checks. */
		onScopeChange: function () {
			var w = this._w;
			w.accountType = "";
			this._state();
			this._pv = null;
			this._rec = null;
			if (this._m.getProperty("/mode") === "preview") { this._resetValues(); }
			this._changed();
		},
		onMode: function () {
			if (this._m.getProperty("/mode") === "preview" && !this._pv) { this._resetValues(); }
			this._refresh();
		},

		/* ---------- fields palette ---------- */
		onFieldSearch: function () { this._renderPalette(); },
		_renderPalette: function () {
			var that = this, box = this.byId("tsPalette"), onForm = this.S.onForm(this._w), q = (this._m.getProperty("/fq") || "").trim().toLowerCase(),
				editable = this._m.getProperty("/editable"), ar = this._ar();
			box.destroyItems();
			// Custom fields of this template first (ADR-0015 §1c), with a button to define one
			box.addItem(new HBox(bare({ alignItems: "Center", items: [
				new Icon({ src: "sap-icon://add-product" }).addStyleClass("repoioTsGroupIcon"),
				new Title({ text: this.text("ts.customFields"), level: "H6" }).addStyleClass("repoioTsGroupT repoioTsGrow"),
				new Button({ icon: "sap-icon://add", text: this.text("ts.cf.new"), type: "Transparent", visible: editable, press: this.onNewCustom.bind(this) })
			] })).addStyleClass("repoioTsGroup"));
			var cfs = (this._w.customFields || []).filter(function (c) { return !q || (c.en + " " + c.ar + " " + c.key).toLowerCase().indexOf(q) >= 0; });
			if (!cfs.length) { box.addItem(new Text({ text: this.text("ts.cf.none") }).addStyleClass("repoioMuted repoioTsHint")); }
			var cl = new List({ showSeparators: "None" }).addStyleClass("repoioTsPal");
			cfs.forEach(function (c) {
				var path = "c:" + c.key, on = !!onForm[path];
				var it = new CustomListItem({ content: [new HBox(bare({ alignItems: "Center", items: [
					new Icon({ src: ic(TYPE_ICON[c.type] || "text") }).addStyleClass("repoioTsPalIcon"),
					new VBox(bare({ items: [
						new Text({ text: ar ? c.ar : c.en }).addStyleClass("repoioTsPalName"),
						new Text({ text: that.text("ts.t." + c.type) + (c.list ? " · " + (ar ? that._T().refLists[c.list].ar : that._T().refLists[c.list].en) : "") + (c.match ? " · " + that.text("ts.cf.inMatch") : "") }).addStyleClass("repoioMuted repoioTsPalType")
					] })).addStyleClass("repoioTsGrow"),
					on ? new Icon({ src: "sap-icon://accept", tooltip: that.text("ts.onForm") }).addStyleClass("repoioTsOnForm")
						: new Button({ icon: "sap-icon://add", type: "Transparent", tooltip: that.text("ts.addField"), enabled: editable, press: that._addField.bind(that, path, null, null) })
				] }))] });
				it.addCustomData(new CustomData({ key: "path", value: path }));
				it.addCustomData(new CustomData({ key: "on", value: on ? "1" : "" }));
				if (on) { it.addStyleClass("repoioTsPalOn"); }
				cl.addItem(it);
			});
			if (editable) { cl.addDragDropConfig(new DragInfo({ sourceAggregation: "items", groupName: "tsField", dragStart: function (e) { if (e.getParameter("target").data("on")) { e.preventDefault(); } } })); }
			if (cfs.length) { box.addItem(cl); }
			// The source system's tables and their columns (mapped to the model), then the request-only fields (ADR-0015 §1b)
			var sys = this._w.target, groups = {}, order = [];
			(this._T().schema[this._t.domain] || []).forEach(function (g) {
				g.fields.forEach(function (f) {
					var loc = that.S.src(f.path, sys);
					if (!loc) { return; }
					var table = loc === "request" ? "request" : f.type === "array" ? loc : loc.split(".").slice(0, -1).join(".");
					if (!groups[table]) { groups[table] = []; order.push(table); }
					groups[table].push({ f: f, col: loc === "request" ? "" : f.type === "array" ? "" : loc.split(".").pop() });
				});
			});
			order.sort(function (x, y) { return (x === "request") - (y === "request"); });
			order.forEach(function (table) {
				var fs = groups[table].filter(function (x) { var f = x.f; return !q || (f.en + " " + f.ar + " " + f.path + " " + x.col + " " + table).toLowerCase().indexOf(q) >= 0; });
				if (!fs.length) { return; }
				box.addItem(new HBox(bare({ alignItems: "Center", items: [
					new Icon({ src: table === "request" ? "sap-icon://request" : "sap-icon://table-view" }).addStyleClass("repoioTsGroupIcon"),
					new Title({ text: table === "request" ? that.text("ts.requestFields") : table, level: "H6", wrapping: true }).addStyleClass("repoioTsGroupT")
				] })).addStyleClass("repoioTsGroup"));
				var list = new List({ showSeparators: "None" }).addStyleClass("repoioTsPal");
				fs.forEach(function (x) {
					var f = x.f, on = !!onForm[f.path], sub = (x.col ? x.col + " · " : "") + that.text("ts.t." + f.type) + (f.list ? " · " + (ar ? that._T().refLists[f.list].ar : that._T().refLists[f.list].en) : "");
					var it = new CustomListItem({
						content: [new HBox(bare({
							alignItems: "Center", items: [
								new Icon({ src: ic(TYPE_ICON[f.type] || "text") }).addStyleClass("repoioTsPalIcon"),
								new VBox(bare({ items: [
									new Text({ text: (ar ? f.ar : f.en) + (f.required ? " *" : "") }).addStyleClass("repoioTsPalName"),
									new Text({ text: sub }).addStyleClass("repoioMuted repoioTsPalType")
								] })).addStyleClass("repoioTsGrow"),
								on ? new Icon({ src: "sap-icon://accept", tooltip: that.text("ts.onForm") }).addStyleClass("repoioTsOnForm")
									: new Button({ icon: "sap-icon://add", type: "Transparent", tooltip: that.text("ts.addField"), enabled: editable, press: that._addField.bind(that, f.path, null, null) })
							]
						}))]
					});
					it.addCustomData(new CustomData({ key: "path", value: f.path }));
					it.addCustomData(new CustomData({ key: "on", value: on ? "1" : "" }));
					if (on) { it.addStyleClass("repoioTsPalOn"); }
					list.addItem(it);
				});
				if (editable) {
					list.addDragDropConfig(new DragInfo({ sourceAggregation: "items", groupName: "tsField", dragStart: function (e) {
						if (e.getParameter("target").data("on")) { e.preventDefault(); }
					} }));
				}
				box.addItem(list);
			});
		},
		/* Add a schema field: to the given section and position, or to the selected section, or to the last one */
		_addField: function (path, si, at) {
			var w = this._w, d = this.S.def(path);
			if (this.S.onForm(w)[path]) { return; }
			if (!w.sections.length) { w.sections.push({ id: "s" + Date.now(), en: "Details", ar: "التفاصيل", fields: [] }); }
			if (si === null || si === undefined) { si = this._sel ? this._sel.si : w.sections.length - 1; }
			var cfg = { path: path };
			if (d.type === "array" && d.minItems) { cfg.minRows = d.minItems; }
			if (d.parent && this.S.onForm(w)[d.parent]) { cfg.cascade = true; }
			var fs = w.sections[si].fields;
			if (at === null || at === undefined) { at = fs.length; }
			fs.splice(at, 0, cfg);
			this._sel = { kind: "field", si: si, fi: at };
			this._changed();
		},

		/* ---------- canvas (design) ---------- */
		_badge: function (text, state, icon) { return new ObjectStatus({ text: text, state: state || "None", icon: icon }).addStyleClass("repoioTsBadge"); },
		_renderCanvas: function () {
			var that = this, box = this.byId("tsCanvas"), w = this._w, editable = this._m.getProperty("/editable"), ar = this._ar();
			box.destroyItems();
			if (!w.sections.length) {
				box.addItem(new MessageStrip({ text: this.text("ts.emptyForm"), type: "Information", showIcon: true }));
			}
			if ((this.S.type[this._t.type] || {}).target) {
				box.addItem(new HBox(bare({ alignItems: "Center", items: [
					new Icon({ src: "sap-icon://customer" }).addStyleClass("repoioTsPalIcon"),
					new Text({ text: this.text("ts.targetFixed") }).addStyleClass("repoioMuted")
				] })).addStyleClass("repoioTsTarget"));
			}
			w.sections.forEach(function (s, si) {
				var selSec = that._sel && that._sel.kind === "section" && that._sel.si === si,
					secIssues = that._issues.filter(function (i) { return i.si === si && i.fi === -1; });
				var head = new Toolbar({
					active: true, style: "Clear", press: that._select.bind(that, { kind: "section", si: si }),
					content: [
						new Icon({ src: "sap-icon://group-2" }).addStyleClass("repoioTsSecIcon"),
						new Title({ text: (ar ? s.ar : s.en) || that.text("ts.untitledSection"), level: "H4" }),
						s.cond ? that._badge(that._condText(s.cond), "Information", "sap-icon://filter") : new Text({ visible: false }),
						secIssues.length ? new Icon({ src: "sap-icon://message-warning", color: "Critical", tooltip: that._msg(secIssues[0]) }) : new Text({ visible: false }),
						new ToolbarSpacer(),
						new Text({ text: that.text("ts.nFields", [s.fields.length]) }).addStyleClass("repoioMuted"),
						new Button({ icon: "sap-icon://navigation-up-arrow", type: "Transparent", tooltip: that.text("ts.moveUp"), visible: editable, enabled: si > 0, press: that._moveSection.bind(that, si, -1) }),
						new Button({ icon: "sap-icon://navigation-down-arrow", type: "Transparent", tooltip: that.text("ts.moveDown"), visible: editable, enabled: si < w.sections.length - 1, press: that._moveSection.bind(that, si, 1) }),
						new Button({ icon: "sap-icon://delete", type: "Transparent", tooltip: that.text("ts.deleteSection"), visible: editable, press: that._deleteSection.bind(that, si) })
					]
				}).addStyleClass("repoioTsSecHead");
				var list = new List({ showSeparators: "Inner", noDataText: that.text("ts.dropHere") }).addStyleClass("repoioTsList");
				list.addCustomData(new CustomData({ key: "si", value: String(si) }));
				s.fields.forEach(function (c, fi) { list.addItem(that._fieldRow(c, si, fi)); });
				if (editable) {
					if (s.fields.length) {
						list.addDragDropConfig(new DragInfo({ sourceAggregation: "items", groupName: "tsField" }));
						list.addDragDropConfig(new DropInfo({ targetAggregation: "items", groupName: "tsField", dropPosition: "Between", drop: that._onDrop.bind(that) }));
					} else {
						list.addDragDropConfig(new DropInfo({ groupName: "tsField", drop: that._onDrop.bind(that) }));
					}
				}
				box.addItem(new VBox(bare({ items: [head, list] })).addStyleClass("repoioTsSec" + (selSec ? " repoioTsSel" : "")));
			});
		},
		_fieldRow: function (c, si, fi) {
			var that = this, d = this.S.def(c.path) || {}, wdg = this.S.widget(c), sel = this._sel && this._sel.kind === "field" && this._sel.si === si && this._sel.fi === fi,
				iss = this._issues.filter(function (i) { return i.si === si && i.fi === fi; }), err = iss.filter(function (i) { return i.level === "error"; }),
				badges = [this._badge(this.text("ts.w." + wdg), "None", ic(WIDGET_ICON[wdg] || "text"))];
			// A dropdown says where its values come from: a reference list (Reference data) or an enum fixed in the model
			if (d.enum) { badges.push(this._badge(this.text("ts.p.enumShort"), "Information", "sap-icon://list")); }
			else if (d.list && this._T().refLists[d.list]) { badges.push(this._badge(this.text("ts.p.refList") + ": " + (this._ar() ? this._T().refLists[d.list].ar : this._T().refLists[d.list].en), "Information", "sap-icon://database")); }
			if (d.required) { badges.push(this._badge(this.text("ts.b.schemaReq"), "Warning")); } else if (c.required) { badges.push(this._badge(this.text("ts.b.req"), "Warning")); }
			if (c.path === this._scopeField() && this.S.scoped(this._w) && this._w.accountType) { badges.push(this._badge(this.text("ts.fixedScope", [this._valText(d.list, this._w.accountType)]), "Success", "sap-icon://locked")); }
			if (!this.S.src(c.path, this._w.target)) { badges.push(this._badge(this.text("ts.b.noColumn", [this._sysName(this._w.target)]), "Error")); }
			if (c.readonly) { badges.push(this._badge(this.text("ts.b.ro"), "None", "sap-icon://locked")); }
			if (c.prefill) { badges.push(this._badge(this.text("ts.b.prefill"), "Information", "sap-icon://download")); }
			if (c.def !== undefined && c.def !== "") { badges.push(this._badge(this.text("ts.b.def"), "None")); }
			if (c.cascade) { badges.push(this._badge(this.text("ts.b.cascade", [this.L(d.parent)]), "Information", "sap-icon://chain-link")); }
			if (c.cond) { badges.push(this._badge(this._condText(c.cond), "Information", "sap-icon://filter")); }
			if (d.type === "array") {
				badges.push(this._badge(c.maxRows ? this.text("ts.b.rows", [c.minRows || 0, c.maxRows]) : this.text("ts.b.rowsMin", [c.minRows || 0]), "None"));
				if (c.unique && c.unique.length) { badges.push(this._badge(this.text("ts.b.unique"), "None", "sap-icon://key")); }
			}
			var content = [
				new Icon({ src: "sap-icon://resize-vertical", visible: this._m.getProperty("/editable"), tooltip: this.text("ts.drag") }).addStyleClass("repoioTsGrip"),
				new VBox(bare({ items: [
					new HBox(bare({ alignItems: "Center", items: [
						new Text({ text: this.L(c.path) + (this.S.isRequired(c, {}) ? " *" : "") }).addStyleClass("repoioTsFieldName"),
						err.length ? new Icon({ src: "sap-icon://error", color: "Negative", tooltip: this._msg(err[0]) }).addStyleClass("repoioTsErrIcon")
							: iss.length ? new Icon({ src: "sap-icon://message-warning", color: "Critical", tooltip: this._msg(iss[0]) }).addStyleClass("repoioTsErrIcon") : new Text({ visible: false })
					] })),
					new FlexBox(bare({ wrap: "Wrap", items: badges })).addStyleClass("repoioTsBadges")
				].concat(d.type === "array" ? [new Text({ text: this.S.columns(c).map(function (col) { return that.L(col.path, c.path); }).join(" · ") }).addStyleClass("repoioMuted repoioTsCols")] : []) })).addStyleClass("repoioTsGrow")
			];
			var it = new CustomListItem({ type: "Active", press: this._select.bind(this, { kind: "field", si: si, fi: fi }), highlight: err.length ? "Error" : iss.length ? "Warning" : "None", content: [new HBox(bare({ alignItems: "Start", items: content }))] });
			it.addCustomData(new CustomData({ key: "si", value: String(si) }));
			it.addCustomData(new CustomData({ key: "fi", value: String(fi) }));
			it.addStyleClass("repoioTsField" + (sel ? " repoioTsSel" : ""));
			return it;
		},
		_select: function (sel) {
			var same = this._sel && sel && this._sel.kind === sel.kind && this._sel.si === sel.si && this._sel.fi === sel.fi;
			this._sel = same ? null : sel;
			this._renderCanvas();
			this._renderProps();
		},
		_onDrop: function (e) {
			var drag = e.getParameter("draggedControl"), drop = e.getParameter("droppedControl"), pos = e.getParameter("dropPosition"), w = this._w;
			var si = Number(drop.data("si")), at = drop.data("fi") !== null && drop.data("fi") !== undefined ? Number(drop.data("fi")) + (pos === "After" ? 1 : 0) : w.sections[si].fields.length;
			if (drag.data("path")) { this._addField(drag.data("path"), si, at); return; }
			var fsi = Number(drag.data("si")), ffi = Number(drag.data("fi")), cfg = w.sections[fsi].fields.splice(ffi, 1)[0];
			if (fsi === si && ffi < at) { at--; }
			w.sections[si].fields.splice(at, 0, cfg);
			this._sel = { kind: "field", si: si, fi: at };
			this._changed();
		},
		onAddSection: function () {
			var w = this._w;
			w.sections.push({ id: "s" + Date.now(), en: "", ar: "", fields: [] });
			this._sel = { kind: "section", si: w.sections.length - 1 };
			this._changed();
		},
		_moveSection: function (si, d) {
			var a = this._w.sections, x = a.splice(si, 1)[0];
			a.splice(si + d, 0, x);
			this._sel = { kind: "section", si: si + d };
			this._changed();
		},
		_deleteSection: function (si) {
			var that = this, s = this._w.sections[si];
			var go = function () { that._w.sections.splice(si, 1); that._sel = null; that._changed(); };
			if (!s.fields.length) { go(); return; }
			MessageBox.confirm(this.text("ts.deleteSectionQ", [s.fields.length]), { onClose: function (a) { if (a === MessageBox.Action.OK) { go(); } } });
		},
		_moveField: function (d) {
			var s = this._sel, fs = this._w.sections[s.si].fields, x = fs.splice(s.fi, 1)[0];
			fs.splice(s.fi + d, 0, x);
			this._sel = { kind: "field", si: s.si, fi: s.fi + d };
			this._changed();
		},
		_removeField: function () {
			var s = this._sel;
			var path = this._w.sections[s.si].fields[s.fi].path;
			if (path === this._scopeField()) { this._w.accountType = ""; }
			if (this.S.isCustom(path)) {
				this._w.customFields = this._w.customFields.filter(function (c) { return "c:" + c.key !== path; });
				this._w.settings.matchFields = (this._w.settings.matchFields || []).filter(function (p) { return p !== path; });
			}
			this._w.sections[s.si].fields.splice(s.fi, 1);
			this._sel = null;
			this._changed();
		},

		/* ---------- custom fields (ADR-0015 §1c) ---------- */
		_keyFrom: function (en) {
			var k = String(en || "").replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).map(function (x, i) { x = x.toLowerCase(); return i ? x.charAt(0).toUpperCase() + x.slice(1) : x; }).join("") || "field";
			var base = k, n = 2, used = (this._w.customFields || []).map(function (c) { return c.key; });
			while (used.indexOf(k) >= 0 || this.S.def(k)) { k = base + n++; }
			return k;
		},
		/* Lists a custom field may bind to: the reference lists with values in the template's source system */
		_bindableLists: function () {
			var T = this._T(), sys = this._w.target, ar = this._ar();
			return Object.keys(T.refLists).filter(function (k) { return k.indexOf("enum:") !== 0 && T.refLists[k].values.some(function (v) { return v.systems.indexOf(sys) >= 0; }); })
				.map(function (k) { return { key: k, text: (ar ? T.refLists[k].ar : T.refLists[k].en) + " (" + k + ")" }; })
				.sort(function (a, b) { return a.text.localeCompare(b.text); });
		},
		_customDefRows: function (path, editable) {
			var that = this, c = (this._w.customFields || []).filter(function (x) { return "c:" + x.key === path; })[0], rows = [];
			if (!c) { return rows; }
			var sync = function (keep) { that.S.setCustom(that._w.customFields); that._changed(keep); };
			rows.push(this._row(this.text("ts.cf.nameAr"), new Input({ value: c.ar, textDirection: "RTL", editable: editable, change: function (e) { c.ar = e.getParameter("value"); sync(true); that._renderCanvas(); that._renderPalette(); } }), "", true));
			rows.push(this._row(this.text("ts.cf.nameEn"), new Input({ value: c.en, textDirection: "LTR", editable: editable, change: function (e) { c.en = e.getParameter("value"); sync(true); that._renderCanvas(); that._renderPalette(); } }), "", true));
			if ((c.type === "ref" || c.type === "refMulti") && c.enum) {
				rows.push(this._row(this.text("ts.cf.enumValues"), new TextArea({ width: "100%", rows: 5, editable: editable, value: this._enumText(c.enum),
					change: function (e) { var v = that._parseEnum(e.getParameter("value")); if (v.length >= 2) { c.enum = v; that._pv = null; sync(); that._renderCanvas(); } } }), this.text("ts.cf.enumHint"), true));
			} else if (c.type === "ref" || c.type === "refMulti") {
				rows.push(this._row(this.text("ts.cf.list"), new Select({ width: "100%", forceSelection: false, enabled: editable, selectedKey: c.list || "",
					items: [new Item({ key: "", text: "" })].concat(this._bindableLists().map(function (l) { return new Item({ key: l.key, text: l.text }); })),
					change: function (e) { c.list = e.getSource().getSelectedKey(); that._pv = null; sync(); } }), this.text("ts.cf.listHint"), true));
			}
			rows.push(this._row(this.text("ts.cf.match"), new CheckBox({ text: this.text("ts.cf.matchText"), selected: !!c.match, enabled: editable, select: function (e) {
				c.match = e.getParameter("selected");
				var mf = that._w.settings.matchFields || [];
				that._w.settings.matchFields = c.match ? (mf.indexOf(path) < 0 ? mf.concat([path]) : mf) : mf.filter(function (p) { return p !== path; });
				sync();
			} }), this.text("ts.cf.matchHint")));
			rows.push(new Button({ text: this.text("ts.cf.promote"), icon: "sap-icon://upload-to-cloud", type: "Transparent", press: function () {
				MessageBox.information(that.text("ts.cf.promoteMsg", [that._ar() ? c.ar : c.en, that._domainLabel()]));
			} }).addStyleClass("repoioTsPromote"));
			return rows;
		},
		_domainLabel: function () { return this._m.getProperty("/domainText"); },
		/* Enum values typed by the author, one per line: "Arabic | English" */
		_parseEnum: function (t) {
			var seen = {};
			return String(t || "").split(/\n/).map(function (l) { return l.split("|").map(function (x) { return x.trim(); }); })
				.filter(function (p) { return p[0] && p[1]; })
				.map(function (p, i) { var code = p[1].toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20) || "V" + (i + 1);
					while (seen[code]) { code += "_"; } seen[code] = 1; return { code: code, ar: p[0], en: p[1] }; });
		},
		_enumText: function (e) { return (e || []).map(function (v) { return v.ar + " | " + v.en; }).join("\n"); },
		onNewCustom: function () {
			var that = this, T = this._T(), m = new JSONModel({ en: "", ar: "", type: "text", list: "", match: false, helpEn: "", helpAr: "", vsrc: "", enumText: "", ok: false,
				types: (T.customTypes || []).map(function (k) { return { key: k, text: that.text("ts.t." + k) }; }), lists: this._bindableLists() });
			var dlg = new Dialog({ title: this.text("ts.cf.title"), contentWidth: "30rem", draggable: true, content: [new VBox(bare({ items: [
				new Text({ text: this.text("ts.cf.intro") }).addStyleClass("repoioMuted"),
				this._row(this.text("ts.cf.nameAr"), new Input({ value: "{cf>/ar}", textDirection: "RTL", valueLiveUpdate: true }), "", true),
				this._row(this.text("ts.cf.nameEn"), new Input({ value: "{cf>/en}", textDirection: "LTR", valueLiveUpdate: true }), "", true),
				this._row(this.text("ts.cf.type"), new Select({ width: "100%", selectedKey: "{cf>/type}", items: { path: "cf>/types", template: new Item({ key: "{cf>key}", text: "{cf>text}" }) } }), "", true),
				// A dropdown's values: a reference list from Reference data, or an enum the author types here (no default)
				new VBox(bare({ visible: "{= ${cf>/type} === 'ref' || ${cf>/type} === 'refMulti' }", items: [
					this._row(this.text("ts.cf.vsrc"), new RadioButtonGroup({ selectedIndex: "{= ${cf>/vsrc} === 'ref' ? 0 : ${cf>/vsrc} === 'enum' ? 1 : -1 }", columns: 2,
						select: function (e) { m.setProperty("/vsrc", e.getParameter("selectedIndex") === 0 ? "ref" : "enum"); check(); },
						buttons: [new RadioButton({ text: this.text("ts.p.refList") }), new RadioButton({ text: this.text("ts.cf.enumOpt") })] }), "", true),
					new VBox(bare({ visible: "{= ${cf>/vsrc} === 'ref' }", items: [
						this._row(this.text("ts.cf.list"), new Select({ width: "100%", forceSelection: false, selectedKey: "{cf>/list}", items: { path: "cf>/lists", template: new Item({ key: "{cf>key}", text: "{cf>text}" }) } }), this.text("ts.cf.listHint"), true)] })),
					new VBox(bare({ visible: "{= ${cf>/vsrc} === 'enum' }", items: [
						this._row(this.text("ts.cf.enumValues"), new TextArea({ width: "100%", rows: 5, value: "{cf>/enumText}", valueLiveUpdate: true, placeholder: "نعم | Yes\nلا | No" }), this.text("ts.cf.enumHint"), true)] }))
				] })),
				this._row(this.text("ts.cf.helpAr"), new Input({ value: "{cf>/helpAr}", textDirection: "RTL" })),
				this._row(this.text("ts.cf.helpEn"), new Input({ value: "{cf>/helpEn}", textDirection: "LTR" })),
				new CheckBox({ text: this.text("ts.cf.matchText"), selected: "{cf>/match}" }),
				new MessageStrip({ text: this.text("ts.cf.note"), type: "Information", showIcon: true })
			] })).addStyleClass("sapUiSmallMargin repoioTsCfForm")],
			beginButton: new Button({ text: this.text("ts.cf.add"), type: "Emphasized", enabled: "{cf>/ok}", press: function () {
				var d = m.getData(), key = that._keyFrom(d.en), def = { key: key, en: d.en, ar: d.ar, type: d.type, match: !!d.match };
				if (d.type === "ref" || d.type === "refMulti") { if (d.vsrc === "enum") { def.enum = that._parseEnum(d.enumText); } else { def.list = d.list; } }
				if (d.helpEn || d.helpAr) { def.help = { en: d.helpEn, ar: d.helpAr }; }
				that._w.customFields.push(def);
				if (def.match) { that._w.settings.matchFields = (that._w.settings.matchFields || []).concat(["c:" + key]); }
				that.S.setCustom(that._w.customFields);
				dlg.close();
				that._addField("c:" + key, null, null);
			} }),
			endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }),
			afterClose: function () { dlg.destroy(); } });
			var check = function () {
				var d = m.getData(), lst = d.type === "ref" || d.type === "refMulti";
				m.setProperty("/ok", !!d.en && !!d.ar && (!lst || (d.vsrc === "ref" && !!d.list) || (d.vsrc === "enum" && that._parseEnum(d.enumText).length >= 2)));
			};
			m.attachPropertyChange(check);
			dlg.setModel(m, "cf");
			this.getView().addDependent(dlg);
			dlg.open();
		},

		/* ---------- properties ---------- */
		_row: function (label, ctl, hint, req) {
			var items = [new Label({ text: label, labelFor: ctl.getId(), required: !!req, wrapping: true }), ctl];
			if (hint) { items.push(new Text({ text: hint }).addStyleClass("repoioMuted repoioTsPropHint")); }
			return new VBox(bare({ items: items })).addStyleClass("repoioTsProp");
		},
		_head: function (title, sub) {
			return new VBox(bare({ items: [new Title({ text: title, level: "H3", wrapping: true }), sub ? new Text({ text: sub }).addStyleClass("repoioMuted") : new Text({ visible: false })] })).addStyleClass("repoioTsPropHead");
		},
		_renderProps: function () {
			var box = this.byId("tsProps");
			box.destroyItems();
			if (this._sel && this._sel.kind === "field" && this._w.sections[this._sel.si] && this._w.sections[this._sel.si].fields[this._sel.fi]) { this._propsField(box); }
			else if (this._sel && this._sel.kind === "section" && this._w.sections[this._sel.si]) { this._propsSection(box); }
			else { this._sel = null; this._propsTemplate(box); }
		},
		_valueControl: function (d, value, onChange, multi, editable) {
			var that = this, items;
			if (d.list) {
				items = this.S.values(d.list, this._w.target).map(function (v) { return new Item({ key: v.code, text: that._valText(d.list, v.code) + " (" + v.code + ")" }); });
				if (multi) { return new MultiComboBox({ width: "100%", items: items, selectedKeys: value || [], editable: editable, selectionFinish: function (e) { onChange(e.getSource().getSelectedKeys()); } }); }
				return new Select({ width: "100%", forceSelection: false, items: [new Item({ key: "", text: "" })].concat(items), selectedKey: value || "", enabled: editable, change: function (e) { onChange(e.getSource().getSelectedKey()); } });
			}
			if (d.type === "bool") {
				return new Select({ width: "100%", items: [new Item({ key: "", text: "" }), new Item({ key: "true", text: this.text("ts.yes") }), new Item({ key: "false", text: this.text("ts.no") })],
					selectedKey: value === undefined ? "" : String(value), enabled: editable, change: function (e) { var k = e.getSource().getSelectedKey(); onChange(k === "" ? undefined : k === "true"); } });
			}
			return new Input({ width: "100%", value: value === undefined ? "" : String(Array.isArray(value) ? value.join(",") : value), editable: editable,
				change: function (e) { var v = e.getParameter("value"); onChange(multi ? v.split(",").map(function (x) { return x.trim(); }).filter(Boolean) : v); } });
		},
		/* The condition editor: show or require this field / section when another field on the form equals, does not equal,
		   is one of, or is filled. Nothing more (ADR-0015 §3). */
		_condEditor: function (obj, selfPath, editable) {
			var that = this, c = obj.cond, items = [];
			var sw = new Switch({ customTextOn: " ", customTextOff: " ", state: !!c, enabled: editable, change: function (e) {
				if (e.getParameter("state")) { obj.cond = { field: "", op: "eq", value: "", effect: "show" }; } else { delete obj.cond; }
				that._changed();
			} });
			items.push(this._row(this.text("ts.p.cond"), sw, this.text("ts.p.condHint")));
			if (c) {
				var fields = this.S.fields(this._w).filter(function (x) { var d = that.S.def(x.cfg.path) || {}; return x.cfg.path !== selfPath && ["array", "attachment"].indexOf(d.type) < 0; });
				items.push(this._row(this.text("ts.p.effect"), new SegmentedButton({ selectedKey: c.effect || "show", enabled: editable, width: "100%",
					items: [new SegmentedButtonItem({ key: "show", text: this.text("ts.eff.show") }), new SegmentedButtonItem({ key: "require", text: this.text("ts.eff.require") })],
					selectionChange: function (e) { c.effect = e.getParameter("item").getKey(); that._changed(); } })));
				items.push(this._row(this.text("ts.p.when"), new Select({ width: "100%", forceSelection: false, enabled: editable, selectedKey: c.field,
					items: [new Item({ key: "", text: "" })].concat(fields.map(function (x) { return new Item({ key: x.cfg.path, text: that.L(x.cfg.path) }); })),
					change: function (e) { c.field = e.getSource().getSelectedKey(); c.value = c.op === "in" ? [] : ""; that._changed(); } })));
				items.push(this._row(this.text("ts.p.op"), new Select({ width: "100%", enabled: editable, selectedKey: c.op,
					items: ["eq", "ne", "in", "filled"].map(function (o) { return new Item({ key: o, text: that.text("ts.op." + o) }); }),
					change: function (e) { c.op = e.getSource().getSelectedKey(); c.value = c.op === "in" ? [] : c.op === "filled" ? undefined : ""; that._changed(); } })));
				if (c.field && c.op !== "filled") {
					items.push(this._row(this.text("ts.p.value"), this._valueControl(this.S.def(c.field) || {}, c.value, function (v) { c.value = v; that._changed(true); that._renderCanvas(); }, c.op === "in", editable)));
				}
			}
			return new VBox(bare({ items: items })).addStyleClass("repoioTsPropGroup");
		},
		_propsField: function (box) {
			var that = this, s = this._sel, c = this._w.sections[s.si].fields[s.fi], d = this.S.def(c.path) || {}, editable = this._m.getProperty("/editable"),
				type = this.S.type[this._t.type] || {}, ws = this.S.widgets(c.path), ar = this._ar(),
				set = function (k, v, keep) { if (v === undefined || v === false || v === "" || (Array.isArray(v) && !v.length)) { delete c[k]; } else { c[k] = v; } that._changed(keep); };
			box.addItem(this._head(this.L(c.path), this.text("ts.t." + d.type) + (d.list ? " · " + (ar ? this._T().refLists[d.list].ar : this._T().refLists[d.list].en) : "") + " · " + c.path));
			if (d.help) { box.addItem(new MessageStrip({ text: ar ? d.help.ar : d.help.en, type: "Information", showIcon: true }).addStyleClass("repoioTsPropStrip")); }
			// Where it comes from: the source column, and for a coded column the reference list seeded from it (ADR-0015 §1b)
			var sys = this._w.target, loc = this.S.src(c.path, sys), seed = d.list && (this._T().refLists[d.list].seed || {})[sys], origin = [];
			origin.push(this._row(this.text("ts.p.source"), new Text({ text: !loc ? this.text("ts.p.noColumn", [this._sysName(sys)]) : loc === "request" ? this.text("ts.p.requestField") : loc === "custom" ? this.text("ts.p.customField") : this._sysName(sys) + " · " + loc }).addStyleClass(loc && loc !== "request" && loc !== "custom" ? "repoioMono" : "")));
			if (d.custom) { origin = origin.concat(this._customDefRows(c.path, editable)); }
			if (d.list || d.enum) { origin.push(this._row(this.text("ts.p.listFrom"), this._listSource(d))); }
			if (d.list) {
				origin.push(this._row(this.text("ts.p.values"), new Text({ text: seed ? this.text("ts.p.seeded", [seed.approved, seed.distinct, seed.column]) : this.text("ts.p.refOnly", [this._sysName(sys)]) }),
					seed && seed.distinct > seed.approved ? this.text("ts.p.unapproved", [seed.distinct - seed.approved]) : ""));
			}
			// C4C validates by account type: on its field, the author says which type the template is for (ADR-0015 §1a)
			if (c.path === this._scopeField() && this.S.scoped(this._w)) {
				var isCreate = this._t.type === "create", w = this._w;
				origin.push(this._row(this.text("ts.p.forType"), new Select({ width: "100%", forceSelection: false, enabled: editable, selectedKey: w.accountType || "",
					items: (isCreate ? [new Item({ key: "", text: "" })] : [new Item({ key: "", text: this.text("ts.scopeAll") })]).concat(this.S.values(d.list, sys).map(function (v) { return new Item({ key: v.code, text: that._valText(d.list, v.code) }); })),
					change: function (e) { w.accountType = e.getSource().getSelectedKey(); that._pv = null; that._rec = null; that._changed(); } }), this.text("ts.p.forTypeHint"), isCreate));
			}
			box.addItem(new VBox(bare({ items: origin })).addStyleClass("repoioTsPropGroup"));
			var g1 = [];
			g1.push(this._row(this.text("ts.p.widget"), new Select({ width: "100%", enabled: editable && ws.length > 1, selectedKey: this.S.widget(c),
				items: ws.map(function (x) { return new ListItem({ key: x, text: that.text("ts.w." + x), icon: ic(WIDGET_ICON[x] || "text") }); }),
				change: function (e) { var k = e.getSource().getSelectedKey(); set("widget", k === ws[0] ? undefined : k); } }), ws.length > 1 ? this.text("ts.p.widgetHint") : this.text("ts.p.widgetOne")));
			g1.push(this._row(this.text("ts.p.required"), new Switch({ customTextOn: " ", customTextOff: " ", state: !!(d.required || c.required), enabled: editable && !d.required, change: function (e) { set("required", e.getParameter("state")); } }),
				d.required ? this.text("ts.p.schemaReq") : this.text("ts.p.reqHint")));
			g1.push(this._row(this.text("ts.p.readonly"), new Switch({ customTextOn: " ", customTextOff: " ", state: !!c.readonly, enabled: editable, change: function (e) { set("readonly", e.getParameter("state")); } })));
			if (type.target) {
				g1.push(this._row(this.text("ts.p.prefill"), new Switch({ customTextOn: " ", customTextOff: " ", state: !!c.prefill, enabled: editable, change: function (e) { set("prefill", e.getParameter("state")); } }), this.text("ts.p.prefillHint")));
			}
			if (["array", "attachment", "record"].indexOf(d.type) < 0) {
				g1.push(this._row(this.text("ts.p.default"), this._valueControl(d, c.def, function (v) { set("def", v, true); that._renderCanvas(); }, d.type === "refMulti", editable)));
			}
			if (d.parent) {
				g1.push(this._row(this.text("ts.p.cascade"), new Switch({ customTextOn: " ", customTextOff: " ", state: !!c.cascade, enabled: editable, change: function (e) { set("cascade", e.getParameter("state")); } }),
					this.text("ts.p.cascadeHint", [this.L(d.parent)])));
			}
			box.addItem(new VBox(bare({ items: g1 })).addStyleClass("repoioTsPropGroup"));
			if (d.type === "array") { box.addItem(this._propsTable(c, d, editable)); }
			// Help text in both languages
			c.help = c.help || {};
			var hAr = new TextArea({ width: "100%", rows: 2, value: c.help.ar || "", textDirection: "RTL", editable: editable, change: function (e) { c.help.ar = e.getParameter("value"); that._changed(true); that._renderCanvas(); } }),
				hEn = new TextArea({ width: "100%", rows: 2, value: c.help.en || "", textDirection: "LTR", editable: editable, change: function (e) { c.help.en = e.getParameter("value"); that._changed(true); that._renderCanvas(); } });
			box.addItem(new VBox(bare({ items: [this._row(this.text("ts.p.helpAr"), hAr), this._row(this.text("ts.p.helpEn"), hEn)] })).addStyleClass("repoioTsPropGroup"));
			box.addItem(this._condEditor(c, c.path, editable));
			if (editable) {
				var fs = this._w.sections[s.si].fields;
				box.addItem(new HBox(bare({ wrap: "Wrap", items: [
					new Button({ icon: "sap-icon://navigation-up-arrow", text: this.text("ts.moveUp"), enabled: s.fi > 0, press: this._moveField.bind(this, -1) }),
					new Button({ icon: "sap-icon://navigation-down-arrow", text: this.text("ts.moveDown"), enabled: s.fi < fs.length - 1, press: this._moveField.bind(this, 1) }),
					new Button({ icon: "sap-icon://delete", text: this.text("ts.remove"), type: "Reject", press: this._removeField.bind(this) })
				] })).addStyleClass("repoioTsPropActions"));
			}
		},
		/* Table options: rows, unique rows, and per column: shown, widget, required, cascade */
		/* Where a dropdown's values come from: an enum fixed in the model, or a reference list from Reference data (ADR-0017) */
		_listSource: function (d) {
			var that = this, ar = this._ar();
			if (d.enum) {
				return new HBox(bare({ alignItems: "Center", wrap: "Wrap", items: [new Icon({ src: "sap-icon://list", decorative: true }).addStyleClass("repoioRlIcon"),
					new Text({ text: this.text("ts.p.enum", [d.enum.map(function (e) { return ar ? e.ar : e.en; }).join("، ")]) })] })).addStyleClass("repoioTsListSrc");
			}
			var L = this._T().refLists[d.list] || {};
			return new HBox(bare({ alignItems: "Center", wrap: "Wrap", items: [new Icon({ src: "sap-icon://database", decorative: true }).addStyleClass("repoioRlIcon"),
				new Text({ text: this.text("ts.p.refList") + ": " }).addStyleClass("sapUiTinyMarginEnd"),
				new Link({ text: (ar ? L.ar : L.en) || d.list, press: function () { that.router().navTo("refList", { id: d.list }); } }),
				new Text({ text: d.list, textDirection: "LTR" }).addStyleClass("repoioUmMuted repoioMono sapUiTinyMarginBegin")] })).addStyleClass("repoioTsListSrc");
		},
		_propsTable: function (c, d, editable) {
			var that = this, items = [new Title({ text: this.text("ts.p.table"), level: "H5" })];
			items.push(new HBox(bare({ items: [
				this._row(this.text("ts.p.minRows"), new StepInput({ min: d.minItems || 0, max: 20, value: c.minRows || 0, enabled: editable, width: "100%", change: function (e) { c.minRows = e.getParameter("value"); that._changed(true); that._renderCanvas(); } }),
					d.minItems ? this.text("ts.p.minSchema", [d.minItems]) : ""),
				this._row(this.text("ts.p.maxRows"), new StepInput({ min: 0, max: 50, value: c.maxRows || 0, enabled: editable, width: "100%", change: function (e) { var v = e.getParameter("value"); if (v) { c.maxRows = v; } else { delete c.maxRows; } that._changed(true); that._renderCanvas(); } }),
					this.text("ts.p.maxHint"))
			] })).addStyleClass("repoioTsTwo"));
			items.push(this._row(this.text("ts.p.unique"), new MultiComboBox({ width: "100%", editable: editable, selectedKeys: c.unique || [],
				items: (d.columns || []).map(function (col) { return new Item({ key: col.path, text: that.L(col.path, c.path) }); }),
				selectionFinish: function (e) { var k = e.getSource().getSelectedKeys(); if (k.length) { c.unique = k; } else { delete c.unique; } that._changed(true); that._renderCanvas(); } }), this.text("ts.p.uniqueHint")));
			// Columns: start from the schema's columns; the template may hide optional ones and tighten the rest
			var cols = this.S.columns(c), colBox = new VBox(bare()).addStyleClass("repoioTsCols2");
			var sync = function () { c.columns = cols.filter(function (x) { return x._on !== false; }).map(function (x) { var o = clone(x); delete o._on; return o; }); that._changed(true); that._renderCanvas(); };
			(d.columns || []).forEach(function (sc) {
				var col = cols.filter(function (x) { return x.path === sc.path; })[0];
				if (!col) { col = { path: sc.path, _on: false }; cols.push(col); }
				var ws = that.S.widgets(sc.path, c.path);
				colBox.addItem(new VBox(bare({ items: [
					new CheckBox({ text: that.L(sc.path, c.path) + (sc.required ? " *" : ""), selected: col._on !== false, enabled: editable && !sc.required, tooltip: sc.required ? that.text("ts.p.colSchemaReq") : "",
						select: function (e) { col._on = e.getParameter("selected"); sync(); } }).addStyleClass("repoioTsColName"),
					new FlexBox(bare({ wrap: "Wrap", alignItems: "Center", items: [
						new Select({ width: "11rem", enabled: editable && ws.length > 1, selectedKey: col.widget || ws[0], items: ws.map(function (x) { return new Item({ key: x, text: that.text("ts.w." + x) }); }),
							change: function (e) { var k = e.getSource().getSelectedKey(); if (k === ws[0]) { delete col.widget; } else { col.widget = k; } sync(); } }),
						new CheckBox({ text: that.text("ts.p.colReq"), selected: !!(sc.required || col.required), enabled: editable && !sc.required, select: function (e) { if (e.getParameter("selected")) { col.required = true; } else { delete col.required; } sync(); } }),
						sc.parent ? new CheckBox({ text: that.text("ts.p.colCascade", [that.L(sc.parent, c.path)]), selected: !!col.cascade, enabled: editable, select: function (e) { if (e.getParameter("selected")) { col.cascade = true; } else { delete col.cascade; } sync(); } }) : new Text({ visible: false })
					] })).addStyleClass("repoioTsColOpts")
				].concat(sc.list || sc.enum ? [that._listSource(sc)] : []) })).addStyleClass("repoioTsColRow" + (col._on === false ? " repoioTsColOff" : "")));
			});
			items.push(new Label({ text: this.text("ts.p.columns") }));
			items.push(colBox);
			items.push(new Text({ text: this.text("ts.p.tableRule") }).addStyleClass("repoioMuted repoioTsPropHint"));
			return new VBox(bare({ items: items })).addStyleClass("repoioTsPropGroup");
		},
		_propsSection: function (box) {
			var that = this, s = this._w.sections[this._sel.si], editable = this._m.getProperty("/editable");
			box.addItem(this._head(this.text("ts.section"), this.text("ts.nFields", [s.fields.length])));
			box.addItem(new VBox(bare({ items: [
				this._row(this.text("ts.p.secAr"), new Input({ value: s.ar, textDirection: "RTL", editable: editable, change: function (e) { s.ar = e.getParameter("value"); that._changed(true); that._renderCanvas(); } }), "", true),
				this._row(this.text("ts.p.secEn"), new Input({ value: s.en, textDirection: "LTR", editable: editable, change: function (e) { s.en = e.getParameter("value"); that._changed(true); that._renderCanvas(); } }), "", true)
			] })).addStyleClass("repoioTsPropGroup"));
			box.addItem(this._condEditor(s, null, editable));
		},
		_propsTemplate: function (box) {
			var that = this, T = this._T(), w = this._w, st = w.settings, editable = this._m.getProperty("/editable"), ar = this._ar(), dom = this._t.domain;
			box.addItem(this._head(this.text("ts.settings"), this.text("ts.settingsHint")));
			var g = [];
			g.push(this._row(this.text("ts.p.descAr"), new TextArea({ width: "100%", rows: 2, value: w.descAr || "", textDirection: "RTL", editable: editable, change: function (e) { w.descAr = e.getParameter("value"); that._changed(true); } })));
			g.push(this._row(this.text("ts.p.descEn"), new TextArea({ width: "100%", rows: 2, value: w.descEn || "", textDirection: "LTR", editable: editable, change: function (e) { w.descEn = e.getParameter("value"); that._changed(true); } })));
			box.addItem(new VBox(bare({ items: g })).addStyleClass("repoioTsPropGroup"));
			// Duplicate check
			var onF = this.S.onForm(w), mustMatch = this._t.type === "create" || w.origin === "custom";
			var matchable = ["name"].concat(T.identifiers || []).filter(function (p) { return that.S.def(p) && that.S.available(p, w.target); })
				.concat((w.customFields || []).filter(function (c) { return onF["c:" + c.key]; }).map(function (c) { return "c:" + c.key; }));
			box.addItem(new VBox(bare({ items: [
				this._row(this.text("ts.p.match"), new Switch({ customTextOn: " ", customTextOff: " ", state: !!st.matchCheck, enabled: editable && !(mustMatch && st.matchCheck), change: function (e) { st.matchCheck = e.getParameter("state"); if (st.matchCheck && !st.matchFields.length) { st.matchFields = matchable.slice(0, 2); } that._changed(); } }),
					mustMatch ? this.text("ts.p.matchRequired") : this.text("ts.p.matchHint")),
				this._row(this.text("ts.p.matchFields"), new MultiComboBox({ width: "100%", editable: editable && st.matchCheck, selectedKeys: st.matchFields || [],
					items: matchable.map(function (p) { return new Item({ key: p, text: that.L(p) + (that.S.isCustom(p) ? " · " + that.text("ts.cf.tag") : "") }); }), selectionFinish: function (e) { st.matchFields = e.getSource().getSelectedKeys(); that._changed(); } }),
					this.text("ts.p.matchScope", [this.S.scoped(w) && w.accountType ? this._valText(this._scopeList(), w.accountType) : this.text("ts.scopeRequest", [this.L(this._scopeField() || "name")])]))
			] })).addStyleClass("repoioTsPropGroup"));
			// Attachments and write-back. No workflow choice: workflows pick the template in their Template step.
			box.addItem(new VBox(bare({ items: [
				this._row(this.text("ts.p.attach"), new MultiComboBox({ width: "100%", editable: editable, selectedKeys: st.attachments || [],
					items: (T.refLists[T.attachList] || { values: [] }).values.map(function (a) { return new Item({ key: a.code, text: ar ? a.ar : a.en }); }), selectionFinish: function (e) { st.attachments = e.getSource().getSelectedKeys(); that._changed(); } }), this.text("ts.p.attachHint") + " " + this.text("ts.p.attachRef")),
				this._row(this.text("ts.p.writeback"), new Text({ text: this.text("ts.p.writebackFixed", [this._sysName(w.target)]) }), this.text("ts.p.writebackHint"))
			] })).addStyleClass("repoioTsPropGroup"));
			// Visibility (read-only: role→domain grants decide it on the server)
			var vis = new List({ showSeparators: "None" }).addStyleClass("repoioTsVis");
			(T.visibility[dom] || []).forEach(function (r) { vis.addItem(new StandardListItem({ title: ar ? r.ar : r.en, info: that.text("ts.users", [r.users]), icon: "sap-icon://group" })); });
			box.addItem(new VBox(bare({ items: [new Title({ text: this.text("ts.p.visibility"), level: "H5" }), new Text({ text: this.text("ts.p.visibilityHint") }).addStyleClass("repoioMuted repoioTsPropHint"), vis] })).addStyleClass("repoioTsPropGroup"));
			// Usage and history of the published versions
			var u = this._t.usage;
			if (u.requests) {
				var rate = (u.rejected / u.requests * 100).toLocaleString(ar ? "ar-EG" : "en-US", { maximumFractionDigits: 1 }) + "%";
				var ui = [new Title({ text: this.text("ts.p.usage"), level: "H5" }),
					new Text({ text: this.text("ts.p.usageLine", [u.requests.toLocaleString(ar ? "ar-EG" : "en-US"), rate]) })];
				if (u.corrected.length) {
					ui.push(new Text({ text: this.text("ts.p.corrected", [u.corrected.map(function (x) { return that.L(x.path) + " (" + x.n.toLocaleString(ar ? "ar-EG" : "en-US") + ")"; }).join("، ")]) }).addStyleClass("repoioTsPropHint"));
				}
				box.addItem(new VBox(bare({ items: ui })).addStyleClass("repoioTsPropGroup"));
			}
			if ((this._t.history || []).length) {
				var hl = new List({ showSeparators: "Inner" }).addStyleClass("repoioTsVis");
				this._t.history.forEach(function (h) { hl.addItem(new StandardListItem({ title: "v" + h.v + " · " + (ar ? h.ar : h.en), description: h.date + " · " + that.personLabel(h.by) })); });
				box.addItem(new VBox(bare({ items: [new Title({ text: this.text("ts.p.history"), level: "H5" }), hl] })).addStyleClass("repoioTsPropGroup"));
			}
		},

		/* ---------- preview ---------- */
		/* The preview shows the form in the chosen language, whatever the console's language: texts come from that
		   language's resource bundle. */
		_pt: function (key, args) {
			var lang = this._m.getProperty("/pLang");
			this._bundles = this._bundles || {};
			if (!this._bundles[lang]) { this._bundles[lang] = ResourceBundle.create({ bundleName: "repoio.proto.i18n.i18n", locale: lang, supportedLocales: ["en", "ar"], fallbackLocale: "en" }); }
			return this._bundles[lang].getText(key, args);
		},
		onPreviewOpt: function () { this._renderPreview(); },
		onPreviewReset: function () { this._resetValues(); this._renderPreview(); },
		_resetValues: function () {
			var that = this;
			this._pv = {};
			this._rec = null;
			this.S.fields(this._w).forEach(function (x) {
				var d = that.S.def(x.cfg.path) || {};
				if (x.cfg.def !== undefined) { that._pv[x.cfg.path] = clone(x.cfg.def); }
				if (d.type === "array") { that._pv[x.cfg.path] = []; }
			});
		},
		_drivers: function () {
			var m = {}, that = this;
			this.S.fields(this._w).forEach(function (x) {
				if (x.cfg.cond) { m[x.cfg.cond.field] = true; }
				if (x.sec.cond) { m[x.sec.cond.field] = true; }
				var d = that.S.def(x.cfg.path) || {};
				if (x.cfg.cascade && d.parent) { m[d.parent] = true; }
			});
			return m;
		},
		_set: function (path, v) {
			if (v === undefined || v === null || v === "") { delete this._pv[path]; } else { this._pv[path] = v; }
			if (this._drivers()[path]) {
				// Children of a cascade that no longer fit the new parent value are cleared
				var that = this, sys = this._w.target;
				this.S.fields(this._w).forEach(function (x) {
					var d = that.S.def(x.cfg.path) || {};
					if (x.cfg.cascade && d.parent === path && that._pv[x.cfg.path] && !that.S.values(d.list, sys, that._pv[path]).some(function (o) { return o.code === that._pv[x.cfg.path]; })) { delete that._pv[x.cfg.path]; }
				});
				setTimeout(this._renderPreview.bind(this), 0);
			}
		},
		_pickRecord: function () {
			var that = this, lang = this._m.getProperty("/pLang"), scope = this._scopeField(), kind = this.S.scoped(this._w) && this._w.accountType,
				recs = (this._T().records[this._t.domain] || []).filter(function (r) { return !kind || r[scope] === kind; });
			var dlg = new SelectDialog({
				title: this.text("ts.pv.pick"), noDataText: this.text("ts.pv.noRecords"),
				items: recs.map(function (r) { return new StandardListItem({ title: lang === "ar" ? r.name : (r.nameEn || r.name), description: r.id, info: r.mobile }); }),
				search: function (e) {
					var q = (e.getParameter("value") || "").toLowerCase();
					e.getSource().getItems().forEach(function (it) { it.setVisible(!q || (it.getTitle() + " " + it.getDescription() + " " + it.getInfo()).toLowerCase().indexOf(q) >= 0); });
				},
				confirm: function (e) {
					var it = e.getParameter("selectedItem");
					if (it) { that._applyRecord(recs.filter(function (r) { return r.id === it.getDescription(); })[0]); }
				},
				afterClose: function () { dlg.destroy(); }
			});
			this.getView().addDependent(dlg);
			dlg.open();
		},
		/* Pre-fill from the chosen record; existing table rows are marked so that removing one becomes a block line */
		_applyRecord: function (r) {
			var that = this;
			this._resetValues();
			this._rec = r;
			this.S.fields(this._w).forEach(function (x) {
				var d = that.S.def(x.cfg.path) || {};
				if (!x.cfg.prefill || r[x.cfg.path] === undefined) { return; }
				that._pv[x.cfg.path] = d.type === "array" ? r[x.cfg.path].map(function (row) { return Object.assign({ _existing: true }, row); }) : clone(r[x.cfg.path]);
			});
			this._renderPreview();
		},
		_renderPreview: function () {
			var that = this, box = this.byId("tsCanvas"), w = this._w, lang = this._m.getProperty("/pLang"), type = this.S.type[this._t.type] || {};
			box.destroyItems();
			var form = new VBox(bare()).addStyleClass("repoioTsForm");
			form.addItem(new VBox(bare({ items: [
				new Title({ text: lang === "ar" ? w.ar : w.en, level: "H2", wrapping: true }),
				new Text({ text: lang === "ar" ? w.descAr : w.descEn, visible: !!(lang === "ar" ? w.descAr : w.descEn) }).addStyleClass("repoioMuted")
			] })).addStyleClass("repoioTsFormHead"));
			var sl = this._scopeList();
			form.addItem(new Text({ text: this._pt("ts.pv.fixed", [this._sysName(w.target)]) + (this.S.scoped(w) ? " · " + this.L(this._scopeField(), null, lang) + ": " + (w.accountType ? this._valText(sl, w.accountType, lang) : this._pt("ts.scopeAll")) : "") }).addStyleClass("repoioTsPvFixed"));
			if (type.target) {
				var r = this._rec;
				form.addItem(new VBox(bare({ items: [
					new Label({ text: this._pt("ts.pv.target"), required: true }),
					new Input({ width: "100%", valueHelpOnly: true, showValueHelp: true, value: r ? (lang === "ar" ? r.name : (r.nameEn || r.name)) + " · " + r.id : "",
						placeholder: this._pt("ts.pv.pick"), valueHelpRequest: this._pickRecord.bind(this) })
				] })).addStyleClass("repoioTsPvTarget"));
			}
			w.sections.forEach(function (s) {
				if (s.cond && !that.S.isShown(s, that._pv)) { return; }
				var grid = new Grid({ defaultSpan: "XL6 L6 M12 S12", hSpacing: 1, vSpacing: 0.5 }).addStyleClass("repoioTsPvGrid");
				s.fields.forEach(function (c) {
					if (!that.S.isShown(c, that._pv)) { return; }
					var d = that.S.def(c.path) || {}, wide = ["array", "attachment", "longtext"].indexOf(d.type) >= 0 || that.S.widget(c) === "textarea" || that.S.widget(c) === "radio";
					var ctl = that._ctl(c, d, null, lang), help = c.help && (lang === "ar" ? c.help.ar : c.help.en);
					var cell = new VBox(bare({ items: [new Label({ text: that.L(c.path, null, lang), required: that.S.isRequired(c, that._pv), labelFor: ctl.getId ? ctl.getId() : undefined, wrapping: true }), ctl]
						.concat(help ? [new Text({ text: help }).addStyleClass("repoioMuted repoioTsHelp")] : []) })).addStyleClass("repoioTsPvCell");
					if (wide) { cell.setLayoutData(new GridData({ span: "XL12 L12 M12 S12" })); }
					grid.addContent(cell);
				});
				if (!grid.getContent().length) { return; }
				form.addItem(new VBox(bare({ items: [new Title({ text: lang === "ar" ? s.ar : s.en, level: "H4" }), grid] })).addStyleClass("repoioTsPvSec"));
			});
			form.addItem(new Text({ text: this.text("ts.pv.note", [this._sysName(this._w.target)]) }).addStyleClass("repoioMuted repoioTsPvNote"));
			box.addItem(form);
		},
		/* One control for a field (row = a table row, for a column) */
		_ctl: function (c, d, row, lang, arrayPath) {
			var that = this, sys = this._w.target, wdg = this.S.widget(c, arrayPath), ro = !!c.readonly,
				get = function () { return row ? row[c.path] : that._pv[c.path]; },
				put = function (v) {
					if (!row) { that._set(c.path, v); return; }
					if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) { delete row[c.path]; } else { row[c.path] = v; }
					// A parent column changed: the row's cascade children no longer fit and are cleared
					var kids = (that.S.def(arrayPath).columns || []).filter(function (k) { return k.parent === c.path; });
					if (kids.length) { kids.forEach(function (k) { delete row[k.path]; }); setTimeout(that._renderPreview.bind(that), 0); }
				},
				txt = function (v) { return lang === "ar" ? v.ar : v.en; }, parentVal, disabled = false, ph = "";
			if (d.type === "array") { return wdg === "cards" ? this._cards(c, d, lang) : this._table(c, d, lang); }
			if (!row && c.path === this._scopeField() && this.S.scoped(this._w) && this._w.accountType) {
				return new ObjectStatus({ text: this._valText(d.list, this._w.accountType, lang), icon: "sap-icon://locked", state: "Information" }).addStyleClass("repoioTsPvFixedVal");
			}
			if (d.list) {
				if (c.cascade && d.parent) {
					parentVal = row ? row[d.parent] : this._pv[d.parent];
					if (!parentVal) { disabled = true; ph = this._pt("ts.pv.parentFirst", [this.L(d.parent, arrayPath, lang)]); }
				}
				var vals = this.S.values(d.list, sys, c.cascade ? parentVal || "\u0000" : undefined);
				if (wdg === "select") {
					return new Select({ width: "100%", forceSelection: false, enabled: !ro && !disabled, selectedKey: get() || "", tooltip: ph,
						items: [new Item({ key: "", text: ph })].concat(vals.map(function (v) { return new Item({ key: v.code, text: txt(v) }); })), change: function (e) { put(e.getSource().getSelectedKey()); } });
				}
				if (wdg === "combo") {
					return new ComboBox({ width: "100%", enabled: !ro && !disabled, selectedKey: get() || "", placeholder: ph,
						items: vals.map(function (v) { return new Item({ key: v.code, text: txt(v) }); }), change: function (e) { var k = e.getSource().getSelectedKey(); put(k); if (!k) { e.getSource().setValue(""); } } });
				}
				if (wdg === "radio") {
					var idx = vals.map(function (v) { return v.code; }).indexOf(get());
					return new RadioButtonGroup({ columns: Math.min(vals.length, 5), enabled: !ro && !disabled, selectedIndex: idx, buttons: vals.map(function (v) { return new RadioButton({ text: txt(v) }); }),
						select: function (e) { put(vals[e.getParameter("selectedIndex")].code); } });
				}
				if (wdg === "valueHelp" || wdg === "valueHelpMulti" || wdg === "multiCombo") {
					var multi = d.type === "refMulti";
					if (wdg === "multiCombo") {
						return new MultiComboBox({ width: "100%", enabled: !ro, selectedKeys: get() || [], items: vals.map(function (v) { return new Item({ key: v.code, text: txt(v) }); }),
							selectionFinish: function (e) { put(e.getSource().getSelectedKeys()); } });
					}
					var cur = get(), label = function (code) { var v = vals.filter(function (o) { return o.code === code; })[0]; return v ? txt(v) : code; };
					var inp = multi ? new MultiInput({ width: "100%", enabled: !ro, showValueHelp: true, valueHelpOnly: true, tokens: (cur || []).map(function (k) { return new Token({ key: k, text: label(k) }); }),
						tokenUpdate: function () { setTimeout(function () { put(inp.getTokens().map(function (t) { return t.getKey(); })); }, 0); } })
						: new Input({ width: "100%", enabled: !ro && !disabled, showValueHelp: true, valueHelpOnly: true, placeholder: ph, value: cur ? label(cur) : "" });
					inp.attachValueHelpRequest(function () {
						var dlg = new SelectDialog({ title: that.L(c.path, arrayPath, lang), multiSelect: multi, rememberSelections: false,
							items: vals.map(function (v) { return new StandardListItem({ title: txt(v), description: v.code, selected: multi ? (get() || []).indexOf(v.code) >= 0 : get() === v.code }); }),
							search: function (e) { var q = (e.getParameter("value") || "").toLowerCase(); e.getSource().getItems().forEach(function (it) { it.setVisible(!q || (it.getTitle() + " " + it.getDescription()).toLowerCase().indexOf(q) >= 0); }); },
							confirm: function (e) {
								var sel = (e.getParameter("selectedItems") || []).map(function (it) { return it.getDescription(); });
								if (multi) { inp.removeAllTokens(); sel.forEach(function (k) { inp.addToken(new Token({ key: k, text: label(k) })); }); put(sel); }
								else if (sel[0]) { inp.setValue(label(sel[0])); put(sel[0]); }
							},
							afterClose: function () { dlg.destroy(); } });
						that.getView().addDependent(dlg);
						dlg.open();
					});
					return inp;
				}
			}
			var check = function (ctl, kind) {
				return function (e) {
					var v = e.getParameter("value");
					if (kind === "phone" && v) { v = Tpl.normPhone(v); ctl.setValue(v); }
					var ok = !v || !Tpl.formats[kind] || Tpl.formats[kind](v);
					ctl.setValueState(ok ? "None" : "Error");
					ctl.setValueStateText(ok ? "" : that._pt("ts.v.format." + kind, [that.L(c.path, arrayPath, lang)]));
					put(v);
				};
			};
			var o;
			switch (wdg) {
				case "textarea": return new TextArea({ width: "100%", rows: 3, value: get() || "", editable: !ro, growing: true, change: function (e) { put(e.getParameter("value")); } });
				case "phone": o = new Input({ width: "100%", type: "Tel", value: get() || "", editable: !ro, placeholder: "01XXXXXXXXX" }); o.attachChange(check(o, "phone")); return o;
				case "email": o = new Input({ width: "100%", type: "Email", value: get() || "", editable: !ro, placeholder: "name@example.com" }); o.attachChange(check(o, "email")); return o;
				case "nid": o = new MaskInput({ width: "100%", mask: "99999999999999", placeholderSymbol: "_", value: get() || "", editable: !ro }); o.attachChange(check(o, "nid")); return o;
				case "isbn": o = new Input({ width: "100%", value: get() || "", editable: !ro, placeholder: "978XXXXXXXXXX" }); o.attachChange(check(o, "isbn")); return o;
				case "iban": o = new MaskInput({ width: "100%", mask: "EG99 9999 9999 9999 9999 9999 9999 9", placeholderSymbol: "_", value: get() || "", editable: !ro }); o.attachChange(check(o, "iban")); return o;
				case "number": return new Input({ width: "100%", type: "Number", value: get() === undefined ? "" : String(get()), editable: !ro, change: function (e) { var v = e.getParameter("value"); put(v === "" ? undefined : Number(v)); } });
				case "step": return new StepInput({ width: "100%", value: get() || 0, step: 1000, min: 0, editable: !ro, change: function (e) { put(e.getParameter("value")); } });
				case "date": return new DatePicker({ width: "100%", valueFormat: "yyyy-MM-dd", displayFormat: "medium", value: get() || "", editable: !ro, change: function (e) { put(e.getParameter("value")); } });
				case "switch": return new Switch({ customTextOn: " ", customTextOff: " ", state: !!get(), enabled: !ro, change: function (e) { put(e.getParameter("state")); } });
				case "checkbox": return new CheckBox({ selected: !!get(), enabled: !ro, select: function (e) { put(e.getParameter("selected")); } });
				case "recordPicker": return this._recordInput(c, lang, get, put, ro);
				case "upload": return this._upload(lang);
				default: return new Input({ width: "100%", value: get() || "", editable: !ro, change: function (e) { put(e.getParameter("value")); } });
			}
		},
		_recordInput: function (c, lang, get, put, ro) {
			var that = this, recs = (this._T().records[this._t.domain] || []).filter(function (r) { return !that._rec || r.id !== that._rec.id; });
			var cur = recs.filter(function (r) { return r.id === get(); })[0];
			var inp = new Input({ width: "100%", showValueHelp: true, valueHelpOnly: true, editable: !ro, value: cur ? (lang === "ar" ? cur.name : (cur.nameEn || cur.name)) + " · " + cur.id : "", placeholder: this._pt("ts.pv.searchRecords") });
			inp.attachValueHelpRequest(function () {
				var dlg = new SelectDialog({ title: that.L(c.path, null, lang),
					items: recs.map(function (r) { return new StandardListItem({ title: lang === "ar" ? r.name : (r.nameEn || r.name), description: r.id, info: r.mobile }); }),
					search: function (e) { var q = (e.getParameter("value") || "").toLowerCase(); e.getSource().getItems().forEach(function (it) { it.setVisible(!q || (it.getTitle() + " " + it.getDescription()).toLowerCase().indexOf(q) >= 0); }); },
					confirm: function (e) { var it = e.getParameter("selectedItem"); if (it) { inp.setValue(it.getTitle() + " · " + it.getDescription()); put(it.getDescription()); } },
					afterClose: function () { dlg.destroy(); } });
				that.getView().addDependent(dlg);
				dlg.open();
			});
			return inp;
		},
		/* Attachments: one line per kind the template requires, plus any other file */
		_upload: function (lang) {
			var that = this, T = this._T(), kinds = (this._w.settings.attachments || []).slice(), cur = this._pv.attachments || [], items = [];
			if (!kinds.length) { kinds = ["other"]; }
			kinds.forEach(function (k) {
				var a = T.attachKinds.filter(function (x) { return x.key === k; })[0], got = cur.filter(function (x) { return x.kind === k; })[0];
				var name = a ? (lang === "ar" ? a.ar : a.en) : that._pt("ts.pv.other");
				items.push(new HBox(bare({ alignItems: "Center", wrap: "Wrap", items: [
					new Icon({ src: got ? "sap-icon://attachment" : "sap-icon://document" }).addStyleClass("repoioTsPalIcon"),
					new Text({ text: name + (a ? " *" : "") }).addStyleClass("repoioTsGrow"),
					got ? new ObjectStatus({ text: got.name, state: "Success", icon: "sap-icon://sys-enter-2" }) : new Text({ visible: false }),
					new FileUploader({ buttonOnly: true, buttonText: that._pt(got ? "ts.pv.replace" : "ts.pv.attach"), icon: "sap-icon://upload", sameFilenameAllowed: true, maximumFileSize: 10, fileType: ["pdf", "jpg", "jpeg", "png"],
						change: function (e) {
							var f = e.getParameter("newValue");
							if (!f) { return; }
							var list = (that._pv.attachments || []).filter(function (x) { return x.kind !== k; });
							list.push({ kind: k, name: f });
							that._pv.attachments = list;
							that._renderPreview();
						},
						typeMissmatch: function () { MessageToast.show(that.text("ts.pv.fileType")); }, fileSizeExceed: function () { MessageToast.show(that.text("ts.pv.fileSize")); } })
				] })).addStyleClass("repoioTsUpRow"));
			});
			items.push(new Text({ text: this._pt("ts.pv.uploadNote") }).addStyleClass("repoioMuted repoioTsHelp"));
			return new VBox(bare({ items: items })).addStyleClass("repoioTsUpload");
		},
		/* An array as an editable table: a row per item, a cell per column, rows added and removed within the limits.
		   An existing row (pre-filled) is never deleted: removing it marks the sales area to be blocked. */
		_table: function (c, d, lang) {
			var that = this, rows = this._pv[c.path] = this._pv[c.path] || [], cols = this.S.columns(c),
				live = rows.filter(function (r) { return !r._block; }).length, full = c.maxRows && live >= c.maxRows;
			var tbl = new Table({ fixedLayout: false, noDataText: this._pt("ts.pv.noRows"),
				headerToolbar: new Toolbar({ style: "Clear", content: [
					new Text({ text: this._pt("ts.pv.rows", [live]) + (c.minRows || c.maxRows ? " · " + this._pt("ts.pv.limits", [c.minRows || 0, c.maxRows || "∞"]) : "") }).addStyleClass("repoioMuted"),
					new ToolbarSpacer(),
					new Button({ text: this._pt("ts.pv.addRow"), icon: "sap-icon://add", enabled: !c.readonly && !full, press: function () { rows.push({}); that._renderPreview(); } })
				] }),
				columns: cols.map(function (col) {
					var cd = that.S.def(col.path, c.path) || {};
					return new Column({ header: new Label({ text: that.L(col.path, c.path, lang), required: !!(cd.required || col.required), wrapping: true }), minScreenWidth: "", demandPopin: false });
				}).concat([new Column({ width: "8rem", hAlign: "End", header: new Text({ text: "" }) })])
			}).addStyleClass("repoioTsPvTable");
			rows.forEach(function (r, i) {
				var cells = cols.map(function (col) {
					var cd = that.S.def(col.path, c.path) || {};
					// A blocked row, and the key of an existing row, are shown as text: the key identifies the line to the source system
					if (r._block || (r._existing && (c.unique || []).indexOf(col.path) >= 0)) { return new Text({ text: cd.list ? that._valText(cd.list, r[col.path], lang) : (r[col.path] || "") }); }
					return that._ctl(Object.assign({}, col, { readonly: c.readonly }), cd, r, lang, c.path);
				});
				var act = r._existing
					? (r._block ? new VBox(bare({ items: [new ObjectStatus({ text: that._pt("ts.pv.willBlock"), state: "Warning", icon: "sap-icon://locked" }),
						new Link({ text: that._pt("ts.pv.undo"), press: function () { delete r._block; that._renderPreview(); } })] }))
						: new Button({ icon: "sap-icon://locked", type: "Transparent", tooltip: that._pt("ts.pv.blockRow"), enabled: !c.readonly, press: function () { r._block = true; that._renderPreview(); } }))
					: new Button({ icon: "sap-icon://delete", type: "Transparent", tooltip: that._pt("ts.pv.removeRow"), enabled: !c.readonly, press: function () { rows.splice(i, 1); that._renderPreview(); } });
				tbl.addItem(new ColumnListItem({ cells: cells.concat([act]), highlight: r._block ? "Warning" : r._existing ? "None" : "Information" }));
			});
			return tbl;
		},
		_cards: function (c, d, lang) {
			var that = this, rows = this._pv[c.path] = this._pv[c.path] || [], cols = this.S.columns(c), full = c.maxRows && rows.length >= c.maxRows;
			var box = new VBox(bare()).addStyleClass("repoioTsPvCards");
			rows.forEach(function (r, i) {
				var g = new Grid({ defaultSpan: "XL4 L4 M6 S12", hSpacing: 1, vSpacing: 0.5 });
				cols.forEach(function (col) {
					var cd = that.S.def(col.path, c.path) || {};
					g.addContent(new VBox(bare({ items: [new Label({ text: that.L(col.path, c.path, lang), required: !!(cd.required || col.required) }), that._ctl(col, cd, r, lang, c.path)] })));
				});
				box.addItem(new Panel({ headerToolbar: new Toolbar({ style: "Clear", content: [new Title({ text: that._pt("ts.pv.item", [i + 1]), level: "H6" }), new ToolbarSpacer(),
					new Button({ icon: "sap-icon://delete", type: "Transparent", enabled: !c.readonly, press: function () { rows.splice(i, 1); that._renderPreview(); } })] }), content: [g] }).addStyleClass("repoioTsPvCard"));
			});
			box.addItem(new Button({ text: this._pt("ts.pv.addRow"), icon: "sap-icon://add", enabled: !c.readonly && !full, press: function () { rows.push({}); that._renderPreview(); } }));
			return box;
		},
		/* Test submit: the request validation and duplicate check, without creating a request */
		onTestSubmit: function () {
			var that = this, res = this.S.testSubmit(this._w, this._pv, this._rec), items = [];
			var blocks = 0;
			this.S.fields(this._w).forEach(function (x) {
				var v = that._pv[x.cfg.path];
				if (Array.isArray(v)) { blocks += v.filter(function (r) { return r && r._block; }).length; }
			});
			if (!res.errors.length) {
				items.push(new MessageStrip({ type: "Success", showIcon: true, text: this.text("ts.tr.ok") }));
			} else {
				items.push(new MessageStrip({ type: "Error", showIcon: true, text: this.text("ts.tr.errors", [res.errors.length]) }));
				var el = new List({ showSeparators: "Inner" });
				res.errors.forEach(function (e) { el.addItem(new StandardListItem({ title: that._msg(e), icon: "sap-icon://error", highlight: "Error", wrapping: true })); });
				items.push(el);
			}
			if (blocks.length) {
				items.push(new MessageStrip({ type: "Warning", showIcon: true, text: this.text("ts.tr.blocks", [blocks]) }));
			}
			if (this._w.settings.matchCheck) {
				items.push(new Title({ text: this.text("ts.tr.matches"), level: "H5" }).addStyleClass("sapUiSmallMarginTop"));
				items.push(new Text({ text: this.text("ts.tr.scope", [this.S.scoped(this._w) && this._w.accountType ? this._valText(this._scopeList(), this._w.accountType) : this.text("ts.scopeRequest", [this.L(this._scopeField() || "name")])]) }).addStyleClass("repoioMuted"));
				if (!res.matches.length) { items.push(new Text({ text: this.text("ts.tr.noMatches") })); }
				else {
					var ml = new List({ showSeparators: "Inner" });
					res.matches.forEach(function (m) {
						ml.addItem(new StandardListItem({ title: m.name, description: m.request ? that.text("ts.tr.earlierRequest", [m.id, m.date]) : m.id + (m.kind ? " · " + that._valText(that._scopeList(), m.kind) : "") + (m.other ? " · " + that.text("ts.tr.otherType") : ""),
							info: m.why.map(function (k) { return that.L(k); }).join(" · "), infoState: "Warning", icon: "sap-icon://duplicate", wrapping: true }));
					});
					items.push(ml);
					items.push(new Text({ text: this.text("ts.tr.matchNote") }).addStyleClass("repoioMuted"));
				}
			}
			var dlg = new Dialog({ title: this.text("ts.tr.title"), contentWidth: "36rem", content: [new VBox(bare({ items: items })).addStyleClass("sapUiSmallMargin repoioTsTr")],
				endButton: new Button({ text: this.text("common.close"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
		},

		/* ---------- checks and governance ---------- */
		onChecks: function (oEvent) {
			var that = this, src = oEvent.getSource();
			if (this._pop) { this._pop.destroy(); }
			this._pop = new MessagePopover({
				items: (this._issues.length ? this._issues : [{ level: "ok", key: "ts.checks.ok" }]).map(function (i) {
					return new MessageItem({ type: i.level === "error" ? "Error" : i.level === "warning" ? "Warning" : "Success", title: that._msg(i),
						activeTitle: i.si >= 0, subtitle: i.si >= 0 && i.fi >= 0 ? that.L(that._w.sections[i.si].fields[i.fi].path) : "" }).data("i", i);
				}),
				activeTitlePress: function (e) {
					var i = e.getParameter("item").data("i");
					that._m.setProperty("/mode", "design");
					that._sel = i.fi >= 0 ? { kind: "field", si: i.si, fi: i.fi } : { kind: "section", si: i.si };
					that._refresh();
					that._pop.close();
				}
			});
			this.getView().addDependent(this._pop);
			this._pop.openBy(src);
		},
		_errors: function () { return this._issues.filter(function (i) { return i.level === "error"; }).length; },
		_now: function () { var n = this.getOwnerComponent().getModel("users").getProperty("/now") || ""; return n.replace("T", " ").slice(0, 16); },
		/* Write the working copy back: to the draft version, or to the template when it is the first version */
		_commit: function () {
			var t = this._t, w = clone(this._w);
			w.updated = this._now() || w.updated;
			delete w.domain; delete w.type;
			if (t.draft) { t.draft = w; } else { Object.assign(t, w); }
			delete t.isNew;
			this._m.setProperty("/dirty", false);
		},
		onSave: function () { this._commit(); MessageToast.show(this.text("ts.saved")); },
		onSubmit: function () {
			if (this._errors()) { MessageBox.error(this.text("ts.fixFirst", [this._errors()])); return; }
			this._w.status = "inReview";
			this._w.owner = this._T().me;
			this._commit();
			this._load(this._t);
			MessageToast.show(this.text("ts.submitted"));
		},
		onApprove: function () {
			if (this._errors()) { MessageBox.error(this.text("ts.fixFirst", [this._errors()])); return; }
			this._w.status = "approved";
			this._w.approver = this._T().me;
			this._commit();
			this._load(this._t);
			MessageToast.show(this.text("ts.approved"));
		},
		onReject: function () {
			this._w.status = "draft";
			this._commit();
			this._load(this._t);
			MessageToast.show(this.text("ts.rejected"));
		},
		onPublish: function () {
			var t = this._t, w = clone(this._w), that = this;
			MessageBox.confirm(this.text("ts.publishQ", [w.version]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				w.status = "published";
				w.updated = that._now() || w.updated;
				delete w.domain; delete w.type;
				t.history = [{ v: w.version, date: w.updated.slice(0, 10), by: w.owner, en: "Published", ar: "نُشر" }].concat(t.history || []);
				Object.assign(t, w);
				t.draft = null;
				that._load(t);
				MessageToast.show(that.text("ts.published", [w.version]));
			} });
		},
		onNewVersion: function () {
			var t = this._t, w = {};
			["en", "ar", "descEn", "descAr", "sections", "settings", "target", "accountType", "origin", "customFields"].forEach(function (k) { w[k] = clone(t[k] === undefined ? "" : t[k]); });
			Object.assign(w, { status: "draft", version: t.version + 1, owner: this._T().me, approver: "", updated: this._now() });
			t.draft = w;
			this._load(t);
			MessageToast.show(this.text("ts.versionOpened", [w.version]));
		},
		onArchive: function () {
			var that = this, t = this._t;
			MessageBox.confirm(this.text("ts.archiveQ"), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				t.status = "archived";
				that._load(t);
			} });
		},
		onDiscard: function () {
			var t = this._t;
			if (t.isNew) { this._T().templates.splice(this._T().templates.indexOf(t), 1); this.router().navTo("templates"); return; }
			this._load(t);
			MessageToast.show(this.text("ts.discarded"));
		},
		onBackToList: function () {
			var that = this;
			if (!this._m.getProperty("/dirty")) { this.router().navTo("templates"); return; }
			MessageBox.confirm(this.text("ts.leaveQ"), { actions: [MessageBox.Action.YES, MessageBox.Action.NO, MessageBox.Action.CANCEL], onClose: function (a) {
				if (a === MessageBox.Action.YES) { that._commit(); that.router().navTo("templates"); }
				else if (a === MessageBox.Action.NO) { that.onDiscard(); that.router().navTo("templates"); }
			} });
		}
	});
});
