sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast", "sap/m/MessageBox", "sap/m/Dialog", "sap/m/Button", "sap/m/TextArea", "sap/m/VBox",
	"repoio/console/util/dq", "repoio/console/util/dqApi", "repoio/console/util/directory", "repoio/console/util/semantic"
], function (BaseController, MessageToast, MessageBox, Dialog, Button, TextArea, VBox, DQ, DqApi, Directory, Sem) {
	"use strict";

	var EVERY = 10000;  // while a run waits or works, its result is looked for this often

	/* J10: one data quality test (object page). */
	return BaseController.extend("repoio.console.controller.DqTest", {
		onInit: function () {
			this.viewModel().setProperty("/dqt", {});
			this.router().getRoute("dqTest").attachPatternMatched(this._onMatched, this);
			this.router().attachRouteMatched(function (e) { if (e.getParameter("name") !== "dqTest") { clearTimeout(this._timer); } }, this);
		},
		_onMatched: function (oEvent) {
			var that = this, no = Number(String(oEvent.getParameter("arguments").id).replace(/^DQ-/, ""));
			this._no = no;
			this._fails = { held: 0, records: [] };
			this.viewModel().setProperty("/dqt", {});
			this.loading(Promise.all([DQ.load(this), Directory.me()]).then(function (a) {
				that._m = a[0];
				that._me = a[1];
				return that._read();
			})).then(function () {
				var op = that.byId("op");
				op.setSelectedSection(op.getSections()[0]);
			}, function (e) {
				MessageToast.show(e && e.status === 404 ? that.text("md.t.gone", ["DQ-" + no]) : (e && e.detail) || that.text("p.rf.failed"));
				that.router().navTo("dqTests", {}, true);
			});
		},
		/* The test, then the records behind its last result: those come from the lake, the page does not wait for them */
		_read: function () {
			var that = this, no = this._no;
			clearTimeout(this._timer);
			return DqApi.test(no, DQ.repoOf(this)).then(function (t) {
				if (no !== that._no) { return; }
				t.dim = DQ.check(that._m, t.check).dim;
				that._t = t;
				that._show(t);
				if (t.running) { that._timer = setTimeout(function () { that._read().catch(function () { /* the next opening tries again */ }); }, EVERY); }
				if (t.live) {
					that._failing(null);
					DqApi.failing(no).then(function (f) { if (no === that._no) { that._failing(f); } }, function (e) { if (no === that._no) { that._failing(null, (e && e.detail) || that.text("p.rf.failed")); } });
				}
			});
		},

		/* Readable settings of a check */
		_params: function (t, p) {
			var T = this.text.bind(this), ar = this.lang() === "ar", num = this.fmt.num, none = function (v) { return v === undefined || v === null || v === ""; };
			switch (t.check) {
				case "inList":
					var l = (this._m.getProperty("/refLists") || []).filter(function (x) { return x.key === p.list; })[0];
					return l ? T("dq.p.list", [ar ? l.ar : l.en, l.count]) : p.list;
				case "pattern": return p.regex;
				case "length": case "range": case "rowCount":
					if (none(p.min)) { return T("dq.p.most", [num(p.max)]); }
					if (none(p.max)) { return T("dq.p.least", [num(p.min)]); }
					return t.check === "length" ? p.min === p.max ? T("dq.p.lenEq", [p.min]) : T("dq.p.lenBetween", [p.min, p.max]) : T("dq.p.range", [num(p.min), num(p.max)]);
				case "requiredWhen": return T("dq.p.when", [p.whenCol, p.whenVal]);
				case "fresh": return T("dq.p.fresh", [p.hours]);
				default: return T("dq.p.none");
			}
		},

		_show: function (t) {
			var that = this, T = this.text.bind(this), m = this._m, row = DQ.row(this, m, t), ck = DQ.check(m, t.check), w = DQ.where(this, t),
				l = DQ.last(t), runs = t.runs, passed = runs.filter(function (r) { return r.pass !== null && r.pass >= t.threshold; }).length,
				open = t.open, mine = open && open.author === this._me, steward = Directory.has("STEWARD"),
				f = function (label, value, opt) { return Object.assign({ label: T(label), value: value, dir: "Inherit", person: "", personLbl: "", nav: false }, opt || {}); };
			var fields = [
				f("dq.d.where", w.text + " · " + w.sub, { icon: w.icon, nav: true }),
				f("dq.d.check", row.checkText, { icon: ck.icon }),
				f("dq.d.rule", this._params(t, t.params), t.check !== "pattern" ? {} : { mono: true, dir: "LTR",
					label: T("dq.d.rule") + (t.params.preset && t.params.preset !== "custom" ? " · " + T("dq.preset." + t.params.preset) : "") }),
				f("dq.d.ge", ck.ge, { mono: true, dir: "LTR" }),
				f("dq.d.threshold", ck.level === "table" ? T("dq.d.wholeTable") : T("dq.d.thresholdText", [t.threshold])),
				f("dq.d.sev", row.sevText + " — " + T("dq.sevHint." + t.severity), { icon: row.sevIcon }),
				f("dq.d.dim", row.dimText),
				f("dq.d.schedule", T(t.severity === "warn" ? "dq.sched.nightly" : "dq.sched.stream"))
			];
			if (t.reviewer) { fields.push(f("dq.d.approver", "", { person: t.reviewer })); }
			if (t.reason) { fields.push(f("dqe.f.reason", t.reason)); }
			var known = this.viewModel().getProperty("/dqt/failsLoaded") ? this.viewModel().getProperty("/dqt") : {};
			this.viewModel().setProperty("/dqt", Object.assign({}, known.id === t.id ? { held: known.held, heldText: known.heldText, fails: known.fails, failTitle: known.failTitle, failsLoaded: true } : { fails: [], held: 0, heldText: "—", failTitle: T("dq.s.fails") }, row, {
				subtitle: t.id + " · " + w.text + " · " + w.sub,
				passNum: l && l.pass !== null ? DQ.pct(l.pass).replace("%", "") : "—", failedNum: l && !l.error ? this.fmt.num(l.failed) : "—",
				thText: ck.level === "table" ? T("dq.d.wholeTable") : row.thText,
				checkedText: l && !l.error ? T("dq.ofChecked", [this.fmt.num(l.checked)]) : "", heldSub: T("dq.k.heldSub"),
				passedRuns: runs.length ? String(passed) : "—", runsUnit: runs.length ? T("dq.k.ofRuns", [runs.length]) : "",
				versionText: T("dq.k.version", [t.version, "\u2066" + t.changed + "\u2069"]), // isolated, so RTL keeps the date's order
				runText: t.running ? T("dq.running") : "", errorText: l && l.error ? T("dq.error", [l.error]) : "",
				steward: steward, canDecide: !!(steward && open && open.status === "inReview" && !mine), canEdit: steward && (!open || mine), canDiscard: steward && !!open && (mine || open.status === "draft"),
				nextText: open ? T((t.live ? "dq.n." : "dq.n.first.") + open.status, [open.version, this._person(open.author)]) + (open.note ? " " + T("dq.n.note", [open.note]) : "") : "",
				nextRows: t.next ? this._changes(t) : [],
				fields: fields, hasRuns: runs.length > 0,
				runs: runs.slice().reverse().map(function (r) {
					var res = r.pass === null ? "notRun" : r.pass >= t.threshold ? "pass" : t.severity === "warn" ? "warn" : "fail", s = r.error ? ["Error", "sap-icon://error"] : Sem.of("dq", res);
					return { d: r.d, checkedText: r.error ? "—" : that.fmt.num(r.checked), failedText: r.error ? "—" : that.fmt.num(r.failed), passText: DQ.pct(r.pass),
						resText: r.error ? T("dq.res.error") : r.pass === null ? T("dq.res.empty") : T("dq.res." + res), resState: s[0], resIcon: s[1], kindText: T("dq.kind." + r.kind) };
				}),
				colLabel: t.column || T("dq.f.value"), failHint: T("dq.failHint." + (t.level === "repository" ? t.severity : "source")), history: this._history(t)
			}));
			if (runs.some(function (r) { return r.pass !== null; })) { this._chart(t); }
		},
		_person: function (u) { return "\u2068" + Directory.name(u, this.lang() === "ar") + "\u2069"; },

		/* What the version that waits changes, side by side with the one that runs */
		_changes: function (t) {
			var that = this, T = this.text.bind(this), a = t.live, b = t.open, out = [], add = function (label, x, y, dir) { if (x !== y) { out.push({ label: T(label), from: x || "—", to: y || "—", dir: dir || "Inherit" }); } };
			add("dqe.f.nameAr", a.nameAr, b.nameAr, "RTL");
			add("dqe.f.nameEn", a.nameEn, b.nameEn, "LTR");
			add("dq.d.rule", that._params(t, a.params), that._params(t, b.params), t.check === "pattern" ? "LTR" : "Inherit");
			add("dq.d.threshold", a.threshold + "%", b.threshold + "%", "LTR");
			add("dq.d.sev", T("dq.sev." + a.severity), T("dq.sev." + b.severity));
			add("dqe.f.reason", a.reason, b.reason);
			return out;
		},

		/* The records that failed the last run as they are now, masked by the service; null while they are read */
		_failing: function (f, error) {
			var T = this.text.bind(this), vm = this.viewModel(), that = this;
			if (!f && !error) { if (!vm.getProperty("/dqt/failsLoaded")) { vm.setProperty("/dqt/heldText", "…"); } return; }
			f = f || { held: 0, records: [] };
			vm.setProperty("/dqt/failsLoaded", true);
			vm.setProperty("/dqt/held", f.held);
			vm.setProperty("/dqt/heldText", error ? "—" : f.held ? T("dq.k.heldN", [this.fmt.num(f.held)]) : T("dq.k.heldNone"));
			vm.setProperty("/dqt/failTitle", T("dq.s.fails"));
			if (error) { vm.setProperty("/dqt/failHint", error); }
			vm.setProperty("/dqt/fails", f.records.map(function (r) {
				var s = r.held ? Sem.of("quarantine", "held") : Sem.of("dqSeverity", that._t.severity === "quarantine" ? "flag" : that._t.severity);
				return { name: r.name || "", key: r.sourceKey, value: r.value === null || r.value === "" ? T("qa.empty") : r.value,
					stText: T(r.held ? "dq.f.held" : "dq.f.accepted"), stState: r.held ? s[0] : "None", stIcon: r.held ? s[1] : "" };
			}));
		},

		_history: function (t) {
			var T = this.text.bind(this), h = [], e = function (icon, text, person, by, at) { h.push({ icon: icon, text: text, person: person || "", by: by || "", at: at }); };
			if (t.status === "disabled") { e("sap-icon://media-pause", T("dq.h.paused"), "", "", ""); }
			t.versions.forEach(function (v) {
				var at = DqApi.at(v.updatedAt).slice(0, 16);
				if (v.status === "inReview") { e("sap-icon://pending", T("dq.h.waits", [v.version]), "", v.author, at); }
				else if (v.status === "draft") { e("sap-icon://edit", T(v.note ? "dq.h.back" : "dq.h.draft", [v.version, v.note]), "", v.author, at); }
				else { e(v.approver ? "sap-icon://employee-approvals" : "sap-icon://accept", T(v.approver ? "dq.h.approvedV" : "dq.h.liveV", [v.version]), v.approver, v.author, at); }
			});
			e("sap-icon://add", T("dq.h.createdT"), "", t.createdBy, t.created);
			return h;
		},
		_chart: function (t) {
			var C = this.colors, rtl = this.isRtl(), T = this.text.bind(this), runs = t.runs.filter(function (r) { return r.pass !== null; }),
				col = t.severity === "warn" ? C.crit : C.neg;
			this.byId("dqtChart").setOption({
				animation: false, legend: { top: 0, textStyle: { color: C.label, fontSize: 11 } }, tooltip: { trigger: "axis" },
				grid: { left: 60, right: 60, top: 30, bottom: 24 },
				xAxis: { type: "category", inverse: rtl, data: runs.map(function (r) { return r.d.slice(5, 10); }), axisLabel: { color: C.label, fontSize: 11 }, axisLine: { lineStyle: { color: C.grid } } },
				yAxis: [
					{ type: "value", name: "%", position: rtl ? "right" : "left", min: function (v) { return Math.max(0, Math.floor(Math.min(v.min, t.threshold) - 1)); }, max: 100,
						axisLabel: { color: C.label, fontSize: 11 }, splitLine: { lineStyle: { color: C.grid } } },
					{ type: "value", minInterval: 1, position: rtl ? "left" : "right", axisLabel: { color: C.label, fontSize: 11 }, splitLine: { show: false } }
				],
				series: [
					{ name: T("dq.c.failed"), type: "bar", yAxisIndex: 1, barMaxWidth: 28, data: runs.map(function (r) { return r.failed; }),
						itemStyle: { color: col, opacity: 0.35 } },
					{ name: T("dq.r.pass"), type: "line", data: runs.map(function (r) { return r.pass; }), symbolSize: 6, lineStyle: { color: C.brand, width: 2 }, itemStyle: { color: C.brand },
						markLine: { silent: true, symbol: "none", lineStyle: { color: col, type: "dashed" },
							label: { formatter: T("dq.threshold", [t.threshold]), color: col, fontSize: 11, position: "insideEndTop" }, data: [{ yAxis: t.threshold }] } }
				]
			});
		},

		/* One call, then the page again */
		_do: function (p, toast) {
			var that = this;
			this.loading(p.then(function () { MessageToast.show(toast); return that._read(); })
				.catch(function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); return that._read(); }));
		},
		onBack: function () { this.router().navTo("dqTests"); },
		onEdit: function () { this.router().navTo("dqEdit", { id: this._t.id }); },
		onCopy: function () { this.router().navTo("dqEdit", { id: "new", "?query": { from: this._t.id } }); },
		onRun: function () { this._do(DqApi.run([this._t.no]), this.text("dq.t.queued", [1])); },
		onToggle: function () {
			var on = this._t.status === "disabled";
			this._do(DqApi.pause(this._t.no, !on), this.text(on ? "dq.t.enabled" : "dq.t.disabled", [1]));
		},
		onApprove: function () {
			var that = this, t = this._t;
			MessageBox.confirm(this.text(t.open.severity === "quarantine" ? "dq.q.approveHold" : "dq.q.approve", [t.open.version]), { onClose: function (a) {
				if (a === MessageBox.Action.OK) { that._do(DqApi.approve(t), that.text("dq.t.approved", [t.open.version])); }
			} });
		},
		onReject: function () {
			var that = this, t = this._t,
				area = new TextArea({ width: "100%", rows: 3, maxLength: 500, valueLiveUpdate: true, placeholder: this.text("rd.rejectWhy"), liveChange: function () { ok.setEnabled(!!area.getValue().trim()); } }),
				ok = new Button({ text: this.text("dq.a.reject"), type: "Reject", enabled: false, press: function () {
					dlg.close();
					that._do(DqApi.reject(t, area.getValue().trim()), that.text("dq.t.rejected"));
				} }),
				dlg = new Dialog({ title: this.text("dq.a.reject"), contentWidth: "28rem", content: [new VBox({ items: [area] }).addStyleClass("sapUiSmallMargin")], beginButton: ok,
					endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
		},
		onDiscard: function () {
			var that = this, t = this._t;
			MessageBox.confirm(this.text(t.live ? "dq.q.discard" : "dq.q.delete", [t.open.version]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				if (t.live) { that._do(DqApi.remove(t.no), that.text("dq.t.discarded")); return; }
				DqApi.remove(t.no).then(function () { MessageToast.show(that.text("dq.t.deleted", [1])); that.router().navTo("dqTests", {}, true); },
					function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
			} });
		},
		onQuarantine: function () { this.router().navTo("quarantine", {}); },
		onWhere: function () {
			var t = this._t;
			if (t.level === "source") { this.router().navTo("table", { source: t.source, schema: t.schema, table: t.table }); }
			else { this.router().navTo("repository", { repo: t.repo }); }
		}
	});
});
