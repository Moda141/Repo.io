sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/GroupHeaderListItem",
	"sap/base/i18n/ResourceBundle",
	"repoio/console/util/dq",
	"repoio/console/util/dqApi",
	"repoio/console/util/directory"
], function (BaseController, MessageToast, MessageBox, GroupHeaderListItem, ResourceBundle, DQ, DqApi, Directory) {
	"use strict";

	var SEVS = ["quarantine", "flag", "warn"], uid = 0;

	/* J10: test editor, the visual builder (openspec/changes/data-quality-tests-m3). Python tests arrive with M8. */
	return BaseController.extend("repoio.console.controller.DqEditor", {
		onInit: function () {
			this.viewModel().setProperty("/dqe", { cur: {}, cols: [], palette: [] });
			this.router().getRoute("dqEdit").attachPatternMatched(this._onMatched, this);
			// Test names are kept in Arabic and English; both bundles fill the suggested names
			var url = sap.ui.require.toUrl("repoio/console/i18n/i18n.properties");
			this._bundles = Promise.all(["ar", "en"].map(function (l) {
				return ResourceBundle.create({ url: url, locale: l, supportedLocales: ["", "ar", "en"], fallbackLocale: "", async: true });
			}));
		},

		_onMatched: function (oEvent) {
			var that = this, a = oEvent.getParameter("arguments"), q = a["?query"] || {}, C = this.getOwnerComponent();
			this._cols = [];
			this.loading(Promise.all([DQ.load(this), C.getModel("rules").dataLoaded(), C.getModel("tables").dataLoaded(), this._bundles, Directory.me()]).then(function (r) {
				that._m = r[0];
				that._B = { ar: r[3][0], en: r[3][1] };
				var tests = that._m.getProperty("/tests"), of = function (id) { return tests.filter(function (t) { return t.id === id; })[0] || null; },
					edit = a.id !== "new" ? of(a.id) : null, other = edit && edit.open && edit.open.author !== r[4];
				if (a.id !== "new" && (!edit || other)) {
					MessageToast.show(edit ? that.text("dqe.notAuthor", [Directory.name(edit.open.author, that.lang() === "ar")]) : that.text("md.t.gone", [a.id]));
					that.router().navTo(edit ? "dqTest" : "dqTests", edit ? { id: a.id } : {}, true);
					return;
				}
				that._edit = edit;
				that._q = q;
				that._init(edit || (q.from ? of(q.from) : null), !!edit);
			})).catch(function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},

		_init: function (base, isEdit) {
			var T = this.text.bind(this), vm = this.viewModel(), m = this._m, q = this._q || {},
				repos = this.data().getProperty("/repos"), tables = this.getOwnerComponent().getModel("tables").getProperty("/tables"),
				ready = Object.keys(repos).filter(function (k) { return repos[k].modelApi; });  // the gate checks a published model's records
			vm.setProperty("/dqe", {
				isNew: !isEdit, cq: "", cur: {}, cols: [], palette: [],
				title: isEdit ? T("dqe.titleEdit", [base.id]) : T("dqe.titleNew"), crumb: isEdit ? base.id : T("dq.new"),
				// A new test opened from a table page arrives on that table (?level=source&table=c4c.raw.customer)
				level: base ? base.level : (q.level === "source" && tables[q.table]) || !ready.length ? "source" : "repository",
				repo: base && base.repo ? base.repo : ready.indexOf(q.repo) > -1 ? q.repo : ready[0] || "",
				tableKey: base && base.level === "source" ? base.source + "." + base.schema + "." + base.table : tables[q.table] ? q.table : Object.keys(tables)[0] || "",
				repoOpts: ready.map(function (k) { return { key: k, text: repos[k].name }; }),
				tableOpts: Object.keys(tables).map(function (k) { var p = k.split("."); return { key: k, text: (DQ.SRC[p[0]] || p[0]) + " · " + p[1] + "." + p[2] }; }),
				presets: (m.getProperty("/presets") || []).map(function (p) { return { key: p.key, text: T("dq.preset." + p.key) }; })
			});
			this._loadTarget(base, isEdit);
			this._state();
		},

		/* ---------- target: repository or source table ---------- */
		onLevel: function () { this._retarget(); },
		onTarget: function () { this._retarget(); },
		_retarget: function () {
			this._loadTarget(null, false);
			this._state();
		},
		/* What the chosen table or repository offers; null when there is none yet (a new platform has neither) */
		_source: function () {
			var key = this.viewModel().getProperty("/dqe/tableKey");
			return (key && this.getOwnerComponent().getModel("tables").getProperty("/tables/" + key)) || null;
		},
		_repoColumns: function (repo) {
			return (repo && this.getOwnerComponent().getModel("rules").getProperty("/repoColumns/" + repo)) || [];
		},
		onNoTarget: function () { this.router().navTo(this.viewModel().getProperty("/dqe/level") === "source" ? "connections" : "domains"); },
		_loadTarget: function (base, isEdit) {
			var that = this, T = this.text.bind(this), vm = this.viewModel(), ar = this.lang() === "ar", lvl = vm.getProperty("/dqe/level"), cols = [];
			var tests = this._m.getProperty("/tests"), mine;
			cols.push({ key: "", name: "", label: T("dqe.wholeTable"), icon: "sap-icon://table-view", meta: T("dqe.tableLevel"), kind: "table" });
			if (lvl === "repository") {
				var repo = vm.getProperty("/dqe/repo"), rc = this._repoColumns(repo);
				rc.filter(function (c) { return c.kind; }).forEach(function (c) {
					cols.push({ key: c.col, name: c.col, label: ar ? c.ar : c.en, icon: that._icon(c.kind), meta: that.label("dqe.kind.", c.kind || "text"), kind: c.kind || "text" });
				});
				mine = tests.filter(function (t) { return t.level === "repository" && t.repo === repo; });
				this._target = { level: lvl, repo: repo, domain: this.data().getProperty("/repos/" + repo + "/domainKey") || "" };
			} else {
				var key = vm.getProperty("/dqe/tableKey"), X = this._source() || { columns: [] }, p = key.split(".");
				X.columns.forEach(function (c) {
					cols.push({ key: c.name, name: c.name, label: ar ? c.ar : c.en, icon: that._icon(c.type === "Date" ? "date" : /Int|Dec|Num/.test(c.type) ? "number" : "text"),
						meta: T("dqe.empty", [c.nullPct.toFixed(1)]), kind: c.type === "Date" ? "date" : "text" });
				});
				mine = tests.filter(function (t) { return t.level === "source" && t.source === p[0] && t.schema === p[1] && t.table === p[2]; });
				this._target = { level: lvl, source: p[0], schema: p[1], table: p[2], domain: p[2] };
			}
			// nothing to test yet: the page says what comes first instead of offering a table of no columns
			var none = lvl === "repository" ? !this._target.repo : !this._source();
			vm.setProperty("/dqe/none", none ? T("dqe.none." + lvl) : "");
			vm.setProperty("/dqe/noneGo", T("dqe.noneGo." + lvl));
			if (none) { cols = []; }
			// Tests that already exist show on their columns (a column a test names but the list lacks is added)
			mine.forEach(function (t) {
				if (!cols.some(function (c) { return c.key === t.column; })) {
					cols.push({ key: t.column, name: t.column, label: t.column, icon: that._icon("text"), meta: T("dqe.kind.text"), kind: "text" });
				}
			});
			cols.forEach(function (c) { c.checks = []; });
			// the lists of this domain, and of this source's own codes on a source table
			var dom = DqApi.PLURAL[this._target.domain], sys = this._target.source;
			vm.setProperty("/dqe/lists", this._m.getProperty("/refLists").filter(function (l) { return l.count > 0 && l.domains.indexOf(dom) > -1 && (!sys || l.systems.indexOf(sys) > -1); })
				.map(function (l) { return { key: l.key, text: (ar ? l.ar : l.en) + " (" + l.count + ")", systems: l.systems }; }));
			mine.forEach(function (t) {
				var c = cols.filter(function (x) { return x.key === t.column; })[0];
				c.checks.push(that._fromTest(t, isEdit && base && base.id === t.id));
			});
			this._cols = cols;
			this._sel = { col: "", uid: 0 };
			// Duplicate: the copy starts as a new check on the same column
			if (base && !isEdit) {
				var c0 = cols.filter(function (x) { return x.key === base.column; })[0], n = this._fromTest(base, true);
				n.isNew = true; n.testId = ""; n.no = 0; n.uid = ++uid;
				n.ar = n.ar + " " + T("dqe.copySuffixAr"); n.en = n.en ? n.en + " (copy)" : "";
				c0.checks.push(n);
				this._sel = { col: c0.key, uid: n.uid };
			} else if (base && isEdit) {
				var mineChk = (cols.filter(function (x) { return x.key === base.column; })[0] || { checks: [] }).checks.filter(function (k) { return k.testId === base.id; })[0];
				if (mineChk) { this._sel = { col: base.column, uid: mineChk.uid }; }
			}
			this._render();
		},
		_icon: function (kind) { return { number: "sap-icon://number-sign", date: "sap-icon://calendar", table: "sap-icon://table-view", code: "sap-icon://list", array: "sap-icon://multi-select" }[kind] || "sap-icon://text"; },
		/* A test as a check on its column: the version its author is writing, else the one that runs */
		_fromTest: function (t, editable) {
			var v = editable && t.open ? { params: t.open.params, threshold: t.open.threshold, severity: t.open.severity, ar: t.open.nameAr, en: t.open.nameEn, reason: t.open.reason || "" } : t;
			return { uid: ++uid, testId: t.id, no: t.no, revision: t.open ? t.open.revision : null, isNew: false, edited: !!(editable && t.open && t.open.status === "draft"), editable: !!editable, check: t.check,
				params: JSON.parse(JSON.stringify(v.params || {})), threshold: v.threshold, severity: v.severity, dim: DQ.check(this._m, t.check).dim, ar: v.ar, en: v.en, reason: v.reason || "", status: t.status };
		},

		/* ---------- palette, columns, selection ---------- */
		groupDim: function (oCtx) { return { key: oCtx.getProperty("dim"), text: this.text("dq.dim." + oCtx.getProperty("dim")) }; },
		groupHeader: function (oGroup) { return new GroupHeaderListItem({ title: oGroup.text }); },
		_render: function () {
			var that = this, T = this.text.bind(this), vm = this.viewModel(), q = (vm.getProperty("/dqe/cq") || "").toLowerCase(), m = this._m,
				selCol = this._cols.filter(function (c) { return c.key === that._sel.col; })[0], dims = m.getProperty("/dims");
			vm.setProperty("/dqe/palette", m.getProperty("/checks").map(function (c) {
				var fits = selCol && (c.level === "table" ? selCol.kind === "table" : selCol.kind !== "table");
				return { key: c.key, dim: c.dim, dimOrder: dims.indexOf(c.dim), icon: c.icon, name: T("dq.chk." + c.key), desc: T("dqe.desc." + c.key),
					canAdd: !!fits, addTip: selCol ? T("dqe.addTo", [selCol.label]) : T("dqe.selectCol") };
			}));
			vm.setProperty("/dqe/cols", this._cols.filter(function (c) { return !q || (c.label + " " + c.name).toLowerCase().indexOf(q) > -1 || c.checks.length; }).map(function (c) {
				return Object.assign({}, c, { selected: c.key === that._sel.col, checks: c.checks.map(function (k) {
					var st = k.isNew ? "Information" : k.edited ? "Warning" : "None";
					return { uid: k.uid, col: c.key, text: T("dq.chk." + k.check) + (k.isNew ? " · " + T("dqe.new") : k.edited ? " · " + T("dqe.edited") : ""), status: st,
						isNew: k.isNew || k.edited, sel: k.uid === that._sel.uid, tip: (that.lang() === "ar" ? k.ar : k.en || k.ar) + (k.testId ? " · " + k.testId : "") };
				}) });
			}));
			var total = this._cols.reduce(function (s, c) { return s + c.checks.length; }, 0);
			vm.setProperty("/dqe/colsTitle", T("dqe.cols", [Math.max(this._cols.length - 1, 0), total]));
			vm.setProperty("/dqe/colOpts", this._cols.filter(function (c) { return c.kind !== "table"; }).map(function (c) { return { key: c.key, text: c.label + " · " + c.name }; }));
			vm.setProperty("/dqe/levelHint", T("dq.tabHint." + vm.getProperty("/dqe/level")));
			this._cur();
			this._state();
		},
		onColSearch: function () { this._render(); },
		onColSelect: function (oEvent) {
			var c = oEvent.getParameter("listItem").getBindingContext("view").getObject();
			this._sel = { col: c.key, uid: c.checks.length === 1 ? c.checks[0].uid : 0 };
			this._render();
		},
		onTag: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("view").getObject();
			this._sel = { col: o.col, uid: o.uid };
			this._render();
		},
		_find: function (u) { var r = null; this._cols.forEach(function (c) { c.checks.forEach(function (k) { if (k.uid === u) { r = { col: c, chk: k }; } }); }); return r; },

		/* Drag a check onto a column (UI5 drag and drop) */
		onDrop: function (oEvent) {
			var chk = oEvent.getParameter("draggedControl").getBindingContext("view").getObject(),
				col = oEvent.getParameter("droppedControl").getBindingContext("view").getObject();
			this._add(chk.key, col.key);
		},
		/* Keyboard and touch: select a column, then Add */
		onAddCheck: function (oEvent) { this._add(oEvent.getSource().getBindingContext("view").getProperty("key"), this._sel.col); },
		_add: function (key, colKey) {
			var T = this.text.bind(this), meta = DQ.check(this._m, key), col = this._cols.filter(function (c) { return c.key === colKey; })[0];
			if (!col) { return; }
			if ((meta.level === "table") !== (col.kind === "table")) {
				MessageToast.show(T(meta.level === "table" ? "dqe.t.tableOnly" : "dqe.t.columnOnly", [T("dq.chk." + key)]));
				return;
			}
			var repo = this._target.level === "repository", label = { ar: this._labelIn("ar", col), en: this._labelIn("en", col) },
				k = { uid: ++uid, testId: "", isNew: true, editable: true, check: key, params: this._defaults(key, col), dim: meta.dim,
					threshold: meta.level === "table" ? 100 : this._defTh().value, severity: repo && !meta.whole ? "flag" : "warn", reason: "",
					ar: this._B.ar.getText("dq.auto." + key, [label.ar]), en: this._B.en.getText("dq.auto." + key, [label.en]) };
			col.checks.push(k);
			this._sel = { col: col.key, uid: k.uid };
			MessageToast.show(T("dqe.t.added", [T("dq.chk." + key), col.label]));
			this._render();
		},
		_labelIn: function (l, col) {
			if (this._target.level === "repository") {
				var c = this._repoColumns(this._target.repo).filter(function (x) { return x.col === col.key; })[0];
				return c ? c[l] : col.name;
			}
			var X = this._source() || { columns: [] },
				d = X.columns.filter(function (x) { return x.name === col.key; })[0];
			return d ? d[l] : col.name;
		},
		_defaults: function (key, col) {
			// a starting point from the column's own type; the author changes it
			var n = (col.key || "").toLowerCase(), preset = col.kind === "phone" || /mobile|whatsapp/.test(n) ? "egPhone" : col.kind === "email" || /mail/.test(n) ? "email" : /isbn/.test(n) ? "isbn13" : "custom";
			switch (key) {
				case "inList": return { list: "" };
				case "pattern": return { preset: preset, regex: this._regex(preset) };
				case "length": return { min: 1, max: 100 };
				case "range": return { min: 0, max: 1000 };
				case "rowCount": return { min: 1, max: 10000000 };
				case "requiredWhen": return { whenCol: "", whenVal: "" };
				case "fresh": return { hours: 24 };
				default: return {};
			}
		},

		/* The gate reads phones as the stream writes them (+20…), a source table as they were sent */
		_regex: function (preset) {
			var p = (this._m.getProperty("/presets") || []).filter(function (x) { return x.key === preset; })[0] || {};
			return (this._target.level === "repository" && p.gate) || p.regex || "";
		},

		/* ---------- properties of the selected check ---------- */
		_cur: function () {
			var T = this.text.bind(this), vm = this.viewModel(), f = this._find(this._sel.uid);
			if (!f) { vm.setProperty("/dqe/cur", {}); return; }
			var k = f.chk, meta = DQ.check(this._m, k.check), lst = vm.getProperty("/dqe/lists").filter(function (l) { return l.key === k.params.list; })[0];
			this._chk = k;
			vm.setProperty("/dqe/cur", {
				key: k.uid, check: k.check, icon: meta.icon, checkText: T("dq.chk." + k.check), dimText: T("dq.dim." + k.dim), desc: T("dqe.desc." + k.check),
				ar: k.ar, en: k.en, params: JSON.parse(JSON.stringify(k.params)), threshold: k.threshold, sevIdx: SEVS.indexOf(k.severity),
				sevHint: T("dq.sevHint." + k.severity), thLabel: T("dqe.f.threshold", [f.col.label]),
				editable: k.editable, isNew: k.isNew, lockText: k.editable ? "" : T("dqe.locked", [k.testId]), testId: k.testId,
				listHint: lst ? T("dqe.listHint", [lst.systems.join(", ")]) : vm.getProperty("/dqe/lists").length ? "" : T("dqe.noLists"), regexState: "None",
				canTry: meta.level !== "table", whole: meta.level === "table", canHold: this._target.level === "repository" && !meta.whole, reason: k.reason || "", thHint: this._defTh().text,
				tryText: "", tryFails: []
			});
			this._approvalUi();
			this._ge();
		},
		/* The pass rate the platform asks for (System configuration → Data quality) */
		_defTh: function () {
			var c = this._m.getProperty("/settings"), v = this._target.level === "repository" ? c.repositoryThreshold : c.sourceThreshold;
			return { value: v, text: this.text("dqe.th.platform", [v]) };
		},
		/* Whether another Data Steward approves it, as the service will decide: shown before it is sent */
		_why: function (sev, th) {
			if (this._m.getProperty("/settings").approvalFor === "all") { return "all"; }
			return sev === "quarantine" ? "hold" : th < this._defTh().value ? "below" : "";
		},
		_approvalUi: function () {
			var vm = this.viewModel(), c = vm.getProperty("/dqe/cur"), sev = SEVS[c.sevIdx], th = Number(c.threshold), why = this._why(sev, th);
			vm.setProperty("/dqe/cur/below", th < this._defTh().value);
			vm.setProperty("/dqe/cur/needsApp", !!why && c.editable);
			vm.setProperty("/dqe/cur/appText", why ? this.text("dqe.app." + why) : "");
		},
		/* Copy the panel back to the check; a change to an existing test makes it "edited" (a new version on save) */
		_sync: function () {
			var k = this._chk, c = this.viewModel().getProperty("/dqe/cur");
			if (!k || !k.editable) { return; }
			k.ar = c.ar; k.en = c.en; k.params = JSON.parse(JSON.stringify(c.params)); k.threshold = Number(c.threshold); k.severity = SEVS[c.sevIdx] || k.severity;
			k.reason = c.reason;
			if (!k.isNew) { k.edited = true; }
			this.viewModel().setProperty("/dqe/cur/sevHint", this.text("dq.sevHint." + k.severity));
			this._approvalUi();
			this.viewModel().setProperty("/dqe/cur/tryText", "");
			this._ge();
			this._render();
		},
		onProp: function () { this._sync(); },
		onTh: function () { this._sync(); },
		onSev: function () { this._sync(); },
		onPreset: function () {
			var vm = this.viewModel(), k = vm.getProperty("/dqe/cur/params/preset");
			if (k !== "custom") { vm.setProperty("/dqe/cur/params/regex", this._regex(k)); vm.setProperty("/dqe/cur/regexState", "None"); }
			this._sync();
		},
		onRegex: function () {
			var vm = this.viewModel(), ok = true;
			try { new RegExp(vm.getProperty("/dqe/cur/params/regex")); } catch (e) { ok = false; }
			vm.setProperty("/dqe/cur/regexState", ok ? "None" : "Error");
			vm.setProperty("/dqe/cur/params/preset", "custom");
			if (ok) { this._sync(); } else { this.viewModel().setProperty("/dqe/canSave", false); }
		},
		onRemove: function () {
			var f = this._find(this._sel.uid);
			if (!f || !f.chk.isNew) { return; }
			f.col.checks = f.col.checks.filter(function (k) { return k.uid !== f.chk.uid; });
			this._sel.uid = 0;
			this._render();
		},
		onOpenExisting: function () { this.router().navTo("dqTest", { id: this.viewModel().getProperty("/dqe/cur/testId") }); },

		/* The expectation the DQ service will store (Great Expectations 1.x, read only) */
		_ge: function () {
			var k = this._chk, f = this._find(k.uid), col = f ? f.col.key : "", p = k.params, mostly = (k.threshold / 100).toFixed(3).replace(/0+$/, "").replace(/\.$/, ""),
				meta = "meta={\"severity\": \"" + k.severity + "\", \"dimension\": \"" + k.dim + "\"" + (k.testId ? ", \"repoio_test\": \"" + k.testId + "\"" : "") + "}",
				arg = function (s) { return "    " + s + ","; }, c = "column=\"" + col + "\"", out;
			switch (k.check) {
				case "notNull": out = ["ExpectColumnValuesToNotBeNull(", arg(c)]; break;
				case "requiredWhen": out = ["ExpectColumnValuesToNotBeNull(", arg(c), arg("row_condition='" + p.whenCol + "==\"" + p.whenVal + "\"'"), arg("condition_parser=\"great_expectations\"")]; break;
				case "unique": out = ["ExpectColumnValuesToBeUnique(", arg(c)]; break;
				case "inList": out = ["ExpectColumnValuesToBeInSet(", arg(c), arg("value_set=reference_list(\"" + p.list + "\")  # its codes in use, read when it runs")]; break;
				case "pattern": out = ["ExpectColumnValuesToMatchRegex(", arg(c), arg("regex=r\"" + p.regex + "\"")]; break;
				case "length": out = ["ExpectColumnValueLengthsToBeBetween(", arg(c), arg("min_value=" + p.min), arg("max_value=" + p.max)]; break;
				case "range": out = ["ExpectColumnValuesToBeBetween(", arg(c), arg("min_value=" + p.min), arg("max_value=" + p.max)]; break;
				case "notFuture": out = ["ExpectColumnValuesToBeBetween(", arg(c), arg("max_value={\"$PARAMETER\": \"now()\"}")]; break;
				case "rowCount": out = ["ExpectTableRowCountToBeBetween(", arg("min_value=" + p.min), arg("max_value=" + p.max)]; break;
				case "fresh": out = ["ExpectColumnMaxToBeBetween(", arg("column=\"received_at\""), arg("min_value={\"$PARAMETER\": \"now() - timedelta(hours=" + p.hours + ")\"}")]; break;
				default: out = ["# custom expectation"];
			}
			if (["rowCount", "fresh"].indexOf(k.check) < 0 && out.length > 1) { out.push(arg("mostly=" + mostly)); }
			out.push(arg(meta), ")");
			this.byId("dqeGe").setValue("import great_expectations as gx\n\ngx.expectations." + out.join("\n"));
		},

		/* Tried on sample records by the service, with the engine of the stream; the examples come back masked */
		onTry: function () {
			var that = this, T = this.text.bind(this), vm = this.viewModel(), k = this._chk, c = "/dqe/cur/";
			vm.setProperty(c + "trying", true);
			this._say("dqe.try.wait", [], "None", "sap-icon://in-progress");
			var done = function (then) { return function (r) { if (that._chk === k) { vm.setProperty(c + "trying", false); then(r); } }; };
			DqApi.preview(this._input(k, false)).then(done(function (r) {
				if (!r.checked) { that._say(r.sample ? "dqe.try.nothing" : "dqe.try.empty", [that.fmt.num(r.sample)], "None", "sap-icon://message-information"); return; }
				var pass = 100 * (r.checked - r.failed) / r.checked, ok = pass >= k.threshold;
				that._say("dqe.try.result", [that.fmt.num(r.checked), that.fmt.num(r.checked - r.failed), that.fmt.num(r.failed), DQ.pct(pass).replace("%", "")], ok ? "Success" : "Error", ok ? "sap-icon://sys-enter-2" : "sap-icon://error");
				vm.setProperty(c + "tryFails", r.examples.map(function (v) { return { t: v === null || v === "" ? T("qa.empty") : v }; }));
				that._showTry();
			}), done(function (e) {
				vm.setProperty(c + "tryText", (e && e.detail) || T("p.rf.failed"));
				vm.setProperty(c + "tryState", "Error"); vm.setProperty(c + "tryIcon", "sap-icon://error");
				that._showTry();
			}));
		},
		/* The answer is at the end of a panel that scrolls */
		_showTry: function () {
			var o = this.byId("dqeTry");
			setTimeout(function () { if (o.getDomRef()) { o.getDomRef().scrollIntoView({ block: "nearest" }); } }, 50);
		},
		_say: function (key, args, state, icon) {
			var vm = this.viewModel();
			vm.setProperty("/dqe/cur/tryText", this.text(key, args));
			vm.setProperty("/dqe/cur/tryState", state); vm.setProperty("/dqe/cur/tryIcon", icon); vm.setProperty("/dqe/cur/tryFails", []);
		},
		_input: function (k, submit) {
			var col = this._find(k.uid).col;
			return DqApi.input({ target: this._target, column: col.key, check: k.check, ar: k.ar, en: k.en, params: k.params, threshold: k.threshold, severity: k.severity, reason: k.reason }, submit, k.revision);
		},

		/* ---------- save ---------- */
		_changes: function () {
			var out = [];
			(this._cols || []).forEach(function (c) { c.checks.forEach(function (k) { if (k.isNew || k.edited) { out.push({ col: c, chk: k }); } }); });
			return out;
		},
		_state: function () {
			var T = this.text.bind(this), vm = this.viewModel();
			var that = this, def = this._defTh().value, ch = this._changes(), valid = ch.every(function (x) {
				var p = x.chk.params, k = x.chk;
				return k.ar && k.ar.trim() && k.en && k.en.trim() && (k.check !== "pattern" || p.regex) && (k.check !== "inList" || p.list) && (k.check !== "requiredWhen" || (p.whenCol && p.whenVal)) &&
					(k.threshold >= def || (k.reason && k.reason.trim()));
			}), nApp = ch.filter(function (x) { return !!that._why(x.chk.severity, x.chk.threshold); }).length, nNow = ch.length - nApp;
			vm.setProperty("/dqe/canSave", ch.length > 0 && valid);
			vm.setProperty("/dqe/primaryText", nApp && !nNow ? T("dqe.sendApproval", [nApp]) : nApp ? T("dqe.saveMixed", [nNow, nApp]) : T("dqe.activate", [ch.length]));
			vm.setProperty("/dqe/footText", ch.length ? T("dqe.foot.n", [ch.length]) + (valid ? "" : " · " + T("dqe.foot.invalid")) : T("dqe.foot.none"));
		},
		onPrimary: function () { this._save(true); },
		onDraft: function () { this._save(false); },
		/* One call per changed check. When one is refused, those already saved stay saved and the refused one is shown. */
		_save: function (submit) {
			var that = this, T = this.text.bind(this), ch = this._changes(), saved = [];
			this.loading(ch.reduce(function (p, x) {
				return p.then(function () {
					var k = x.chk, input = that._input(k, submit);
					return (k.no ? DqApi.save(k.no, input) : DqApi.create(input)).then(function (t) {
						saved.push(t);
						k.isNew = k.edited = false; k.no = t.id; k.testId = "DQ-" + t.id; k.revision = t.open ? t.open.revision : null;
					}, function (e) { that._sel = { col: x.col.key, uid: k.uid }; throw e; });
				});
			}, Promise.resolve())).then(function () {
				var wait = saved.filter(function (t) { return t.open && t.open.status === "inReview"; }).length, ids = saved.map(function (t) { return "DQ-" + t.id; });
				MessageToast.show(T(!submit ? "dqe.t.draft" : wait === saved.length ? "dqe.t.review" : wait ? "dqe.t.mixed" : "dqe.t.active", [saved.length, ids.join(", ")]));
				if (saved.length === 1) { that.router().navTo("dqTest", { id: ids[0] }, true); } else { that.router().navTo("dqTests", {}, true); }
			}, function (e) {
				that._render();
				MessageBox.error((e && e.detail) || T("p.rf.failed"));
			});
		},
		onCancel: function () {
			var that = this, dirty = this._changes().length, go = function () {
				if (that._edit) { that.router().navTo("dqTest", { id: that._edit.id }, true); } else { that.router().navTo("dqTests", {}, true); }
			};
			if (!dirty) { go(); return; }
			MessageBox.confirm(this.text("dqe.discard"), { onClose: function (a) { if (a === MessageBox.Action.OK) { go(); } } });
		}
	});
});
