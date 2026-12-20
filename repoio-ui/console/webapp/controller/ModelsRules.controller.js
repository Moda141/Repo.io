sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/audit",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/Label",
	"sap/m/Select",
	"sap/m/Input",
	"sap/m/Text",
	"sap/m/TextArea",
	"sap/m/MultiComboBox",
	"sap/m/MessageStrip",
	"sap/m/StepInput",
	"sap/m/CheckBox",
	"sap/m/Switch",
	"sap/ui/core/Item",
	"sap/ui/core/ListItem",
	"sap/ui/layout/form/SimpleForm",
	"repoio/console/util/optimise",
	"sap/ui/core/Fragment",
	"sap/m/List",
	"sap/m/StandardListItem",
	"repoio/console/controller/ModelsRulesRuns",
	"repoio/console/controller/ModelsRulesMatch",
	"repoio/console/controller/ModelsRulesOptimise",
	"repoio/console/controller/ModelsRulesMove"
], function (BaseController, Audit, MessageToast, MessageBox, Dialog, Button, Label, Select, Input, Text, TextArea, MultiComboBox, MessageStrip,
	StepInput, CheckBox, Switch, Item, ListItem, SimpleForm, Opt, Fragment, List, StandardListItem, Runs, Match, Optimise, Move) {
	"use strict";

	var DEFAULT_LEVELS = { jw: [0.95, 0.9], lev: [1, 2] },
		DOMAIN_ICON = { customers: "sap-icon://customer", vendors: "sap-icon://supplier", products: "sap-icon://course-book", authors: "sap-icon://user-edit",
			employees: "sap-icon://employee", stores: "sap-icon://retail-store" },
		FIRST_TOKEN = ["name_first_token", "title_first_token"],
		KEY_COLS = ["customer_id", "partner_id", "school_id", "product_id", "vendor_id", "author_id"];

	/* J5: Models & rules. One match model per repository: shared Splink comparisons, blocking and training; segments (customer
	   types) with their own thresholds; consolidation into golden records; the change request check; survivorship. The page
	   edits a working copy and previews the effect; "Submit for approval" hands the changed models to the rules API as new
	   versions. Nothing here runs the rules. */
	return BaseController.extend("repoio.console.controller.ModelsRules", Object.assign({}, Runs, Match, Optimise, Move, {
		onInit: function () {
			var self = this; // the signed-in user owns a new draft
			sap.ui.require(["repoio/console/util/directory"], function (Directory) { Directory.me().then(function (u) { self._me = u; }); });
			this.viewModel().setProperty("/mr", { tab: "match", q: "", dirtyCount: 0 });
			this.router().getRoute("models").attachPatternMatched(this._onMatched, this);
		},

		_onMatched: function (oEvent) {
			var that = this, sKey = (oEvent.getParameter("arguments") || {}).model, oM = this.getOwnerComponent().getModel("rules"), oD = this.data();
			Promise.all([oM.dataLoaded(), oD.dataLoaded ? oD.dataLoaded() : null]).then(function () {
				that._src = oM.getData();
				if (!that._w) { that._reset(); }
				var ok = that._w.models.some(function (m) { return m.key === sKey; });
				if (!that._w.models.length) { return; }
				that._sel = ok ? sKey : that._sel || that._w.models[0].key;
				that._refresh();
			});
		},

		/* ---------- working copy ---------- */
		_reset: function () {
			this._w = { models: JSON.parse(JSON.stringify(this._src.models)) };
			// A saved draft still waits for "Submit": it counts as changed
			this._w.models.forEach(function (m) { if (m.apiStatus === "draft") { m.dirty = true; } });
			if (this._sel && !this._w.models.some(function (m) { return m.key === this._sel; }.bind(this))) { this._sel = this._w.models[0].key; }
		},
		_ar: function () { return this.lang() === "ar"; },
		_t: function (o) { return o ? (this._ar() ? o.ar || o.en : o.en || o.ar) : ""; },
		_and: function () { return this._ar() ? "، " : ", "; },
		_n: function (v) { return Number(v).toFixed(2); },
		_int: function (v) { return Math.round(v).toLocaleString("en-US"); },
		/* Fields are the columns of the model's repository (its staged table, including the columns the standardise step derives). */
		_cols: function (m) { return (m && this._src.repoColumns[m.repo]) || []; },
		_field: function (k, m) {
			var c = this._cols(m || this._model()).filter(function (x) { return x.col === k; })[0];
			return c || { en: k, ar: k, col: k, kind: "text" };
		},
		_colText: function (c) { return this._t(c) + (c.derived ? " · " + this.text("mr.f.derived") : ""); },
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return d ? this.domainName(d) : id;
		},
		_repo: function (id) { return (this.data().getProperty("/repos") || {})[id]; },
		_repoText: function (id) { var r = this._repo(id); return r ? r.name : id; },
		_srcName: function (id) { var s = (this.data().getProperty("/sources") || {})[id]; return s ? s.name : id; },
		_model: function () { var k = this._sel; return this._w.models.filter(function (m) { return m.key === k; })[0]; },
		_active: function (m) { return this._src.models.filter(function (x) { return x.key === m.key; })[0]; },
		/* A segment's own threshold, or the model's. k: autoMerge | review (consolidation) | request (change request stop). */
		_eff: function (m, s, k) {
			if (s && s.own && s.own[k] !== undefined && s.own[k] !== null) { return s.own[k]; }
			return k === "request" ? m.requestCheck.stop : m.consolidation[k];
		},
		_seg: function (m, k) { return (m.segments || []).filter(function (s) { return s.key === k; })[0]; },

		_refresh: function () {
			var that = this, vm = this.viewModel(), q = (vm.getProperty("/mr/q") || "").trim().toLowerCase();
			vm.setProperty("/mr/models", this._w.models.filter(function (m) {
				return !q || [m.en, m.ar, m.repo, m.domain].concat((m.segments || []).map(function (s) { return s.en + " " + s.ar; })).join(" ").toLowerCase().indexOf(q) > -1;
			}).map(function (m) {
				return { key: m.key, text: that._t(m), icon: m.icon || DOMAIN_ICON[m.domain] || "sap-icon://database",
					sub: that._domainText(m.domain) + " · " + (Object.keys((m.match || {}).segments || {}).length
						? that.text("mr.segN", [Object.keys(m.match.segments).length]) : that.text("mr.seg.byNone")),
					info: m.dirty ? that.text("mr.st.changed") : m.pending ? that.text("mr.st.pending") : that.text("mr.st." + m.status, [m.version]),
					infoState: m.dirty || m.pending ? "Warning" : m.status === "active" ? "Success" : "None", selected: m.key === that._sel };
			}));
this._show();
			this._attrs();
			var n = this._w.models.filter(function (m) { return m.dirty; }).length;
			vm.setProperty("/mr/dirtyCount", n);
			vm.setProperty("/mr/dirtyText", this.text("mr.dirtyText", [n]));
		},

		_show: function () {
			var that = this, m = this._model(), vm = this.viewModel();
			if (!m) { vm.setProperty("/mr/m", null); return; }
			var next = m.status === "active" ? Number(m.version) + 1 : m.version;
			m.text = this._t(m);
			m.desc = this._ar() ? m.descAr || m.descEn : m.descEn || m.descAr;
			m.meta = this.text("mr.meta", [this._domainText(m.domain), this._repoText(m.repo)]);
			m.metaChanged = this.text("mr.metaChanged", [m.changed]);
			m.statusText = m.dirty ? this.text("mr.st.changedLong", [next]) : m.pending ? this.text("mr.st.pendingLong", [next, m.status === "active" ? m.version : "—"])
				: this.text("mr.st." + m.status + "Long", [m.version]);
			m.statusState = m.dirty || m.pending ? "Warning" : m.status === "active" ? "Success" : "Information";
			m.statusIcon = m.dirty ? "sap-icon://edit" : m.pending ? "sap-icon://pending" : m.status === "active" ? "sap-icon://accept" : "sap-icon://document";
			m.canDelete = m.status === "draft";
			m.useConsolidate = this.text("mr.use.consolidate", [this._repoText(m.repo)]);
			m.useSurvive = this.text("mr.use.survive");
			this._showMatch(m);
			this._showRules(m);
			this._showConsolidation(m);
			this._showSurvivorship(m);
			vm.setProperty("/mr/m", m);
		},

		/* ---------- re-match (openspec/changes/rematch-with-model) ----------
		   A preview masters every staged record of the domain with this version's rules into shadow tables; the owner
		   reads the counts and applies it once the version is published. The stream does the work; this polls its run. */
		_live: function () {
			return new Promise(function (resolve) { sap.ui.require(["repoio/console/util/live"], resolve); });
		},
		onExit: function () { clearTimeout(this._rmTimer); clearTimeout(this._trTimer); },
		/* ---------- 1. match ---------- */
		_showMatch: function (m) {
			var that = this, tr = m.training || { eval: {} }, gate = tr.gate || { precision: 0.95, recall: 0.9 };
			m.comparisons.forEach(function (c) { that._decorateCmp(c); });
			m.cmpCount = m.comparisons.length;
			m.blocking.forEach(function (b) { that._decorateBlk(b); });
			m.trainText = tr.run ? this.text("mr.eval.run", [tr.run, this._int(tr.pairs), this._int(tr.stewardPairs)]) : this.text("mr.eval.never");
			m.gateText = this.text("mr.eval.gate", [this._n(gate.precision), this._n(gate.recall)]);
			var row = function (key, text) {
				var e = (tr.eval || {})[key];
				return { text: text, p: e ? e[0].toFixed(3) : "—", r: e ? e[1].toFixed(3) : "—",
					pState: !e ? "None" : e[0] >= gate.precision ? "Success" : "Error", rState: !e ? "None" : e[1] >= gate.recall ? "Success" : "Error" };
			};
			m.evalRows = [row("all", this.text("mr.eval.all"))].concat((m.segments || []).map(function (s) { return row(s.key, that.text("mr.eval.seg", [that._t(s)])); }));
		},
		_decorateCmp: function (c) {
			var f = this._field(c.field), mt = this._src.methods[c.method];
			c.fieldText = this._t(f);
			c.col = f.col;
			c.hint = this._ar() ? f.hintAr || "" : f.hintEn || "";
			c.methodText = this._t(mt);
			c.splink = "cl." + mt.splink;
			c.levelsText = this._levelsText(c);
			c.weightText = c.weight === undefined || c.weight === null ? this.text("mr.cmp.untrained") : "+" + Number(c.weight).toFixed(1);
		},
		_levelsText: function (c) {
			if (c.method === "exact") { return this.text("mr.lv.exact"); }
			if (c.method === "array") { return this.text("mr.lv.array"); }
			if (c.method === "overlap") { return this.text("mr.lv.overlap"); }
			var lv = c.levels || DEFAULT_LEVELS[c.method];
			return lv.map(function (v) { return (c.method === "lev" ? "≤ " : "≥ ") + v; }).join(" · ") + " · " + this.text("mr.lv.else");
		},
		_decorateBlk: function (b) {
			var that = this, eq = b.fields.filter(function (k) { return that._field(k).kind !== "array"; }),
				arr = b.fields.filter(function (k) { return that._field(k).kind === "array"; }), parts = [];
			if (eq.length) { parts.push(this.text("mr.blk.same", [eq.map(function (k) { return that._t(that._field(k)); }).join(this._ar() ? " و" : " and ")])); }
			arr.forEach(function (k) { parts.push(that.text("mr.blk.share", [that._t(that._field(k))])); });
			b.text = parts.join(this._ar() ? "، و" : ", and ");
			// Equal values use Splink's block_on; a value in common needs a SQL condition (DuckDB list functions).
			b.sql = !arr.length ? "block_on(" + eq.map(function (k) { return "\"" + that._field(k).col + "\""; }).join(", ") + ")"
				: "\"" + eq.map(function (k) { var c = that._field(k).col; return "l." + c + " = r." + c; })
					.concat(arr.map(function (k) { var c = that._field(k).col; return "array_length(list_intersect(l." + c + ", r." + c + ")) >= 1"; })).join(" AND ") + "\"";
		},
		cmpTitle: function (n) { return this.text("mr.cmp.title", [n || 0]); },
		segTitle: function (n) { return this.text("mr.seg.title", [n || 0]); },
		ruleTitle: function (n) { return this.text("mr.sv.fields", [n || 0]); },

		/* ---------- 3. consolidation ---------- */
		_bandsHtml: function (lo, hi, labels, autoOn, cls) {
			// Three bands over 0.50–1.00 (a picture of the thresholds, nothing is computed here).
			var pct = function (v) { return Math.max(0, Math.min(100, (v - 0.5) / 0.5 * 100)); }, a = pct(lo), b = autoOn ? pct(hi) : 100,
				esc = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); },
				seg = function (cls, w, t) { return "<span class=\"repoioMrBand " + cls + "\" style=\"flex-basis:" + w.toFixed(1) + "%\" title=\"" + esc(t) + "\"><span>" + esc(t) + "</span></span>"; },
				tick = function (v) { return "<span style=\"left:" + pct(v).toFixed(1) + "%\">" + v.toFixed(2) + "</span>"; };
			return "<div class=\"repoioMrBands" + (cls ? " " + cls : "") + "\" dir=\"ltr\"><div class=\"repoioMrBandRow\">" + seg("repoioMrBandLo", a, labels[0]) + seg("repoioMrBandMid", b - a, labels[1]) +
				(autoOn ? seg("repoioMrBandHi", 100 - b, labels[2]) : "") + "</div><div class=\"repoioMrBandAxis\">" + tick(0.5) + tick(lo) +
				(autoOn ? tick(hi) : "") + tick(1) + "</div></div>";
		},
		_showConsolidation: function (m) {
			var c = m.consolidation, T = this.text.bind(this);
			m.conState = c.review >= c.autoMerge ? "Error" : "None";
			m.conBands = this._bandsHtml(c.review, c.autoMerge, [T("mr.band.distinct"), T("mr.band.review"), T("mr.band.auto")], true);
		},

		/* ---------- 5. survivorship ---------- */
		_showSurvivorship: function (m) {
			// the source priority is the rule the survivorship job reads (then the most recent value; steward values win)
			var that = this, p = m.survivorship.priority;
			m.prioRows = p.map(function (id, i) { return { key: id, rank: String(i + 1), text: that._srcName(id), canUp: i > 0, canDown: i < p.length - 1 }; });
		},
		onPrioUp: function (oEvent) { this._movePrio(oEvent, -1); },
		onPrioDown: function (oEvent) { this._movePrio(oEvent, 1); },
		_movePrio: function (oEvent, d) {
			var p = this._model().survivorship.priority, i = p.indexOf(oEvent.getSource().getBindingContext("view").getProperty("key")), j = i + d;
			if (j < 0 || j >= p.length) { return; }
			p.splice(j, 0, p.splice(i, 1)[0]);
			this.onEdit();
		},
		onModel: function (oEvent) {
			var k = oEvent.getParameter("listItem").getBindingContext("view").getProperty("key");
			this.router().navTo("models", { model: k }, true);
		},
		onSearch: function () { this._refresh(); },
		onEdit: function () {
			var m = this._model();
			if (m) { m.dirty = true; m.pending = false; }
			this._refresh();
		},

		/* ---------- create, edit and delete a model: one per repository ---------- */
/* ---------- attributes (openspec/changes/repository-attributes, ADR-0028) ----------
		   The people who create repositories define each attribute: technical name, labels, type, sensitivity and masking
		   rule. The domain's contract fields are suggestions only. Every change is saved to the model's draft, so the
		   server answers which comparisons the attributes allow and refuses what it would not master. */
		_catalogue: function (m) {
			var d = m ? String(m.domain).replace(/s$/, "") : "";
			return this.getOwnerComponent().getModel("sync").getProperty("/catalogues/" + d) || null;
		},
		_attrLabel: function (a) { return (this._ar() ? a.ar || a.en : a.en || a.ar) || a.name; },
		_attrs: function () {
			var that = this, m = this._model(), vm = this.viewModel();
			if (!m) { vm.setProperty("/mr/attrs", []); vm.setProperty("/mr/attrCount", ""); vm.setProperty("/mr/attrTitle", ""); return; }
			var req = m.required || [];
			vm.setProperty("/mr/attrs", (m.attributes || []).map(function (a) {
				var level = a.sensitivity || "none";
				return { name: a.name, label: that._attrLabel(a), typeText: that.text("p.mr.type." + a.type), isName: a.type === "name",
					req: a.type === "name" || req.indexOf(a.name) > -1, sensText: that.text("p.mr.sens." + level) + (level === "none" ? "" : " · " + that.text("sens.rule." + a.mask)),
					sensState: level === "restricted" ? "Error" : level === "confidential" ? "Warning" : "None", sensIcon: level === "none" ? "" : "sap-icon://locked" };
			}));
			vm.setProperty("/mr/attrCount", String((m.attributes || []).length));
			vm.setProperty("/mr/attrTitle", this.text("p.mr.attrs.title", [(m.attributes || []).length]));
		},
		onAttrToggle: function () {
			var m = this._model(), rows = this.viewModel().getProperty("/mr/attrs") || [];
			m.required = rows.filter(function (r) { return r.req && !r.isName; }).map(function (r) { return r.name; });
			m.dirty = true;
			this._refresh();
		},
		onAddAttr: function () { this._attrDialog(null); },
		onEditAttr: function (oEvent) {
			var n = oEvent.getSource().getBindingContext("view").getProperty("name");
			this._attrDialog((this._model().attributes || []).filter(function (a) { return a.name === n; })[0]);
		},
		onDelAttr: function (oEvent) {
			var that = this, m = this._model(), n = oEvent.getSource().getBindingContext("view").getProperty("name"),
				a = (m.attributes || []).filter(function (x) { return x.name === n; })[0];
			MessageBox.confirm(this.text("p.mr.attrs.removeConfirm", [this._attrLabel(a)]), { onClose: function (x) {
				if (x !== MessageBox.Action.OK) { return; }
				var next = JSON.parse(JSON.stringify(m));
				next.attributes = next.attributes.filter(function (y) { return y.name !== n; });
				next.required = (next.required || []).filter(function (y) { return y !== n; });
				that._saveDraft(next);
			} });
		},
		_attrDialog: function (oAttr) {
			var that = this, m = this._model(), cat = this._catalogue(m) || { attributes: [] },
				have = (m.attributes || []).map(function (a) { return a.name; }),
				TYPES = ["name", "text", "code", "digits", "phone", "email", "number", "date", "boolean"],
				MASK = { phone: "phone", email: "email", digits: "last4" }, maskTouched = !!oAttr,
				opt = function (prefix, k) { return new Item({ key: k, text: that.text(prefix + k) }); },
				oSug = new Select({ width: "100%", selectedKey: "", visible: !oAttr,
					items: [new Item({ key: "", text: that.text("p.mr.attrs.sugNone") })].concat(cat.attributes.filter(function (s) { return have.indexOf(s.name) < 0; })
						.map(function (s) { var f = that._field(s.name, m); return new Item({ key: s.name, text: (that._t(f) || s.name) + " · " + s.name }); })) }),
				oName = new Input({ width: "100%", value: oAttr ? oAttr.name : "", enabled: !oAttr, placeholder: "governorate", textDirection: "LTR" }),
				oEn = new Input({ width: "100%", value: oAttr ? oAttr.en || "" : "" }),
				oAr = new Input({ width: "100%", value: oAttr ? oAttr.ar || "" : "", textDirection: "RTL" }),
				oType = new Select({ width: "100%", selectedKey: oAttr ? oAttr.type : "text", items: TYPES.map(opt.bind(null, "p.mr.type.")) }),
				oSens = new Select({ width: "100%", selectedKey: oAttr ? oAttr.sensitivity : "none", items: ["none", "confidential", "restricted"].map(opt.bind(null, "p.mr.sens.")) }),
				oSensHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				oMask = new Select({ width: "100%", selectedKey: oAttr ? oAttr.mask : "full", items: ["full", "phone", "email", "last4"].map(opt.bind(null, "sens.rule.")) }),
				sync = function () {
					var lv = oSens.getSelectedKey();
					oMask.setEnabled(lv !== "none");
					oSensHint.setText(that.text("p.mr.sens." + lv + "Hint"));
				};
			oSug.attachChange(function () {
				var s = cat.attributes.filter(function (x) { return x.name === oSug.getSelectedKey(); })[0];
				if (!s) { return; }
				var f = that._field(s.name, m);
				oName.setValue(s.name); oEn.setValue(f.en || s.name); oAr.setValue(f.ar || "");
				oType.setSelectedKey(s.type); oSens.setSelectedKey(s.sensitivity); oMask.setSelectedKey(s.mask); maskTouched = false;
				sync();
			});
			oType.attachChange(function () { if (!maskTouched) { oMask.setSelectedKey(MASK[oType.getSelectedKey()] || "full"); } });
			oMask.attachChange(function () { maskTouched = true; });
			oSens.attachChange(sync);
			sync();
			var oDlg = new Dialog({
				title: this.text(oAttr ? "p.mr.attrs.editTitle" : "p.mr.attrs.addTitle"), contentWidth: "32rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("p.mr.attrs.sug"), visible: !oAttr }), oSug,
					new Label({ text: this.text("p.mr.attrs.techName"), required: true }), oName,
					new Text({ text: this.text("p.mr.attrs.techHint") }).addStyleClass("repoioUmMuted"),
					new Label({ text: this.text("p.mr.attrs.labelEn"), required: true }), oEn,
					new Label({ text: this.text("p.mr.attrs.labelAr") }), oAr,
					new Label({ text: this.text("p.mr.attrs.kind"), required: true }), oType,
					new Label({ text: this.text("p.mr.attrs.sens"), required: true }), oSens, oSensHint,
					new Label({ text: this.text("p.mr.attrs.mask") }), oMask
				] })],
				beginButton: new Button({ text: this.text(oAttr ? "common.save" : "p.mr.attrs.add"), type: "Emphasized", press: function () {
					var name = oName.getValue().trim(), en = oEn.getValue().trim(), bad = false;
					oName.setValueState("None"); oEn.setValueState("None");
					if (!/^[a-z][a-z0-9_]{0,39}$/.test(name)) { oName.setValueState("Error").setValueStateText(that.text("p.mr.attrs.techBad")); bad = true; }
					else if (!oAttr && have.indexOf(name) > -1) { oName.setValueState("Error").setValueStateText(that.text("p.mr.attrs.taken")); bad = true; }
					if (!en) { oEn.setValueState("Error").setValueStateText(that.text("mr.v.required")); bad = true; }
					var type = oType.getSelectedKey();
					if (type === "name" && (m.attributes || []).some(function (a) { return a.type === "name" && a.name !== name; })) {
						oType.setValueState("Error").setValueStateText(that.text("p.mr.attrs.oneName")); bad = true;
					}
					if (bad) { return; }
					var def = { name: name, en: en, ar: oAr.getValue().trim() || null, type: type, sensitivity: oSens.getSelectedKey(),
							mask: oSens.getSelectedKey() === "none" ? (MASK[type] || "full") : oMask.getSelectedKey() },
						next = JSON.parse(JSON.stringify(m));
					next.attributes = (next.attributes || []).filter(function (a) { return a.name !== name; });
					if (oAttr) { next.attributes.splice((m.attributes || []).map(function (a) { return a.name; }).indexOf(name), 0, def); } else { next.attributes.push(def); }
					that._saveDraft(next, oDlg);
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		/* Saves the working model as the repository's draft (a published model gets its next version) and reloads it: the
		   server checks the attributes and says which comparisons they allow. */
		_saveDraft: function (next, oDlg) {
			var that = this;
			sap.ui.require(["repoio/console/util/live"], function (Live) {
				(oDlg || that.getView()).setBusy(true);
				Live.saveModel(next, false).then(function () {
					(oDlg || that.getView()).setBusy(false);
					if (oDlg) { oDlg.close(); }
					that._src = that.getOwnerComponent().getModel("rules").getData();
					var fresh = that._src.models.filter(function (x) { return x.key === next.key; })[0];
					if (fresh) {
						var copy = JSON.parse(JSON.stringify(fresh)), i = that._w.models.map(function (x) { return x.key; }).indexOf(next.key);
						copy.dirty = true;
						if (i > -1) { that._w.models[i] = copy; } else { that._w.models.push(copy); }
					}
					MessageToast.show(that.text("p.mr.attrs.saved"));
					that._refresh();
				}, function (e) {
					(oDlg || that.getView()).setBusy(false);
					MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
				});
			});
		},
		onCreate: function () { this._modelDialog(null); },
		onEditModel: function () { this._modelDialog(this._model()); },
		_modelDialog: function (oModel) {
			var that = this, repos = this.data().getProperty("/repos") || {},
				taken = this._w.models.map(function (m) { return m.repo; }),
				oEn = new Input({ width: "100%", value: oModel ? oModel.en : "", placeholder: this.text("mr.f.nameEnPh") }),
				oAr = new Input({ width: "100%", value: oModel ? oModel.ar : "", placeholder: this.text("mr.f.nameArPh") }),
				oDomain = new Select({ width: "100%", selectedKey: oModel ? oModel.domain : "customers", enabled: !oModel,
					items: (this.data().getProperty("/domains") || []).map(function (d) { return new Item({ key: d.id, text: that.domainName(d) }); }) }),
				oRepo = new Select({ width: "100%", enabled: !oModel, showSecondaryValues: true }),
				oRepoHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				oDesc = new TextArea({ width: "100%", rows: 2, value: oModel ? (this._ar() ? oModel.descAr : oModel.descEn) : "" }),
				repoHint = function () {
					var r = oRepo.getSelectedKey();
					oRepoHint.setText(r ? that.text("mr.f.repoHint", [that._cols({ repo: r }).length]) : that.text(oRepo.getItems().length ? "mr.f.repoAllTaken" : "mr.f.noRepo"));
				},
				fillRepo = function () {
					var d = oDomain.getSelectedKey(), ids = Object.keys(repos).filter(function (k) { return repos[k].domainId === d && (oModel ? k === oModel.repo : taken.indexOf(k) < 0); });
					oRepo.destroyItems();
					ids.forEach(function (k) { oRepo.addItem(new ListItem({ key: k, text: repos[k].name, additionalText: repos[k].model })); });
					oRepo.setSelectedKey(oModel ? oModel.repo : ids[0] || "");
					oRepo.setValueState(ids.length ? "None" : "Warning");
					repoHint();
				};
			oDomain.attachChange(fillRepo);
			oRepo.attachChange(repoHint);
			fillRepo();
			var oDlg = new Dialog({
				title: this.text(oModel ? "mr.editTitle" : "mr.createTitle"), contentWidth: "30rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.f.nameEn"), required: true }), oEn,
					new Label({ text: this.text("mr.f.nameAr"), required: true }), oAr,
					new Label({ text: this.text("mr.f.domain"), required: true }), oDomain,
					new Label({ text: this.text("mr.f.repo"), required: true }), oRepo, oRepoHint,
					new Label({ text: this.text("mr.f.desc") }), oDesc
				] })].concat(oModel ? [] : [new MessageStrip({ text: this.text("mr.f.onePerRepo"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin")]),
				beginButton: new Button({ text: this.text(oModel ? "common.save" : "mr.createBtn"), type: "Emphasized", press: function () {
					var en = oEn.getValue().trim(), ar = oAr.getValue().trim(), bad = false;
					[[oEn, en], [oAr, ar]].forEach(function (x) { x[0].setValueState(x[1] ? "None" : "Error").setValueStateText(that.text("mr.v.required")); bad = bad || !x[1]; });
					var clash = that._w.models.some(function (m) { return m !== oModel && (m.en.toLowerCase() === en.toLowerCase() || m.ar === ar); });
					if (!bad && clash) { oEn.setValueState("Error").setValueStateText(that.text("mr.v.unique")); bad = true; }
					if (!oRepo.getSelectedKey()) { oRepo.setValueState("Error").setValueStateText(that.text("mr.f.noRepoPick")); bad = true; }
					if (bad) { return; }
					var desc = oDesc.getValue().trim();
					if (oModel) {
						oModel.en = en; oModel.ar = ar;
						if (that._ar()) { oModel.descAr = desc; } else { oModel.descEn = desc; }
						oModel.dirty = true; oModel.pending = false;
					} else {
						oModel = that._newModel(en, ar, oDomain.getSelectedKey(), oRepo.getSelectedKey(), desc);
						that._w.models.push(oModel);
that._sel = oModel.key;
						that.viewModel().setProperty("/mr/tab", "attributes");
						MessageToast.show(that.text("mr.t.created", [that._t(oModel)]));
					}
					oDlg.close();
					that.router().navTo("models", { model: oModel.key }, true);
					that._refresh();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		/* A new model starts from the repository's columns: the name and phone comparisons, one blocking rule, the default
		   bands, and source priority for every column. Weights come from the first training run. */
_newModel: function (en, ar, domain, repo, desc) {
			var cat = this._catalogue({ domain: domain });
			if (cat) {
				return { key: repo, en: en, ar: ar, domain: domain, repo: repo, descEn: desc, descAr: desc, status: "draft", version: "1", changed: "", owner: "",
					icon: DOMAIN_ICON[domain], dirty: true, apiId: null, apiStatus: null, attributes: [], required: [],
					comparisons: [],  // the attributes decide them: the server answers once the first one is added
					blocking: (cat.blocking || []).map(function (b) { return { fields: [b] }; }),
					training: { run: "", pairs: 0, stewardPairs: 0, since: 0, gate: { precision: null, recall: null }, eval: {} }, segmentBy: "", segments: [],
					consolidation: { auto: true, autoMerge: 0.95, review: 0.8, learn: false }, requestCheck: { stop: 0.9, review: 0.8, checks: [], staged: false },
survivorship: { priority: ((this._repo(repo) || {}).sourceIds || []).slice(), dqGate: true, stewardLock: true, tieBreak: "recent", backfill: false, groups: [], rules: [] },
					stats: { golden: 0, pairs: [], requests: [] }, impact: {} };
			}
			var cols = this._cols({ repo: repo }), has = function (k) { return cols.some(function (c) { return c.col === k; }); },
				first = FIRST_TOKEN.filter(has)[0], name = ["name_std", "title_std"].filter(has)[0], fields = cols.map(function (c) { return c.col; }),
				r = this._repo(repo) || {};
			return {
				key: repo, en: en, ar: ar, domain: domain, repo: repo, descEn: this._ar() ? "" : desc, descAr: this._ar() ? desc : "",
				status: "draft", version: "1", changed: this._src.now || "2026-11-16", owner: this._me || "", icon: DOMAIN_ICON[domain], dirty: true,
				comparisons: [name && { field: name, method: "jw", levels: [0.95, 0.9], weight: null, on: true },
					has("phones") && { field: "phones", method: "array", weight: null, on: true }].filter(Boolean),
				blocking: first ? [{ fields: [first] }] : [],
				training: { gate: { precision: 0.95, recall: 0.9 }, eval: {} },
				segmentBy: "", segments: [],
				consolidation: { auto: false, autoMerge: 0.95, review: 0.8, learn: true },
				requestCheck: { stop: 0.9, review: 0.8, staged: true, checks: this._src.checkCatalog.map(function (c) {
					return { key: c.key, on: c.key !== "similarOpenCr" && (!c.needs || fields.indexOf(c.needs) > -1), outcome: c.kind === "score" ? "band" : "stop" };
				}) },
				survivorship: { priority: (r.sourceIds || []).slice(), dqGate: true, stewardLock: true, tieBreak: "recent", backfill: false, groups: [],
					rules: cols.filter(function (c) { return !c.derived && KEY_COLS.indexOf(c.col) < 0; }).map(function (c) { return { col: c.col, rule: "sourcePriority" }; }) },
				stats: { golden: r.golden || 0, pairs: [], requests: [] }, impact: {}
			};
		},
		onDeleteModel: function () {
			var that = this, m = this._model();
			MessageBox.confirm(this.text("mr.delConfirm", [this._t(m)]), { actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL], emphasizedAction: MessageBox.Action.DELETE,
				onClose: function (a) {
					if (a !== MessageBox.Action.DELETE) { return; }
					that._w.models.splice(that._w.models.indexOf(m), 1);
					that._sel = that._w.models[0] && that._w.models[0].key;
					MessageToast.show(that.text("mr.t.deleted", [that._t(m)]));
					that.router().navTo("models", { model: that._sel }, true);
					that._refresh();
				} });
		},

		/* ---------- comparisons ---------- */
		onAddCmp: function () { this._cmpDialog(null); },
		onEditCmp: function (oEvent) { this._cmpDialog(oEvent.getSource().getBindingContext("view").getObject()); },
		onDelCmp: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("view").getObject(), m = this._model();
			m.comparisons.splice(m.comparisons.indexOf(o), 1);
			this.onEdit();
		},
		_cmpDialog: function (oCmp) {
			var that = this, m = this._model(), M = this._src.methods, F = {},
				used = m.comparisons.filter(function (c) { return c !== oCmp; }).map(function (c) { return c.field; }),
				fieldKeys = this._cols(m).map(function (c) { return c.col; }).filter(function (k) { return FIRST_TOKEN.indexOf(k) < 0 && used.indexOf(k) < 0; });
			this._cols(m).forEach(function (c) { F[c.col] = c; });
			if (!fieldKeys.length) { MessageToast.show(this.text("mr.cmp.allUsed")); return; }
			var oField = new Select({ width: "100%", selectedKey: oCmp ? oCmp.field : fieldKeys[0], showSecondaryValues: true,
					items: fieldKeys.map(function (k) { return new ListItem({ key: k, text: that._colText(F[k]), additionalText: k }); }) }),
				oMethod = new Select({ width: "100%" }),
				oLevels = new Input({ width: "100%", textDirection: "LTR" }),
				oLvLabel = new Label({ text: this.text("mr.cmp.levelsIn") }),
				oHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				oMHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				syncLv = function (bKeep) {
					var k = oMethod.getSelectedKey(), show = !!M[k].levels;
					// What the method compares, so the steward can pick between "any value in common" and the detailed levels
					oMHint.setText(that.text("mr.md." + k));
					oLevels.setVisible(show); oLvLabel.setVisible(show);
					if (show) { oLevels.setValue(((bKeep && oCmp && oCmp.method === k && oCmp.levels) || DEFAULT_LEVELS[k]).join(", ")); }
					oLvLabel.setText(that.text(k === "lev" ? "mr.cmp.levelsLev" : "mr.cmp.levelsIn"));
				},
				sync = function (bKeep) {
					var f = F[oField.getSelectedKey()], kinds = Object.keys(M).filter(function (x) { return M[x].kinds.indexOf(f.kind) > -1; }),
						cur = bKeep && oCmp ? oCmp.method : oMethod.getSelectedKey();
					oMethod.destroyItems();
					kinds.forEach(function (x) { oMethod.addItem(new Item({ key: x, text: that._t(M[x]) + " · " + M[x].splink })); });
					oMethod.setSelectedKey(kinds.indexOf(cur) > -1 ? cur : kinds[0]);
					oHint.setText(that._ar() ? f.hintAr || "" : f.hintEn || "");
					syncLv(bKeep);
				};
			oField.attachChange(function () { sync(false); });
			oMethod.attachChange(function () { syncLv(false); });
			sync(true);
			var oDlg = new Dialog({
				title: this.text(oCmp ? "mr.cmp.editTitle" : "mr.cmp.addTitle", [this._t(m)]), contentWidth: "30rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.cmp.field"), required: true }), oField, oHint,
					new Label({ text: this.text("mr.cmp.method"), required: true }), oMethod, oMHint,
					oLvLabel, oLevels
				] }), new MessageStrip({ text: this.text("mr.cmp.retrain"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin")],
				beginButton: new Button({ text: this.text("common.save"), type: "Emphasized", press: function () {
					var k = oMethod.getSelectedKey(), lv = null;
					if (M[k].levels) {
						lv = oLevels.getValue().split(/[,،\s]+/).filter(Boolean).map(Number);
						var ok = lv.length && lv.every(function (v) { return k === "lev" ? v >= 0 && v === Math.round(v) : v > 0 && v < 1; });
						if (!ok) { oLevels.setValueState("Error").setValueStateText(that.text(k === "lev" ? "mr.v.levelsLev" : "mr.v.levels")); return; }
						lv.sort(function (a, b) { return k === "lev" ? a - b : b - a; });
					}
					var o = oCmp || { on: true };
					if (!oCmp || oCmp.field !== oField.getSelectedKey() || oCmp.method !== k) { o.weight = null; } // learned at the next training run
					o.field = oField.getSelectedKey(); o.method = k; o.levels = lv;
					if (!oCmp) { m.comparisons.push(o); }
					oDlg.close();
					that.onEdit();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},

		/* ---------- blocking rules: which pairs Splink scores at all ---------- */
		onAddBlk: function () {
			var that = this, m = this._model(),
				oFields = new MultiComboBox({ width: "100%", showSecondaryValues: true,
					items: this._cols(m).map(function (c) { return new ListItem({ key: c.col, text: that._colText(c), additionalText: c.col }); }) });
			var oDlg = new Dialog({
				title: this.text("mr.blk.addTitle", [this._t(m)]), contentWidth: "28rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.blk.fields"), required: true }), oFields,
					new Text({ text: this.text("mr.blk.fieldsHint") }).addStyleClass("repoioUmMuted")
				] })],
				beginButton: new Button({ text: this.text("mr.blk.add"), type: "Emphasized", press: function () {
					var a = oFields.getSelectedKeys();
					if (!a.length) { oFields.setValueState("Error").setValueStateText(that.text("mr.v.blk")); return; }
					m.blocking.push({ fields: a });
					oDlg.close();
					that.onEdit();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		onDelBlk: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("view").getObject(), m = this._model();
			m.blocking.splice(m.blocking.indexOf(o), 1);
			this.onEdit();
		},

		/* ---------- draft ---------- */
		onDiscard: function () {
			this._reset();
			MessageToast.show(this.text("mr.t.discarded"));
			this.router().navTo("models", { model: this._sel }, true);
			this._refresh();
		},
		_problem: function (m) {
			var c = m.consolidation;
			if (!(m.attributes || []).some(function (a) { return a.type === "name"; })) { return ["attributes", "p.mr.v.noName"]; }
			if (!m.comparisons.some(function (x) { return x.on; }) || !m.blocking.length) { return ["match", "mr.v.submit"]; }
			if (c.review >= c.autoMerge) { return ["consolidate", "mr.v.bandsSubmit"]; }
			return null;
		},
		onSubmit: function () {
			var that = this, changed = this._w.models.filter(function (m) { return m.dirty; }),
				bad = changed.filter(function (m) { return that._problem(m); })[0];
			if (bad) {
				var p = this._problem(bad);
				this._sel = bad.key;
				this.router().navTo("models", { model: bad.key }, true);
				this.viewModel().setProperty("/mr/tab", p[0]);
				this._refresh();
				MessageBox.error(this.text(p[1], [this._t(bad)]));
				return;
			}
// Publish through the API: the model is validated, versioned and assigned to its repository; the mastering job then
			// merges the domain's raw records with it (openspec/changes/model-driven-mastering)
			sap.ui.require(["repoio/console/util/live"], function (Live) {
				that.getView().setBusy(true);
				changed.reduce(function (p, m) { return p.then(function () { return Live.saveModel(m, true); }); }, Promise.resolve()).then(function () {
					that.getView().setBusy(false);
					that._src = that.getOwnerComponent().getModel("rules").getData();
					that._reset();
					MessageToast.show(that.text("p.mr.published", [changed.length]));
					that._refresh();
				}, function (e) {
					that.getView().setBusy(false);
					MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
				});
			});
		}
	}));
});
