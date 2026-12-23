sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"sap/m/Column",
	"sap/m/ColumnListItem",
	"sap/m/Text",
	"sap/m/ObjectStatus",
	"sap/m/VBox",
	"repoio/console/util/gridTable",
	"repoio/console/util/semantic",
	"repoio/console/util/dq",
	"repoio/console/util/dqApi",
	"repoio/console/util/live",
	"repoio/console/util/directory",
	"repoio/console/controller/TableModelView",
	"repoio/console/controller/SourceLinkEditor",
	"repoio/console/controller/TableLinkedColumns"
], function (BaseController, MessageToast, Column, ColumnListItem, Text, ObjectStatus, VBox, Grid, Sem, DQ, DqApi, Live, Directory, ModelView, LinkEditor, LinkedColumns) {
	"use strict";

	/* Source table (SAP Datasphere Data Builder table editor pattern). Read only; sample values from model/tables.json. */
	return BaseController.extend("repoio.console.controller.Table", Object.assign({}, ModelView, LinkEditor, LinkedColumns, {
		onInit: function () {
			this.viewModel().setProperty("/tb", { preview: false, pv: "data", max: false, tf: "all", cq: "" });
			this.router().getRoute("table").attachPatternMatched(this._onMatched, this);
		},
		_onMatched: function (oEvent) {
			var that = this, C = this.getOwnerComponent();
			this._a = oEvent.getParameter("arguments");
			// The data preview stays closed until the user opens it (Data preview button in the header)
			this.viewModel().setProperty("/tb/preview", false);
			// the table's own counts and profile of its latest records are read for this page only (console-read-path)
			this.loading(Promise.all([this.data().dataLoaded(), C.getModel("tables").dataLoaded(), DQ.load(this), Directory.me()]).then(function (r) {
				that._dq = r[2];
				that.viewModel().setProperty("/tb/steward", Directory.has("STEWARD"));
				return that._a.schema === "raw" ? Live.profileTable(that._a.source, that._a.table) : null;
			})).then(function () { that._show(); });
		},

		_colRows: function (X) {
			var T = this.text.bind(this), ar = this.lang() === "ar";
			return X.columns.map(function (c) {
				return { key: c.key, label: ar ? c.ar : c.en, name: c.tech || c.name, from: c.from || "", type: c.type, notNull: c.notNull, pii: c.pii,
					semantic: c.semantic || "none", semText: T("tb.sem." + (c.semantic || "none")), labelCol: c.labelCol || "",
					termText: c.term ? (ar ? c.termAr : c.termEn) : "", nullText: c.nullPct.toFixed(1) + "%", nullNum: c.nullPct.toFixed(1), nullKpi: c.nullPct >= 1,
					nullState: c.nullPct >= 20 ? "Error" : c.nullPct >= 5 ? "Warning" : "Success",
					usedText: c.from ? T("lc.used") : c.usedIn.length ? c.usedIn.map(function (u) { return u.repo; }).join(", ") : T("src.notUsed") };
			});
		},

		_show: function () {
			var that = this, T = this.text.bind(this), a = this._a, D = this.data(), ar = this.lang() === "ar", n = this.fmt.num,
				S = D.getProperty("/sources/" + a.source), tbl = S && S.tables.filter(function (t) { return t.schema === a.schema && t.id === a.table; })[0],
				X = this.getOwnerComponent().getModel("tables").getProperty("/tables/" + a.source + "." + a.schema + "." + a.table);
			if (!tbl || !X) { this.router().navTo("domains", {}, true); return; }
			var repos = D.getProperty("/repos"), domains = D.getProperty("/domains");
			this._key = a.source + "." + a.schema + "." + a.table;
			this._X = X;
			this._Xown = X;
			this._cols = this._colRows(X);
			/* The checks are this table's test cases (Data quality → Test cases, source-table level): one list, one result,
			   each row opens its test and its last nightly run. */
			var dqm = this._dq, mine = (dqm.getProperty("/tests") || []).filter(function (t) {
				return t.level === "source" && t.source === a.source && t.schema === a.schema && t.table === a.table;
			});
			var tests = mine.map(function (t) {
				var res = DQ.result(t), l = DQ.last(t), s = Sem.of("dq", res), share = l && l.checked ? l.failed / l.checked * 100 : null;
				return { id: t.id, rule: DQ.name(that, t), column: t.column || "—", result: res, resultText: T(l && l.error ? "dq.res.error" : "dq.res." + res), state: s[0], icon: s[1],
					sevText: T("dq.sev." + t.severity), thText: T("dq.threshold", [t.threshold]),
					failedText: l && l.failed > 0 ? n(l.failed) : "—", date: l ? l.d : "—", runId: "",
					pctNum: share === null ? "" : share >= 0.1 ? share.toFixed(1) : "<0.1", shareKpi: !!(l && l.failed > 0 && share !== null), shareErr: false };
			}).sort(function (x, y) { var o = { fail: 0, warn: 1, notRun: 2, pass: 3 }; return o[x.result] - o[y.result] || (x.id < y.id ? -1 : 1); });
			this._tests = tests;
			var lastRun = mine.map(function (t) { var l = DQ.last(t); return l ? l.d : ""; }).sort().pop() || "—";
			var cnt = function (r) { return tests.filter(function (x) { return x.result === r; }).length; },
				failed = cnt("fail"), score = tbl.quality, target = D.getProperty("/target"),
				none = score === null || score === undefined, prev = X.trend.length > 1 ? X.trend[X.trend.length - 2] : null;
			var deps = tbl.usedIn.map(function (u) {
				var r = repos[u.id], d = domains.filter(function (x) { return x.id === r.domainId; })[0];
				var cols = X.columns.filter(function (c) { return c.usedIn.some(function (v) { return v.repoId === u.id; }); });
				return { id: u.id, name: r.name, domain: that.domainName(d), model: r.model, colsText: T("tb.d.colsN", [cols.length]),
					statusText: T("health." + r.healthKey), state: r.healthState };
			});
			var g = function (label, value, opt) { return Object.assign({ label: T(label), value: value, type: "text", dir: "Inherit" }, opt || {}); };
			this.viewModel().setProperty("/tb", Object.assign(this.viewModel().getProperty("/tb"), {
				cq: "", tf: "all",
				name: tbl.name, techName: a.table.toUpperCase(), schema: tbl.schema, sourceName: S.name, sourceId: a.source,
				storageText: T("tb.storage." + X.storage), storageIcon: X.storage === "file" ? "sap-icon://document" : "sap-icon://cloud",
				qualityText: this.fmt.pct(score), qNum: none ? "—" : score.toFixed(1), qualityState: tbl.qualityState,
				general: [
					g("dsp.businessName", tbl.name), g("dsp.technicalName", a.table.toUpperCase(), { dir: "LTR", mono: true }),
					g("tb.source", S.type ? S.name + " · " + S.type : S.name), g("src.schemaName", tbl.schema, { dir: "LTR", mono: true }),
					g("tb.usage", T("tb.usage." + X.usage)), g("tb.storage", T("tb.storage." + X.storage)),
					g("tb.delta", "", { type: "switch", on: X.delta }), g("tb.deltaTable", X.deltaTable || "—", { dir: "LTR", mono: true }),
					g("repo.rows", n(tbl.rows), { dir: "LTR" }), g("src.columns", String(X.columns.length), { dir: "LTR" }),
					g("src.profiled", tbl.profiled, { dir: "LTR" }), g("domain.owner", X.owner || "—", { type: X.owner ? "person" : "text" })
				],
				colsTab: T("tb.tab.columns", [X.columns.length]), columns: this._cols,
				desc: ar ? X.descAr : X.descEn, descUpdated: T("tb.descUpdated", [X.descUpdated]),
				terms: X.terms.map(function (k) { var t = that.getOwnerComponent().getModel("tables").getProperty("/terms/" + k); return { text: ar ? t.ar : t.en }; }),
				sensText: T("tb.sens." + X.sensitivity), sensState: X.sensitivity === "confidential" ? "Warning" : "Information",
				retention: T("tb.ret." + X.retention), owner: X.owner, steward: X.steward,
				kpis: [
					// no score until data quality tests run: the KPIs stay empty, never derived
					{ label: T("tbl.dqScore"), value: none ? "—" : score.toFixed(1), unit: none ? "" : "%", state: tbl.qualityState },
					{ label: T("tb.target"), value: target === null || target === undefined ? "—" : String(target), unit: target === null || target === undefined ? "" : "%", state: "None" },
					{ label: T("tbl.sinceYesterday"), value: none || prev === null ? "—" : (score - prev >= 0 ? "+" : "") + (score - prev).toFixed(1), unit: "",
						state: none || prev === null ? "None" : score >= prev ? "Success" : "Error" },
					{ label: T("tbl.failedTests"), value: String(failed), unit: T("tb.ofN", [tests.length]), state: failed ? "Error" : "Success" },
					{ label: T("tbl.lastRun"), value: lastRun, unit: "", state: "None" }
				],
				dims: X.dims.map(function (d) {
					var st = Sem.quality(d.value),
						col = { Success: "--sapPositiveElementColor", Warning: "--sapCriticalElementColor", Error: "--sapNegativeElementColor" }[st];
					return { label: T("tb.dim." + d.key), weightText: T("tb.weight", [d.weight]), value: d.value, text: d.value.toFixed(1) + "%", num: d.value.toFixed(1), state: st,
						bar: "<div class=\"repoioBar\" role=\"presentation\"><span style=\"width:" + d.value + "%;background:var(" + col + ")\"></span>" + (target === null || target === undefined ? "" : "<i style=\"inset-inline-start:" + target + "%\"></i>") + "</div>" };
				}),
				tests: tests, testsTitle: T("tb.testsN", [tests.length]),
				tc: { all: T("tb.tc.all", [tests.length]), fail: T("tb.tc.fail", [failed]), warn: T("tb.tc.warn", [cnt("warn")]), pass: T("tb.tc.pass", [cnt("pass")]) },
				depsTab: T("tb.tab.deps", [deps.length]), deps: deps,
				dataTab: T("tb.dataTabShort", [tbl.name]), errTab: T("tb.errTab", [X.errors.length])
			}));
			this._trend(X, target);
			this._grids();
			this._mvOpen();
			// A new table opens at the top, on General
			var oOp = this.byId("op");
			oOp.setSelectedSection(oOp.getSections()[0]);
			oOp.scrollToSection(oOp.getSections()[0].getId(), 0);
		},

		/* Data preview: grid tables (sap.ui.table) built once and refilled per table. Errors list the failed check as a token
		   and mark the failing value. */
		_grids: function () {
			var that = this, X = this._X, ar = this.lang() === "ar", T = this.text.bind(this), n = this.fmt.num,
				tb = this.viewModel().getProperty("/tb"),
				cols = X.columns.map(function (c) { return { key: c.name, label: c.from ? c.tech + " \u00b7 " + c.from.split(" \u00b7 ")[0] : c.name, sub: c.from || (ar ? c.ar : c.en), mono: c.key, bad: true, width: c.type === "Date" ? "8rem" : "11rem" }; });
			[["tbDataBox", "_gData"], ["tbErrBox", "_gErr"]].forEach(function (x) { if (that[x[1]]) { that[x[1]].destroy(); that[x[1]] = null; } that.byId(x[0]).destroyItems(); });
			this._gData = Grid.create({ title: T("tb.gridData", [tb.name, X.sample.length, n(this.data().getProperty("/sources/" + this._a.source).tables
				.filter(function (t) { return t.id === that._a.table; })[0].rows)]), columns: cols, rows: X.sample, fixed: 1, itemsText: T("tb.items"),
				onExport: this.onExportRows.bind(this), exportText: T("tb.exportRows") });
			this._gErr = Grid.create({ title: T("tb.gridErr", [X.errors.length]), itemsText: T("tb.items"), fixed: 1, noData: T("tb.noErrors"),
				columns: [{ key: "_checks", label: T("tb.failedChecks"), tokens: true, width: "13rem" }].concat(cols),
				rows: X.errors.map(function (e) { return Object.assign({}, e.row, { _bad: e.column, _checks: [ar ? e.ar : e.en] }); }) });
			this.byId("tbDataBox").addItem(this._gData);
			this.byId("tbErrBox").addItem(this._gErr);
		},
		onExportRows: function () {
			var X = this._X, rows = [X.columns.map(function (c) { return c.name; })].concat(X.sample.map(function (r) { return X.columns.map(function (c) { return r[c.name] === null ? "" : r[c.name]; }); }));
			this._download(rows, this._key + "-sample.csv");
		},
		_download: function (rows, name) {
			var csv = rows.map(function (r) { return r.map(function (v) { return "\"" + String(v).replace(/"/g, "\"\"") + "\""; }).join(","); }).join("\n"),
				a = document.createElement("a");
			a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
			a.download = name;
			a.click();
			setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
		},
		_trend: function (X, target) {
			var c = this.colors, rtl = this.isRtl(), days = (this.data().getProperty("/trend") || []).map(function (t) { return t.d; }).slice(-X.trend.length);
			if (days.length < X.trend.length) {  // no daily history yet: label the points by day back from today
				days = X.trend.map(function (_v, i) { var d = new Date(Date.now() - (X.trend.length - 1 - i) * 864e5); return d.toISOString().slice(5, 10); });
			}
			this.byId("tbTrend").setOption({
				animation: false, grid: { left: rtl ? 8 : 36, right: rtl ? 36 : 8, top: 12, bottom: 22 }, tooltip: { trigger: "axis" },
				xAxis: { type: "category", inverse: rtl, data: days, axisLabel: { color: c.label, fontSize: 11 }, axisLine: { lineStyle: { color: c.grid } } },
				yAxis: { type: "value", position: rtl ? "right" : "left", min: function (v) { return Math.max(0, Math.floor(Math.min(v.min, target === null || target === undefined ? v.min : target) - 3)); }, max: 100,
					axisLabel: { color: c.label, fontSize: 11 }, splitLine: { lineStyle: { color: c.grid } } },
				series: [{ type: "line", data: X.trend, smooth: true, symbolSize: 5, lineStyle: { color: c.brand, width: 2 }, itemStyle: { color: c.brand },
					areaStyle: { color: "rgba(88,153,218,0.12)" },
					// no target set yet (Admin → data quality targets): no target line
					markLine: target === null || target === undefined ? undefined : { silent: true, symbol: "none", lineStyle: { color: "#256f3a", type: "dashed" },
						label: { formatter: this.text("tb.targetLine", [target]), color: "#256f3a", fontSize: 11, position: "insideEndTop" }, data: [{ yAxis: target }] } }]
			});
		},

		onColSearch: function (e) {
			var q = (e.getParameter("newValue") || "").toLowerCase();
			var hits = this._cols.filter(function (c) { return !q || (c.label + " " + c.name + " " + c.termText).toLowerCase().indexOf(q) > -1; });
			this.viewModel().setProperty("/tb/columns", hits);
			// the section title counts what the search shows: "Columns (12 of 88)"
			this.viewModel().setProperty("/tb/colsTab", q ? this.text("tb.tab.columnsOf", [hits.length, this._cols.length]) : this.text("tb.tab.columns", [this._cols.length]));
		},
		/* Links to Data quality → Test cases */
		onTest: function (e) { this.router().navTo("dqTest", { id: e.getSource().getBindingContext("view").getProperty("id") }); },
		onTestRun: function (e) {
			var id = e.getSource().getBindingContext("view").getProperty("runId");
			if (id) { this.router().navTo("jobRun", { runId: id }); }
		},
		onTestsOpen: function () {
			var a = this._a;
			this.router().navTo("dqTests", { "?query": { tab: "source", where: a.source, q: a.table } });
		},
		onTestAdd: function () {
			var a = this._a;
			this.router().navTo("dqEdit", { id: "new", "?query": { level: "source", table: a.source + "." + a.schema + "." + a.table } });
		},
		onTestFilter: function () {
			var f = this.viewModel().getProperty("/tb/tf");
			this.viewModel().setProperty("/tb/tests", this._tests.filter(function (x) { return f === "all" || x.result === f; }));
		},
		onDep: function (e) { this.router().navTo("repository", { repo: e.getSource().getBindingContext("view").getProperty("id") }); },
		onMax: function () { this.viewModel().setProperty("/tb/max", !this.viewModel().getProperty("/tb/max")); },
		onClosePreview: function () { this.viewModel().setProperty("/tb/preview", false); },
		/* Queues the active tests of this table; the results come with the run */
		onRunDq: function () {
			var that = this, a = this._a, nos = this._dq.getProperty("/tests").filter(function (t) {
				return t.level === "source" && t.source === a.source && t.table === a.table && t.status === "active";
			}).map(function (t) { return t.no; });
			if (!nos.length) { MessageToast.show(this.text("tb.t.noDq")); return; }
			DqApi.run(nos).then(function () { MessageToast.show(that.text("dq.t.queued", [nos.length])); }, function (e) { MessageToast.show((e && e.detail) || that.text("p.rf.failed")); });
		},
		onRequest: function () { MessageToast.show(this.text("tbl.requestToast")); },
		onExport: function () {
			var rows = [["technical_name", "business_name", "data_type", "key", "not_null", "empty_pct"]].concat(this._X.columns.map(function (c) {
				return [c.name, c.en, c.type, c.key, c.notNull, c.nullPct];
			}));
			this._download(rows, this._key + "-columns.csv");
		},
		onCopyLink: function () {
			var that = this, done = function () { MessageToast.show(that.text("cat.linkCopied")); };
			try { navigator.clipboard.writeText(window.location.href).then(done, done); } catch (err) { done(); }
		},
		onToCatalog: function () { this.router().navTo("domains"); },
		onToSource: function () { this.router().navTo("domains", { item: this.viewModel().getProperty("/tb/sourceName") }); },
		onBack: function () { window.history.go(-1); },
		onExit: function () { if (this._gData) { this._gData.destroy(); } if (this._gErr) { this._gErr.destroy(); } }
	}));
});
