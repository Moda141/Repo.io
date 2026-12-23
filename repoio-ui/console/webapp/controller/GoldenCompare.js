/* Golden records: two or three compared attribute by attribute. Mixed into GoldenRecords.controller.js (CLAUDE.md rule 18), so
   `this` is the page's controller. Comparing changes nothing: possible duplicates are decided in Match detection. */
sap.ui.define([
	"sap/m/Dialog", "sap/m/Button", "sap/m/CheckBox", "sap/m/Table", "sap/m/Column", "sap/m/ColumnListItem", "sap/m/Text", "sap/m/VBox", "sap/m/ObjectStatus",
	"sap/m/MessageStrip", "sap/m/MessageBox", "repoio/console/util/live", "repoio/console/util/api", "repoio/console/util/sensitive"
], function (Dialog, Button, CheckBox, Table, Column, ColumnListItem, Text, VBox, ObjectStatus, MessageStrip, MessageBox, Live, api, Sens) {
	"use strict";

	return {
		/* The list holds a few columns of each record: the whole records are read first */
		onCompare: function () {
			var that = this, vm = this.viewModel(), ids = vm.getProperty("/gr/selIds").slice(0, 3), domain = api.domainOfRoute(vm.getProperty("/gr/domain"));
			this.getView().setBusy(true);
			Promise.all(ids.map(function (id) { return Live.record(domain, id); })).then(function (recs) {
				that.getView().setBusy(false);
				that._compare(recs);
			}, function (e) {
				that.getView().setBusy(false);
				MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
			});
		},
		_compare: function (recs) {
			var that = this, K = this._kind(), sens = this._sens(), details = this.getOwnerComponent().getModel("golden").getProperty("/repos/" + this.viewModel().getProperty("/gr/repo") + "/details"),
				vals = recs.map(function (r) { return ((details[r.id] || {}).prov || []).reduce(function (o, p) { o[p.col] = Sens.view(p.col, p.value, sens).text; return o; }, {}); }),
				rows = (this.getOwnerComponent().getModel("rules").getProperty("/repoColumns/" + this.viewModel().getProperty("/gr/repo")) || []).map(function (c) {
					var vs = vals.map(function (v) { return v[c.col] === undefined || v[c.col] === null ? "" : String(v[c.col]); });
					return { col: c, vals: vs, any: vs.some(Boolean), same: vs.every(function (x) { return x === vs[0]; }) };
				}).filter(function (x) { return x.any; }),
				diff = rows.filter(function (x) { return !x.same; }).length,
				tbl = new Table({ fixedLayout: false, sticky: ["ColumnHeaders"], columns: [new Column({ header: new Text({ text: this.text("gr.cmp.attr") }) })].concat(recs.map(function (r) {
					return new Column({ header: new VBox({ renderType: "Bare", items: [new Text({ text: that._ar() ? r.name : (r.nameEn || r.name) }).addStyleClass("repoioGrName"), new Text({ text: r.id, textDirection: "LTR" }).addStyleClass("repoioUmMuted")] }) });
				})), items: rows.map(function (x) {
					return new ColumnListItem({ highlight: x.same ? "None" : "Warning", cells: [new Text({ text: that._t(x.col) })].concat(x.vals.map(function (v) {
						return new ObjectStatus({ text: v || "\u2014", state: x.same ? "None" : "Warning", textDirection: K.record.ltr.indexOf(x.col.col) > -1 ? "LTR" : "Inherit" });
					})) }).data("same", x.same);
				}) }).addStyleClass("repoioDenseTable"),
				dlg = new Dialog({ title: this.text("gr.cmp.title", [recs.length]), contentWidth: "56rem", contentHeight: "70%", resizable: true, draggable: true,
					content: [new MessageStrip({ text: this.text("gr.cmp.note", [diff, rows.length]), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin"),
						new CheckBox({ text: this.text("gr.cmp.only"), enabled: diff > 0 && diff < rows.length, select: function (e) {
							var on = e.getParameter("selected");
							tbl.getItems().forEach(function (it) { it.setVisible(!on || !it.data("same")); });
						} }).addStyleClass("sapUiTinyMarginBegin"), tbl],
					endButton: new Button({ text: this.text("common.close"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
		}
	};
});
