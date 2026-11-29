sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains",
	"sap/m/Panel",
	"sap/m/Label",
	"sap/m/Input",
	"sap/m/Button",
	"sap/m/Table",
	"sap/m/Column",
	"sap/m/ColumnListItem",
	"sap/m/Text",
	"sap/m/Toolbar",
	"sap/m/ToolbarSpacer",
	"sap/m/Title",
	"sap/m/MessageToast",
	"sap/ui/layout/form/SimpleForm",
	"sap/ui/core/Title"
], function (BaseController, JSONModel, api, Domains, Panel, Label, Input, Button, Table, Column, ColumnListItem, Text, Toolbar,
	ToolbarSpacer, MTitle, MessageToast, SimpleForm, CoreTitle) {
	"use strict";
	var MASK = "•";
	/* The form edits a plain object (rf>/values) shaped like the domain schema; the API validates it. For a Change only
	   the fields that differ from the golden record are sent; masked values are never prefilled. */
	return BaseController.extend("repoio.console.controller.RequestForm", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ values: {} }), "rf");
			this.router().getRoute("newRequest").attachPatternMatched(this._matched, this);
		},
		_m: function () { return this.getView().getModel("rf"); },
		_label: function (k) { var key = "p.f." + k, b = this.getOwnerComponent().bundle; return b.hasText(key) ? b.getText(key) : k; },
		_matched: function (oEvent) {
			var that = this, a = oEvent.getParameter("arguments"), q = a["?query"] || {}, d = api.domainOfRoute(a.id), m = this._m(),
				type = ["Create", "Change", "Deactivate"].indexOf(q.type) > -1 ? q.type : "Create";
			this._domain = d; this._type = type; this._masterId = q.masterId || null; this._base = {};
			m.setData({ busy: true, type: type, values: {}, repositories: [], repository: "", priority: "Medium", reason: "", error: "", note: "",
				title: this.text("p.rf.title." + type, [this.text("nav." + Domains.navKey(d))]),
				subtitle: this._masterId ? this._masterId : this.text("p.rf.subtitle"),
				reasonLabel: this.text(type === "Deactivate" ? "p.rf.reasonDeactivate" : "p.rf.reason"), missing: 0, requiredText: "" });
			this.byId("rfFields").destroyItems();
			this._inputs = [];
			var pSchema = api.get("api/v1/schemas/" + d, { resolved: true }),
				pRepos = api.get("api/v1/repositories", { domain: d }),
				pRecord = this._masterId ? api.get("api/v1/goldenRecords/" + d + "/" + encodeURIComponent(this._masterId)).catch(function (e) { return { error: e }; }) : Promise.resolve(null);
			Promise.all([pSchema, pRepos, pRecord]).then(function (r) {
				var repos = (r[1] || []).filter(function (x) { return x.status === "active"; }).map(function (x) {
					return { name: x.name, label: (that.lang() === "ar" ? x.displayNameAr : x.displayName) || x.name };
				});
				m.setProperty("/repositories", repos);
				m.setProperty("/repository", repos.length ? repos[0].name : "");
				if (r[2] && r[2].record) {
					that._base = JSON.parse(JSON.stringify(r[2].record));
					m.setProperty("/values", that._prefill(r[2].record));
					if (r[2].record.masked) { m.setProperty("/note", that.text("p.rf.maskedNote")); }
				} else if (r[2] && r[2].error) {
					m.setProperty("/note", that.text("p.rf.noBase"));
				}
				that._schema = r[0];
				that._build(r[0]);
				that._count();
			}).catch(function (e) { m.setProperty("/error", api.message(e, that.lang() === "ar")); })
				.finally(function () { m.setProperty("/busy", false); });
		},
		_prefill: function (rec) {
			var out = {};
			var clean = function (v) {
				if (typeof v === "string") { return v.indexOf(MASK) > -1 ? "" : v; }
				if (Array.isArray(v)) { return v.map(clean); }
				if (v && typeof v === "object") { var o = {}; Object.keys(v).forEach(function (k) { o[k] = clean(v[k]); }); return o; }
				return v;
			};
			Object.keys(rec).forEach(function (k) { out[k] = clean(rec[k]); });
			return out;
		},
		_props: function (schema) {
			var p = schema.properties || {};
			return Object.keys(p).filter(function (k) { return !p[k].readOnly; }).map(function (k) { return { key: k, def: p[k] }; });
		},
		_build: function (schema) {
			var that = this, oBox = this.byId("rfFields"), req = schema.required || [], m = this._m(),
				scalars = [], groups = [];
			this._props(schema).forEach(function (p) {
				if (p.def.type === "object" || (p.def.type === "array" && p.def.items && p.def.items.type === "object")) { groups.push(p); } else { scalars.push(p); }
			});
			var oForm = new SimpleForm({ editable: true, layout: "ColumnLayout", columnsM: 2, columnsL: 2, columnsXL: 3 });
			oForm.addContent(new CoreTitle({ text: this.text("p.rec.details") }));
			scalars.forEach(function (p) { that._field(oForm, "/values/" + p.key, p.key, p.def, req.indexOf(p.key) > -1); });
			oBox.addItem(oForm);
			groups.forEach(function (p) {
				if (p.def.type === "object") {
					if (!m.getProperty("/values/" + p.key)) { m.setProperty("/values/" + p.key, {}); }
					var f = new SimpleForm({ editable: true, layout: "ColumnLayout", columnsM: 2, columnsL: 2, columnsXL: 3 });
					f.addContent(new CoreTitle({ text: that._label(p.key) }));
					Object.keys(p.def.properties || {}).forEach(function (c) {
						that._field(f, "/values/" + p.key + "/" + c, c, p.def.properties[c], (p.def.required || []).indexOf(c) > -1);
					});
					oBox.addItem(f);
				} else {
					oBox.addItem(that._rows(p, req.indexOf(p.key) > -1));
				}
			});
		},
		_field: function (oForm, path, key, def, required) {
			var that = this, isList = def.type === "array",
				oInput = new Input({
					value: isList ? { path: "rf>" + path, formatter: function (v) { return (v || []).join(", "); } } : "{rf>" + path + "}",
					maxLength: def.maxLength || 0, placeholder: def.description ? "" : "",
					textDirection: /phone|mobile|whatsapp|email|Id$|isbn|ean|tax|iban|code/i.test(key) ? "LTR" : "Inherit",
					change: function (e) {
						if (isList) { that._m().setProperty(path, e.getParameter("value").split(",").map(function (s) { return s.trim(); }).filter(Boolean)); }
						e.getSource().setValueState("None");
						that._count();
					}
				});
			oInput.data("path", path.replace(/^\/values\//, "$.").replace(/\//g, "."));
			(this._inputs = this._inputs || []).push(oInput);
			oForm.addContent(new Label({ text: this._label(key) + (isList ? " (" + this.text("p.rf.commaList") + ")" : ""), required: required }));
			oForm.addContent(oInput);
		},
		_rows: function (p, required) {
			var that = this, m = this._m(), itemProps = p.def.items.properties || {}, cols = Object.keys(itemProps), path = "/values/" + p.key;
			if (!Array.isArray(m.getProperty(path))) { m.setProperty(path, []); }
			var oT = new Table({
				headerToolbar: new Toolbar({ content: [new MTitle({ text: this._label(p.key) + (required ? " *" : "") }), new ToolbarSpacer(),
					new Button({ icon: "sap-icon://add", text: this.text("p.rf.addRow"), type: "Transparent", press: function () {
						var rows = m.getProperty(path) || [], blank = {};
						cols.forEach(function (c) { blank[c] = ""; });
						m.setProperty(path, rows.concat([blank]));
						that._count();
					} })] }),
				noDataText: this.text("p.rf.noRows"),
				columns: cols.map(function (c) { return new Column({ header: new Label({ text: that._label(c), required: (p.def.items.required || []).indexOf(c) > -1 }) }); })
					.concat([new Column({ width: "3rem" })])
			});
			oT.bindItems({ path: "rf>" + path, factory: function (sId, oCtx) {
				return new ColumnListItem(sId, { cells: cols.map(function (c) {
					return new Input({ value: "{rf>" + c + "}", maxLength: itemProps[c].maxLength || 0, textDirection: "LTR", change: that._count.bind(that) });
				}).concat([new Button({ icon: "sap-icon://delete", type: "Transparent", tooltip: that.text("p.rf.removeRow"), press: function () {
					var i = parseInt(oCtx.getPath().split("/").pop(), 10), rows = m.getProperty(path).slice();
					rows.splice(i, 1); m.setProperty(path, rows); that._count();
				} })]) });
			} });
			oT.addStyleClass("sapUiMediumMarginTop");
			return oT;
		},
		/* Payload: Create sends every filled field; Change only what differs from the golden record. */
		_payload: function () {
			var v = JSON.parse(JSON.stringify(this._m().getProperty("/values") || {})), base = this._base || {}, out = {};
			var empty = function (x) {
				if (x === null || x === undefined || x === "") { return true; }
				if (Array.isArray(x)) { return x.length === 0; }
				if (typeof x === "object") { return Object.keys(x).every(function (k) { return empty(x[k]); }); }
				return false;
			};
			var prune = function (x) {
				if (Array.isArray(x)) { return x.map(prune).filter(function (e) { return !empty(e); }); }
				if (x && typeof x === "object") { var o = {}; Object.keys(x).forEach(function (k) { if (!empty(x[k])) { o[k] = prune(x[k]); } }); return o; }
				return typeof x === "string" ? x.trim() : x;
			};
			var props = this._props(this._schema || {}).map(function (p) { return p.key; });
			props.forEach(function (k) {
				var nv = prune(v[k]);
				if (this._type === "Create") { if (!empty(nv)) { out[k] = nv; } return; }
				var ov = base[k];
				if (k === "address" && nv && typeof nv === "object") {
					var changed = {};
					Object.keys(nv).forEach(function (c) { if (nv[c] !== ((ov || {})[c] || undefined)) { changed[c] = nv[c]; } });
					if (Object.keys(changed).length) { out[k] = Object.assign({}, prune(ov || {}), changed); Object.keys(out[k]).forEach(function (c) { if (String(out[k][c]).indexOf(MASK) > -1) { delete out[k][c]; } }); }
					return;
				}
				if (!empty(nv) && JSON.stringify(nv) !== JSON.stringify(prune(ov))) { out[k] = nv; }
			}, this);
			return out;
		},
		_count: function () {
			var s = this._schema, m = this._m();
			if (!s) { return; }
			var v = m.getProperty("/values") || {}, req = s.required || [], missing = req.filter(function (k) {
				var x = v[k]; return x === undefined || x === null || x === "" || (Array.isArray(x) && !x.length);
			}).length;
			m.setProperty("/missing", this._type === "Create" ? missing : 0);
			m.setProperty("/requiredText", this._type === "Create" ? this.text("p.rf.required", [req.length - missing, req.length]) : this.text("p.rf.changedOnly"));
		},
		_showErrors: function (errors) {
			var byPath = {};
			(errors || []).forEach(function (e) { byPath[e.path] = e; });
			var ar = this.lang() === "ar";
			(this._inputs || []).forEach(function (i) {
				if (i.bIsDestroyed) { return; }
				var e = byPath[i.data("path")];
				i.setValueState(e ? "Error" : "None");
				i.setValueStateText(e ? (ar ? e.messageAr : e.message) : "");
			});
		},
		onCheck: function () {
			var that = this, m = this._m();
			api.post("api/v1/entities/" + this._domain + "/validate?partial=" + (this._type !== "Create"), this._payload()).then(function (r) {
				that._showErrors(r.body.errors);
				m.setProperty("/error", r.body.valid ? "" : that.text("p.rf.hasErrors", [r.body.errors.length]));
				if (r.body.valid) { MessageToast.show(that.text("p.rf.valid")); }
			}).catch(function (e) { m.setProperty("/error", api.message(e, that.lang() === "ar")); });
		},
		_create: function () {
			var m = this._m(), body = { type: this._type, repository: m.getProperty("/repository"), priority: m.getProperty("/priority"),
				payload: this._type === "Deactivate" ? {} : this._payload(), reason: m.getProperty("/reason") || null };
			if (this._masterId) { body.masterId = this._masterId; }
			return api.post("api/v1/changeRequests", body);
		},
		_fail: function (e) {
			this._showErrors(e.errors);
			this._m().setProperty("/error", api.message(e, this.lang() === "ar"));
		},
		onSave: function () {
			var that = this;
			this._m().setProperty("/busy", true);
			this._create().then(function (r) {
				MessageToast.show(that.text("p.rf.saved", [r.body.crNumber]));
				that.router().navTo("request", { id: r.body.id });
			}).catch(this._fail.bind(this)).finally(function () { that._m().setProperty("/busy", false); });
		},
		onSubmit: function () {
			var that = this;
			this._m().setProperty("/busy", true);
			this._create().then(function (r) {
				return api.post("api/v1/changeRequests/" + r.body.id + "/submit", {}, api.ifMatch(r.body.version)).then(function () {
					MessageToast.show(that.text("p.rf.submitted", [r.body.crNumber]));
					that.router().navTo("request", { id: r.body.id });
				});
			}).catch(this._fail.bind(this)).finally(function () { that._m().setProperty("/busy", false); });
		},
		onCancel: function () { window.history.back(); }
	});
});
