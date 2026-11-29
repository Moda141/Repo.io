sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains",
	"sap/m/Dialog",
	"sap/m/Table",
	"sap/m/Column",
	"sap/m/ColumnListItem",
	"sap/m/Text",
	"sap/m/Button"
], function (BaseController, JSONModel, api, Domains, Dialog, Table, Column, ColumnListItem, Text, Button) {
	"use strict";
	var SOURCES = { customer: ["c4c", "excel"] };
	return BaseController.extend("repoio.console.controller.JobRuns", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ batches: [], domains: [], up: {} }), "jr");
			this.router().getRoute("jobs").attachPatternMatched(this.onRefresh, this);
		},
		_m: function () { return this.getView().getModel("jr"); },
		onRefresh: function () {
			var that = this, m = this._m();
			m.setProperty("/domains", api.DOMAINS.map(function (d) { return { key: d, text: that.text("nav." + Domains.navKey(d)) }; }));
			m.setProperty("/busy", true);
			api.get("ingest/v1/batches").then(function (list) {
				m.setProperty("/batches", (list || []).map(function (b) {
					return Object.assign({}, b, { at: (b.submitted_at || "").replace("T", " ").slice(0, 16), file: b.file_name || b.channel,
						domainText: that.text("nav." + Domains.navKey(b.domain)), statusText: that.text("p.jobs.st." + b.status) });
				}));
				m.setProperty("/error", "");
			}).catch(function (e) {
				m.setProperty("/batches", []);
				m.setProperty("/error", e.status === 403 ? that.text("p.jobs.forbidden") : api.message(e, that.lang() === "ar"));
			}).finally(function () { m.setProperty("/busy", false); });
		},
		onUploadOpen: function () {
			this._m().setProperty("/up", { domain: "customer", source: "c4c", error: "", result: "", busy: false, sources: [] });
			this.onUpDomain();
			this._file = null;
			this.byId("upFile").clear();
			this.byId("upDlg").open();
		},
		onUpDomain: function () {
			var that = this, m = this._m(), d = m.getProperty("/up/domain"), list = SOURCES[d] || ["excel"];
			m.setProperty("/up/sources", list.map(function (s) { return { key: s, text: that.text("p.jobs.src." + s) }; }));
			m.setProperty("/up/source", list[0]);
		},
		onUpFile: function (oEvent) { this._file = (oEvent.getParameter("files") || [])[0] || null; },
		onUpClose: function () { this.byId("upDlg").close(); this.onRefresh(); },
		onUpload: function () {
			var that = this, m = this._m(), up = m.getProperty("/up");
			if (!this._file) { m.setProperty("/up/error", this.text("p.jobs.noFile")); return; }
			var fd = new FormData();
			fd.append("file", this._file, this._file.name);
			m.setProperty("/up/busy", true);
			m.setProperty("/up/error", "");
			m.setProperty("/up/result", "");
			api.post("ingest/v1/" + up.domain + "/files?source=" + up.source, fd).then(function (r) {
				var b = r.body;
				m.setProperty("/up/result", that.text("p.jobs.result", [b.totalRows, b.accounts, b.rejectedRows]));
			}).catch(function (e) { m.setProperty("/up/error", api.message(e, that.lang() === "ar")); })
				.finally(function () { m.setProperty("/up/busy", false); });
		},
		onTemplate: function () {
			var that = this, d = this._m().getProperty("/up/domain");
			api.get("ingest/v1/" + d + "/template").then(function (t) {
				var blob = new Blob(["﻿" + t.columns.join(",") + "\n"], { type: "text/csv;charset=utf-8" }),
					a = document.createElement("a");
				a.href = URL.createObjectURL(blob);
				a.download = "repoio-" + d + "-template.csv";
				document.body.appendChild(a); a.click(); a.remove();
				setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
			}).catch(function (e) { that._m().setProperty("/up/error", api.message(e, that.lang() === "ar")); });
		},
		onErrors: function (oEvent) {
			var that = this, b = oEvent.getSource().getBindingContext("jr").getObject(), ar = this.lang() === "ar";
			if (!b.rejected_rows) { return; }
			api.get("ingest/v1/batches/" + b.id + "/errors").then(function (rows) {
				var oT = new Table({ columns: ["p.jobs.line", "p.jobs.sourceId", "p.rec.ch.field", "p.jobs.message"].map(function (k) { return new Column({ header: new Text({ text: that.text(k) }) }); }) });
				rows.forEach(function (r) {
					oT.addItem(new ColumnListItem({ cells: [new Text({ text: String(r.line) }), new Text({ text: r.sourceId || "—" }), new Text({ text: r.field || "—" }),
						new Text({ text: ar && r.messageAr ? r.messageAr : r.message })] }));
				});
				var oDlg = new Dialog({ title: that.text("p.jobs.errorsTitle", [b.file]), contentWidth: "48rem", content: [oT],
					endButton: new Button({ text: that.text("p.close"), press: function () { oDlg.close(); } }), afterClose: function () { oDlg.destroy(); } });
				that.getView().addDependent(oDlg);
				oDlg.open();
			});
		}
	});
});
