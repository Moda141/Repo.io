/*
 * "Import CSV / Excel file" dialog — SAP Datasphere "Import CSV File" layout: file picker, upload options, delimiter and
 * a data preview. The file is kept as it is (openspec/changes/model-driven-mastering): every column under its own
 * name; the user marks the column that identifies a record and names the source. Fields are mapped to the model in
 * Data sync. Import sends one batch to raw.<entity>; the server checks every row — the browser only previews.
 */
sap.ui.define([
	"sap/m/Dialog", "sap/m/Button", "sap/m/Label", "sap/m/Input", "sap/m/Select", "sap/m/CheckBox", "sap/m/Text",
	"sap/m/HBox", "sap/m/VBox", "sap/m/Table", "sap/m/Column", "sap/m/ColumnListItem", "sap/m/ScrollContainer",
	"sap/m/MessageStrip", "sap/m/MessageBox", "sap/m/MessageToast", "sap/m/ProgressIndicator", "sap/m/RadioButton", "sap/ui/core/Item", "sap/ui/unified/FileUploader", "sap/ui/model/json/JSONModel",
	"repoio/console/util/tabular"
], function (Dialog, Button, Label, Input, Select, CheckBox, Text, HBox, VBox, Table, Column, ColumnListItem, ScrollContainer,
	MessageStrip, MessageBox, MessageToast, ProgressIndicator, RadioButton, Item, FileUploader, JSONModel, tabular) {
	"use strict";

	var PREVIEW_ROWS = 50;
	var DOMAINS = ["customer", "vendor", "product", "employee"];  // ADR-0029
	/* Columns that usually identify a record, so the key is pre-selected; the user can pick another. */
	var KEYS = /^(sourceid|objectid|accountid|id|code|customerid|vendorid|productid|employeeid|storecode|isbn)$/;
	var norm = function (s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); };

	/**
	 * @param {sap.ui.core.mvc.Controller} oCtrl  page controller (text(), lang(), data(), getView())
	 * @param {object} oConn  the file connection entry
	 * @param {function} fnDone  called with the import summary after a successful import
	 */
	function open(oCtrl, oConn, fnDone) {
		var T = oCtrl.text.bind(oCtrl), ar = oCtrl.lang() === "ar";
		var maxMb = parseInt((oConn.props || {}).maxSize, 10) || 25;
		// Every domain takes records, with or without a repository (openspec/changes/raw-before-repository)
		var repos = oCtrl.data().getProperty("/repos") || {}, first = DOMAINS.filter(function (d) {
			return Object.keys(repos).some(function (k) { return repos[k].domainId === d + "s"; });
		})[0] || DOMAINS[0];

		var m = new JSONModel({
			fileName: "", kind: "", replace: false, header: true, missing: "null", delimiter: "auto", other: "", encoding: "utf-8",
			sheets: [], sheet: "", domain: first, source: "excel", key: 0, limit: "", table: "raw." + first, showing: "", detected: "",
			total: 0, cols: [], rows: [], ready: false, issues: "", busy: false,
			stage: "", percent: 0, progress: "", leave: T("common.cancel")
		});
		var state = { buffer: null, text: "", xlsx: null, matrix: [] };

		var oTable = new Table({ fixedLayout: true, noDataText: T("imp.noFile"), growing: false, alternateRowColors: true })
			.addStyleClass("repoioImpTable");
		oTable.setModel(m, "imp");

		var rebuildTable = function () {
			var cols = m.getProperty("/cols");
			oTable.destroyColumns(); oTable.unbindItems();
			oTable.setWidth(cols.length ? cols.length * 11 + "rem" : "100%");
			if (!cols.length) { oTable.addColumn(new Column()); return; }  // a table without columns talks about table settings
			cols.forEach(function (c, i) {
				oTable.addColumn(new Column({ width: "11rem", header: new VBox({ items: [
					new Input({ value: c.name, editable: false, width: "100%" }).addStyleClass("repoioImpSrc"),
					new RadioButton({ groupName: "repoioImpKey", text: T("p.imp.key"), selected: m.getProperty("/key") === i,
						select: function (e) { if (e.getParameter("selected")) { m.setProperty("/key", i); validate(); } } })
				] }).addStyleClass("repoioImpHead") }));
			});
			oTable.bindItems({ path: "imp>/rows", template: new ColumnListItem({ cells: cols.map(function (c, i) {
				return new Text({ text: "{imp>c" + i + "}", wrapping: false, tooltip: "{imp>c" + i + "}" });
			}) }) });
		};

		var validate = function () {
			var cols = m.getProperty("/cols"), issues = [];
			if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(m.getProperty("/source") || "")) { issues.push(T("p.imp.badSource")); }
			if (!/^\d*$/.test(String(m.getProperty("/limit") || "").trim())) { issues.push(T("p.imp.badLimit")); }
			if (m.getProperty("/replace") && String(m.getProperty("/limit") || "").trim()) { issues.push(T("p.imp.replaceLimit")); }
			m.setProperty("/issues", issues.join(" "));
			m.setProperty("/ready", cols.length > 0 && m.getProperty("/total") > 0 && !issues.length);
		};

		/* Turn the parsed matrix into header + preview rows, and auto-map columns to target fields. */
		var applyMatrix = function () {
			var mx = state.matrix, header = m.getProperty("/header"), width = mx.reduce(function (n, r) { return Math.max(n, r.length); }, 0);
			var head = header && mx.length ? mx[0] : [], body = header ? mx.slice(1) : mx;
			var cols = [], key = 0;
			for (var i = 0; i < width; i++) {
				var name = header ? (String(head[i] || "").trim() || T("imp.column", [i + 1])) : T("imp.column", [i + 1]);
				if (!key && KEYS.test(norm(name))) { key = i; }
				cols.push({ name: name });
			}
			var nul = m.getProperty("/missing") === "null" ? "NULL" : "";
			m.setProperty("/cols", cols);
			m.setProperty("/key", key);
			m.setProperty("/total", body.length);
			m.setProperty("/table", m.getProperty("/domain") ? "raw." + m.getProperty("/domain") : "");
			m.setProperty("/showing", body.length ? T("imp.showing", [Math.min(body.length, PREVIEW_ROWS), body.length]) : "");
			m.setProperty("/rows", body.slice(0, PREVIEW_ROWS).map(function (r) {
				var o = {};
				for (var k = 0; k < width; k++) { var v = r[k]; o["c" + k] = v === undefined || v === "" ? nul : v; }
				return o;
			}));
			rebuildTable();
			validate();
		};

		var parse = function () {
			if (!state.buffer) { return; }
			m.setProperty("/busy", true);
			var done = function () { m.setProperty("/busy", false); applyMatrix(); };
			var fail = function () {
				m.setProperty("/busy", false);
				state.matrix = []; applyMatrix();
				MessageBox.error(T("imp.unreadable", [m.getProperty("/fileName")]));
			};
			if (m.getProperty("/kind") === "xlsx") {
				var go = function () { state.xlsx.read(m.getProperty("/sheet")).then(function (rows) { state.matrix = rows; done(); }, fail); };
				if (state.xlsx) { go(); return; }
				tabular.openXlsx(state.buffer).then(function (x) {
					state.xlsx = x;
					m.setProperty("/sheets", x.sheets.map(function (s) { return { key: s }; }));
					m.setProperty("/sheet", x.sheets[0]);
					go();
				}, fail);
				return;
			}
			try {
				state.text = tabular.decode(state.buffer, m.getProperty("/encoding"));
				var dk = m.getProperty("/delimiter"), d;
				if (dk === "auto") { dk = tabular.detectDelimiter(state.text); m.setProperty("/detected", T("imp.delim." + dk)); } else { m.setProperty("/detected", ""); }
				d = dk === "other" ? (m.getProperty("/other") || ",").charAt(0) : tabular.DELIMS[dk];
				state.matrix = tabular.parseCsv(state.text, d);
				done();
			} catch (e) { fail(); }
		};

		var take = function (f) {
			if (!f) { return; }
			m.setProperty("/fileName", f.name); m.setProperty("/kind", /\.xlsx$/i.test(f.name) ? "xlsx" : "csv");
			state.xlsx = null; state.buffer = null;
			f.arrayBuffer().then(function (b) { state.buffer = b; parse(); });
		};

		var oUploader = new FileUploader({
			name: "file", width: "24rem", buttonText: T("imp.choose"), fileType: ["csv", "txt", "xlsx"], maximumFileSize: maxMb, sameFilenameAllowed: true,
			placeholder: T("imp.noFileShort"),
			typeMissmatch: function () { MessageBox.warning(T("imp.badType")); },
			fileSizeExceed: function () { MessageBox.warning(T("imp.tooBig", [maxMb])); },
			change: function (e) { take((e.getParameter("files") || [])[0]); }
		});
		/* The file dropped on the window: no file window of the operating system is needed */
		var onDrop = function (e) {
			var f = ((e.originalEvent || e).dataTransfer.files || [])[0];
			e.preventDefault();
			if (!f || m.getProperty("/busy")) { return; }
			if (!/\.(csv|txt|xlsx)$/i.test(f.name)) { MessageBox.warning(T("imp.badType")); return; }
			if (f.size > maxMb * 1024 * 1024) { MessageBox.warning(T("imp.tooBig", [maxMb])); return; }
			oUploader.setValue(f.name);
			take(f);
		};

		/* What went wrong, in the user's language where the console knows the case */
		var reason = function (e) {
			e = e || {};
			if (e.status === 413 && e.size) { return T("p.imp.tooLarge", [e.size, e.most]); }
			if (e.status === 0) { return T("p.imp.unreachable"); }
			return e.detail || T("p.rf.failed");
		};

		/* The sheet with every column under its own name, the key column and the source name (util/uploadFile.js). The server
		   checks every row; the dialog follows the load and may be closed meanwhile: the run is in Data jobs. */
		var send = function () {
			var d = m.getProperty("/domain"), mx = state.matrix, cols = m.getProperty("/cols"), replace = m.getProperty("/replace"),
				file = m.getProperty("/fileName").replace(/\.[^.]+$/, "") + ".csv";
			m.setProperty("/busy", true); m.setProperty("/stage", "sending"); m.setProperty("/percent", 0);
			m.setProperty("/progress", T("p.imp.sending"));
			var over = function () { m.setProperty("/busy", false); m.setProperty("/stage", ""); m.setProperty("/leave", T("common.cancel")); };
			sap.ui.require(["repoio/console/util/uploadFile", "repoio/console/util/live"], function (uploadFile, Live) {
				uploadFile.send({ domain: d, source: m.getProperty("/source"), fileName: file, names: cols.map(function (c) { return c.name; }),
					rows: m.getProperty("/header") ? mx.slice(1) : mx, key: cols[m.getProperty("/key")].name,
					limit: parseInt(m.getProperty("/limit"), 10) || null, replace: replace }, function (b) {
					var total = b.totalRows || 0, sent = b.records || 0;
					m.setProperty("/stage", "loading"); m.setProperty("/leave", T("common.close"));
					m.setProperty("/percent", total ? Math.floor(sent / total * 100) : 0);
					m.setProperty("/progress", total ? T("p.imp.loading", [sent, total]) : T("p.imp.received"));
				}).then(function (b) {
					var watching = oDlg.isOpen(), errs = (b.errors || []).slice(0, 8).map(function (e) {
						return T("p.imp.err", [e.line, e.field || "", ar && e.messageAr ? e.messageAr : e.message]); }).join("\n"),
						said = T("p.imp.done2", [b.totalRows, b.records, b.rejectedRows, "raw." + d, cols.length]);
					over();
					if (watching) { oDlg.close(); }
					["runs", "data", "sync"].forEach(function (k) { Live.reload(k); });
					if (watching || b.rejectedRows) {
						MessageBox[b.rejectedRows ? "warning" : "success"](said + (replace ? "\n\n" + T("p.imp.replaced") : "") + (errs ? "\n\n" + errs : ""), { title: T("imp.title") });
					} else { MessageToast.show(said, { duration: 6000 }); }
					if (fnDone) { fnDone({ rows: b.totalRows, table: "raw." + d, batch: b.batchId, file: file }); }
				}).catch(function (e) {
					over();
					Live.reload("runs");
					MessageBox.error(reason(e), { title: T("imp.title") });
				});
			});
		};

		var lbl = function (k, ctl) { return new Label({ text: T(k), labelFor: ctl, showColon: true, wrapping: false }).addStyleClass("repoioImpLbl"); };
		var oMissing = new Select({ width: "9rem", selectedKey: "{imp>/missing}", change: applyMatrix,
			items: [new Item({ key: "null", text: "NULL" }), new Item({ key: "empty", text: T("imp.empty") })] });
		var oDelim = new Select({ width: "10rem", selectedKey: "{imp>/delimiter}", change: parse,
			items: ["auto", "space", "tab", "dot", "comma", "colon", "semicolon", "dash", "pipe", "other"].map(function (k) {
				return new Item({ key: k, text: T("imp.delim." + k) });
			}) });
		var oOther = new Input({ width: "3rem", maxLength: 1, value: "{imp>/other}", visible: "{= ${imp>/delimiter} === 'other' }", change: parse });
		var oEnc = new Select({ width: "11rem", selectedKey: "{imp>/encoding}", change: parse,
			items: [new Item({ key: "utf-8", text: "UTF-8" }), new Item({ key: "windows-1256", text: "Windows-1256 (Arabic)" }),
				new Item({ key: "iso-8859-1", text: "ISO-8859-1" })] });
		var oSheet = new Select({ width: "11rem", selectedKey: "{imp>/sheet}", items: { path: "imp>/sheets", template: new Item({ key: "{imp>key}", text: "{imp>key}" }) },
			change: parse });
		var oDomain = new Select({ width: "11rem", selectedKey: "{imp>/domain}", change: function () { m.setProperty("/table", "raw." + m.getProperty("/domain")); validate(); },
			items: DOMAINS.map(function (d) {
				var x = (oCtrl.data().getProperty("/domains") || []).filter(function (y) { return y.key === d; })[0];
				return new Item({ key: d, text: x ? (ar ? x.name : x.en) : d });
			}) });
		var oSource = new Input({ width: "9rem", value: "{imp>/source}", valueLiveUpdate: true, liveChange: validate, placeholder: "excel" }).addStyleClass("repoioMono");
		// Optional: only the first rows (a sample); empty sends every row
		var oLimit = new Input({ width: "7rem", value: "{imp>/limit}", valueLiveUpdate: true, liveChange: validate, type: "Number", placeholder: T("p.imp.allRows") });

		var oDlg = new Dialog({
			title: T("imp.title"), contentWidth: "64rem", resizable: true, draggable: true,
			content: [new VBox({ busy: "{imp>/busy}", busyIndicatorDelay: 0, items: [
				new Label({ text: T("imp.file", [maxMb]), labelFor: oUploader }),
				new HBox({ alignItems: "Center", items: [oUploader, new Text({ text: T("p.imp.drop") }).addStyleClass("repoioHint sapUiSmallMarginBegin")] }),
				new HBox({ wrap: "Wrap", items: [
					new CheckBox({ text: T("imp.replace"), selected: "{imp>/replace}", tooltip: T("imp.replaceHint"), select: validate }).addStyleClass("sapUiMediumMarginEnd"),
					new CheckBox({ text: T("imp.header"), selected: "{imp>/header}", select: applyMatrix })
				] }).addStyleClass("sapUiTinyMarginTop"),
				new HBox({ wrap: "Wrap", alignItems: "Center", items: [
					new HBox({ alignItems: "Center", items: [lbl("imp.missing", oMissing), oMissing] }).addStyleClass("repoioImpOpt"),
					new HBox({ alignItems: "Center", visible: "{= ${imp>/kind} !== 'xlsx' }", items: [lbl("imp.delimiter", oDelim), oDelim, oOther,
						new Text({ text: "{imp>/detected}", visible: "{= !!${imp>/detected} }" }).addStyleClass("repoioHint sapUiTinyMarginBegin")] }).addStyleClass("repoioImpOpt"),
					new HBox({ alignItems: "Center", visible: "{= ${imp>/kind} !== 'xlsx' }", items: [lbl("imp.encoding", oEnc), oEnc] }).addStyleClass("repoioImpOpt"),
					new HBox({ alignItems: "Center", visible: "{= ${imp>/kind} === 'xlsx' }", items: [lbl("imp.sheet", oSheet), oSheet] }).addStyleClass("repoioImpOpt"),
					new HBox({ alignItems: "Center", items: [lbl("imp.target", oDomain), oDomain,
						new Text({ text: "→ {imp>/table}" }).addStyleClass("repoioMono sapUiTinyMarginBegin")] }).addStyleClass("repoioImpOpt"),
					new HBox({ alignItems: "Center", items: [lbl("p.imp.source", oSource), oSource] }).addStyleClass("repoioImpOpt"),
					new HBox({ alignItems: "Center", items: [lbl("p.imp.limit", oLimit), oLimit] }).addStyleClass("repoioImpOpt")
				] }).addStyleClass("sapUiSmallMarginTop"),
				new HBox({ alignItems: "Center", justifyContent: "SpaceBetween", items: [
					new Label({ text: T("imp.preview"), showColon: true }),
					new Text({ text: "{imp>/showing}" }).addStyleClass("repoioHint")
				] }).addStyleClass("sapUiSmallMarginTop"),
				new ScrollContainer({ horizontal: true, vertical: true, height: "19rem", width: "100%", content: [oTable] }).addStyleClass("repoioImpScroll"),
				new MessageStrip({ text: "{imp>/issues}", type: "Warning", showIcon: true, visible: "{= !!${imp>/issues} }" }).addStyleClass("sapUiTinyMarginTop"),
				new Text({ text: T("p.imp.asIs") }).addStyleClass("repoioHint sapUiTinyMarginTop")
			] }).addStyleClass("sapUiSmallMargin repoioImp"),
			new VBox({ visible: "{= !!${imp>/stage} }", items: [
				new Text({ text: "{imp>/progress}" }),
				new ProgressIndicator({ percentValue: "{imp>/percent}", showValue: false, state: "Information", width: "100%", visible: "{= ${imp>/stage} === 'loading' }" }),
				new Text({ text: T("p.imp.mayClose"), visible: "{= ${imp>/stage} === 'loading' }" }).addStyleClass("repoioHint")
			] }).addStyleClass("sapUiSmallMarginBeginEnd sapUiSmallMarginBottom")],
			beginButton: new Button({ text: T("imp.import"), type: "Emphasized", enabled: "{= ${imp>/ready} && !${imp>/busy} }", press: send }),
			endButton: new Button({ text: "{imp>/leave}", enabled: "{= ${imp>/stage} !== 'sending' }", press: function () { oDlg.close(); } }),
			afterClose: function () { oDlg.destroy(); }
		});
		oDlg.setModel(m, "imp");
		oDlg.addEventDelegate({ ondragover: function (e) { e.preventDefault(); }, ondrop: onDrop });
		rebuildTable();
		oCtrl.getView().addDependent(oDlg);
		oDlg.open();
		return oDlg;
	}

	return { open: open };
});
