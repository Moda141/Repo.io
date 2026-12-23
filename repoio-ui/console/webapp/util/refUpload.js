sap.ui.define([
	"sap/ui/model/json/JSONModel", "sap/m/Dialog", "sap/m/Button", "sap/m/VBox", "sap/m/HBox", "sap/m/Link", "sap/m/Text", "sap/m/MessageStrip", "sap/m/MessageToast",
	"sap/m/Table", "sap/m/Column", "sap/m/ColumnListItem", "sap/m/ObjectStatus", "sap/ui/unified/FileUploader", "repoio/console/util/refApi"
], function (JSONModel, Dialog, Button, VBox, HBox, Link, Text, MessageStrip, MessageToast, Table, Column, ColumnListItem, ObjectStatus, FileUploader, Ref) {
	"use strict";

	var STATE = { "new": "Success", changed: "Information", rejected: "Error" }, SHOWN = 500;

	/* Upload a list's Excel file (ADR-0017 §1a): the server checks every row and nothing changes; the accepted rows are then
	   sent as one batch for the list's owner. */
	return {
		open: function (ctl, l, done) {
			var T = ctl.text.bind(ctl), ar = ctl.lang() === "ar", file = null,
				m = new JSONModel({ rows: [], ready: false, summary: "", error: l.open ? T("rd.up.waiting") : "", busy: false, blocked: !!l.open });
			var show = function (r) {
				m.setProperty("/summary", T("rd.up.summary", [r.added, r.changed, r.unchanged, r.rejected]));
				m.setProperty("/ready", r.added + r.changed > 0);
				m.setProperty("/checked", true);
				m.setProperty("/rows", r.rows.filter(function (x) { return x.status !== "unchanged"; }).slice(0, SHOWN).map(function (x) {
					return { row: x.line, code: x.code, name: x.value ? (ar ? x.value.nameAr : x.value.nameEn) : "", parent: ((x.value || {}).parents || []).join(";"),
						result: T("rd.up." + x.status), state: STATE[x.status], reason: x.errors.map(function (e) { return ar ? e.messageAr : e.message; }).join(" ") };
				}));
			};
			var send = function (commit) {
				m.setProperty("/busy", true); m.setProperty("/error", "");
				return Ref.upload(l.code, file, commit).then(function (r) { m.setProperty("/busy", false); return r; }, function (e) {
					m.setProperty("/busy", false); m.setProperty("/ready", false);
					m.setProperty("/error", (e && e.detail) || T("rd.err.file"));
				});
			};
			var text = function (p, dir) { return new Text({ text: "{u>" + p + "}", textDirection: dir || "Inherit" }); }, col = function (key, w) { return new Column({ width: w, header: new Text({ text: T(key) }) }); };
			var dlg = new Dialog({ title: T("rd.up.title", [ar ? l.ar : l.en]), contentWidth: "60rem", busy: "{u>/busy}", busyIndicatorDelay: 0, resizable: true, content: [new VBox({ items: [
				new MessageStrip({ text: T("rd.up.hint"), type: "Information", showIcon: true }),
				new HBox({ alignItems: "Center", wrap: "Wrap", items: [
					new FileUploader({ width: "22rem", fileType: ["xlsx", "csv"], sameFilenameAllowed: true, buttonText: T("imp.choose"), placeholder: T("rd.up.pick"), enabled: "{= !${u>/blocked} }",
						change: function (e) { file = (e.getParameter("files") || [])[0]; if (file) { send(false).then(function (r) { if (r) { show(r); } }); } } }),
					new Link({ text: T("rd.x.download"), press: function () { Ref.download(l.code).catch(function (e) { m.setProperty("/error", (e && e.detail) || T("p.rf.failed")); }); } }).addStyleClass("sapUiSmallMarginBegin")] }).addStyleClass("sapUiSmallMarginTopBottom"),
				new MessageStrip({ text: "{u>/error}", type: "Error", showIcon: true, visible: "{= !!${u>/error} }" }),
				new Text({ text: "{u>/summary}", visible: "{= !!${u>/checked} }" }).addStyleClass("repoioRlUpSum"),
				new Table({ visible: "{= !!${u>/checked} }", noDataText: T("rd.up.noRows"), columns: [col("rd.up.row", "4rem"), col("rd.c.master", "7rem"), col("rd.c.value"), col("rd.nl.parent", "8rem"), col("tl.c.status", "7rem"), col("rd.c.note")],
					items: { path: "u>/rows", template: new ColumnListItem({ cells: [text("row"), text("code", "LTR"), text("name"), text("parent", "LTR"), new ObjectStatus({ text: "{u>result}", state: "{u>state}" }), text("reason")] }), templateShareable: false } })
					.addStyleClass("repoioDenseTable")
			] }).addStyleClass("sapUiSmallMargin")],
				beginButton: new Button({ text: T("rd.up.submit"), type: "Emphasized", enabled: "{= !!${u>/ready} }", press: function () {
					send(true).then(function (r) {
						if (!r) { return; }
						dlg.close();
						MessageToast.show(T("rd.up.done", [r.added + r.changed]));
						done();
					});
				} }),
				endButton: new Button({ text: T("common.cancel"), press: function () { dlg.close(); } }),
				afterClose: function () { dlg.destroy(); } });
			dlg.setModel(m, "u");
			ctl.getView().addDependent(dlg);
			dlg.open();
		}
	};
});
