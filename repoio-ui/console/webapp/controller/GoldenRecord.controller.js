sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains",
	"sap/m/Label",
	"sap/m/Text",
	"sap/m/Title",
	"sap/m/Table",
	"sap/m/Column",
	"sap/m/ColumnListItem",
	"sap/ui/core/Title"
], function (BaseController, JSONModel, api, Domains, Label, Text, MTitle, Table, Column, ColumnListItem, CoreTitle) {
	"use strict";
	var SKIP = { masterId: 1, sourceKeys: 1, qualityScore: 1, status: 1, ruleVersion: 1, modelVersion: 1, version: 1, createdAt: 1, changedAt: 1, masked: 1 };
	return BaseController.extend("repoio.console.controller.GoldenRecord", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ sources: [], changes: [] }), "gr");
			this.router().getRoute("goldenRecord").attachPatternMatched(this._matched, this);
		},
		_m: function () { return this.getView().getModel("gr"); },
		_label: function (k) { var key = "p.f." + k, b = this.getOwnerComponent().bundle; return b.hasText(key) ? b.getText(key) : k; },
		_matched: function (oEvent) {
			var a = oEvent.getParameter("arguments"), d = api.domainOfRoute(a.repo), m = this._m(), that = this;
			this._domain = d; this._id = a.id;
			m.setData({ busy: true, loaded: false, icon: Domains.icon(d), name: a.id, subtitle: a.id, sources: [], changes: [], error: "" });
			this.byId("grForm").destroyContent();
			this.byId("grTables").destroyItems();
			this.byId("grTabs").setSelectedKey("details");
			api.get("api/v1/goldenRecords/" + d + "/" + encodeURIComponent(a.id)).then(function (r) {
				that._show(r);
			}).catch(function (e) {
				m.setProperty("/error", e.status === 404 ? that.text("p.rec.notFound") : e.code === "golden_store_unavailable" ? that.text("p.gr.noStore") : api.message(e, that.lang() === "ar"));
			}).finally(function () { m.setProperty("/busy", false); });
		},
		_show: function (r) {
			var that = this, m = this._m(), x = r.record, d = this._domain, name = Domains.nameField(d), q = x.qualityScore,
				oForm = this.byId("grForm"), oTables = this.byId("grTables");
			this._record = x;
			m.setProperty("/loaded", true);
			m.setProperty("/name", x[name] || x.masterId);
			m.setProperty("/subtitle", x.masterId + (x[name + "En"] ? " · " + x[name + "En"] : ""));
			m.setProperty("/status", x.status);
			m.setProperty("/statusText", this.text("p.gr." + (x.status === "Active" ? "active" : "deactivated")));
			m.setProperty("/statusState", x.status === "Active" ? "Success" : "Warning");
			m.setProperty("/quality", q === null || q === undefined ? "—" : Math.round(q * 100));
			m.setProperty("/qualityState", q >= 0.8 ? "Success" : q >= 0.6 ? "Warning" : "Error");
			m.setProperty("/masked", !!x.masked);
			m.setProperty("/maskedText", this.text("p.rec.masked"));
			var addField = function (k, v) {
				oForm.addContent(new Label({ text: that._label(k) }));
				oForm.addContent(new Text({ text: v === null || v === undefined || v === "" ? "—" : String(v), wrapping: true }));
			};
			oForm.addContent(new CoreTitle({ text: this.text("p.rec.identity") }));
			Object.keys(x).forEach(function (k) {
				var v = x[k];
				if (SKIP[k] || k === "address" || Array.isArray(v)) { return; }
				addField(k, v);
			});
			if (x.address) {
				oForm.addContent(new CoreTitle({ text: this._label("address") }));
				Object.keys(x.address).forEach(function (k) { addField(k, x.address[k]); });
			}
			oForm.addContent(new CoreTitle({ text: this.text("p.rec.system") }));
			addField("ruleVersion", x.ruleVersion);
			addField("modelVersion", x.modelVersion);
			addField("version", x.version);
			addField("createdAt", (x.createdAt || "").slice(0, 16));
			addField("changedAt", (x.changedAt || "").slice(0, 16));
			// Repeating groups (sales areas, banks) and lists (final stages, author IDs): one table each
			Object.keys(x).forEach(function (k) {
				var v = x[k];
				if (!Array.isArray(v) || SKIP[k]) { return; }
				var rows = v.map(function (e) { return typeof e === "object" && e !== null ? e : { value: e }; }),
					cols = rows.reduce(function (acc, e) { Object.keys(e).forEach(function (c) { if (acc.indexOf(c) < 0) { acc.push(c); } }); return acc; }, []),
					oT = new Table({ headerText: that._label(k), noDataText: "—", columns: cols.map(function (c) { return new Column({ header: new Text({ text: c === "value" ? that._label(k) : that._label(c) }) }); }) });
				rows.forEach(function (e) { oT.addItem(new ColumnListItem({ cells: cols.map(function (c) { return new Text({ text: e[c] === null || e[c] === undefined ? "—" : String(e[c]) }); }) })); });
				oT.addStyleClass("sapUiMediumMarginTop");
				oTables.addItem(oT);
			});
			m.setProperty("/sources", (r.sources || []).map(function (s) {
				return { sourceKey: s.sourceKey, name: s[name] || "—", method: s.method ? that.text("p.rec.method." + s.method) : "—",
					quality: s.qualityScore === null || s.qualityScore === undefined ? "—" : Math.round(s.qualityScore * 100),
					dq: (s.dqFailures || []).join(", ") || that.text("p.rec.dqOk"), receivedAt: (s.receivedAt || "").slice(0, 16) };
			}));
			m.setProperty("/changes", (r.changes || []).map(function (c) {
				return { at: (c.changedAt || "").slice(0, 16), fieldLabel: that._label(c.field), oldValue: c.oldValue === null ? "—" : c.oldValue,
					newValue: c.newValue === null ? "—" : c.newValue, sourceKey: c.sourceKey || "—" };
			}));
		},
		onChange: function () { this.router().navTo("newRequest", { id: this._domain, "?query": { type: "Change", masterId: this._id } }); },
		onDeactivate: function () { this.router().navTo("newRequest", { id: this._domain, "?query": { type: "Deactivate", masterId: this._id } }); }
	});
});
