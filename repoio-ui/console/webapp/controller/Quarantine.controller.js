sap.ui.define([
	"repoio/console/util/live",
	"repoio/console/controller/BaseController",
	"repoio/console/controller/QuarantineActions",
	"repoio/console/util/visualFilter",
	"sap/m/MessageToast",
	"repoio/console/util/semantic",
	"repoio/console/util/gridFit",
	"repoio/console/util/views"
], function (Live, BaseController, Actions, VF, MessageToast, Sem, GridFit, Views) {
	"use strict";

	var LTR = ["mobile_1", "mobile_2", "whatsapp", "email", "account_type", "state_id", "main_territory_id", "territory_1_id", "national_id", "tax_number", "changed"];

	/* J10: Quarantine — records the DQ step held. Reprocessing re-runs standardise → DQ → match for the record (idempotent);
	   the console never edits a golden record. What a steward does with a record is in QuarantineActions.js. */
	return BaseController.extend("repoio.console.controller.Quarantine", Object.assign({}, Actions, {
		onInit: function () {
			GridFit.attach(this.byId("qaTable"));
			this.viewModel().setProperty("/qa", { layout: "OneColumn", f: { q: "", repo: "", src: [], status: [], severity: "", rules: [] }, filterMode: "compact", it: {}, selCount: 0, page: 1, size: 50 });
			this.router().getRoute("quarantine").attachPatternMatched(this._onMatched, this);
			this.router().attachRouteMatched(function (e) { this._away = e.getParameter("name") !== "quarantine"; }, this);
			this.followWidth("/qa/layout");
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "quarantine", button: "qaViews", routes: ["quarantine"], paths: ["/qa/f"], after: function () { this._reload(); } });
		},
		_onMatched: function (oEvent) {
			this._vw.enter();
			this._away = false;
			var that = this, a = oEvent.getParameter("arguments") || {}, oS = this.getOwnerComponent().getModel("stewardship"), oR = this.getOwnerComponent().getModel("rules");
			Promise.all([oS.dataLoaded(), oR.dataLoaded(), this.data().dataLoaded ? this.data().dataLoaded() : null]).then(function () {
				var first = !that._cfg;
				if (first) {
					var d = JSON.parse(JSON.stringify(oS.getData()));
					that._cfg = d; that._q = d.quarantine || []; that._all = d.quarantineTotals || {}; that._qt = that._all;
					that.viewModel().setProperty("/qa/page", 1);
				}
				(first ? that._load() : Promise.resolve()).then(function () {
					if (a.id) { that._open(a.id); } else { that._openId = null; that.viewModel().setProperty("/qa/layout", "OneColumn"); that._refresh(); }
				});
			});
		},
		_ar: function () { return this.lang() === "ar"; },
		_t: function (o) { return o ? (this._ar() ? o.ar || o.en : o.en || o.ar) : ""; },
		_rule: function (k, d) {
			var all = (this._cfg.rules || []).filter(function (r) { return r.key === k; });
			return all.filter(function (r) { return !d || r.domain === d; })[0] || all[0] || { key: k, col: "", cols: [] };
		},
		/* the columns a rule reads, and the held record's values of them (masked by the service) */
		_ruleCols: function (r) { return (r.cols && r.cols.length ? r.cols : [r.col]).filter(Boolean); },
		_ruleVal: function (x, r) {
			var v = this._ruleCols(r).map(function (c) { var y = (x.values || {})[c]; return y === null || y === undefined || y === "" ? "" : (r.cols.length > 1 ? c + ": " : "") + y; })
				.filter(Boolean).join(" · ");
			return v || this.text("qa.empty");
		},
		_srcName: function (id) { var s = (this.data().getProperty("/sources") || {})[id]; return s ? s.name : id; },
		_repoName: function (id) { var r = (this.data().getProperty("/repos") || {})[id]; return r ? r.name : id; },
		_col: function (repo, k) {
			var c = (this.getOwnerComponent().getModel("rules").getProperty("/repoColumns/" + repo) || []).filter(function (x) { return x.col === k; })[0];
			return c ? this._t(c) : k;
		},
		_status: function (q) {
			return Sem.of("quarantine", q.status);
		},
		_pending: function (q) { return q.status === "pending"; },
		_dir: function (c) { return LTR.indexOf(c) > -1 || /mobile|phone|tax|email|_id$|code/.test(c) ? "LTR" : "Inherit"; },

		_refresh: function () {
			var that = this, f = this.viewModel().getProperty("/qa/f"), T = this.text.bind(this), checked = this._checked || {};
			var rows = this._q.filter(function (x) { return that._match(x); }).map(function (x) {
				var r = that._rule(x.rule, x.domain), st = that._status(x);
				return { id: x.id, name: x.record.name || T("qa.noName"), src: that._srcName(x.source) + " · " + x.sourceKey + " · " + that._repoName(x.repo),
					ruleText: that.label("go.dq.", x.rule), more: x.also.length ? T("qa.more", [x.also.length]) : "", col: that._ruleCols(r).join(", "), value: that._ruleVal(x, r),
					run: x.run, statusText: T("qa.st." + x.status), statusState: st[0], statusIcon: st[1], held: T("qa.heldAt", [x.held]),
					highlight: x.status === "held" ? "None" : st[0], checked: !!checked[x.id], navigated: x.id === that._openId,
					short: that.label("go.dq.", x.rule) + " · " + that._ruleVal(x, r), statusShort: T("qa.stShort." + x.status) };
			});
			this._header(rows, f, T);
		},
		/* One page from the server (50 held records); search, rule, severity, source and repository filter there. The
		   status filter (waiting for a second steward) applies to the page, as those decisions live in the control plane. */
		_load: function (quiet) {
			var that = this, vm = this.viewModel(), f = vm.getProperty("/qa/f"), size = vm.getProperty("/qa/size") || 50, page = vm.getProperty("/qa/page") || 1,
				rules = f.rules.slice();
			if (f.severity) {
				var sev = (this._cfg.rules || []).filter(function (r) { return r.severity === f.severity; }).map(function (r) { return r.key; });
				rules = rules.length ? rules.filter(function (k) { return sev.indexOf(k) > -1; }) : sev;
				if (!rules.length) { rules = ["-"]; }
			}
			var params = { rule: rules, source: f.src, q: (f.q || "").trim() },
				doms = Object.keys(this._all).filter(function (d) { return that._all[d].total > 0 && (!f.repo || that._all[d].repo === f.repo); }),
				seq = ++this._seq || (this._seq = 1);
			if (!quiet) { this.getView().setBusy(true); }
			var counts = doms.length > 1 ? Promise.all(doms.map(function (d) { return Live.quarantinePage(d, 0, 1, params); })) : Promise.resolve(null);
			return counts.then(function (c) {
				// the page's slice of each domain, the domains one after another
				var start = (page - 1) * size, at = 0, calls = [];
				doms.forEach(function (d, i) {
					var n = c ? c[i].totals.total : Infinity, from = Math.max(0, start - at), take = Math.min(size - calls.reduce(function (m, x) { return m + x.take; }, 0), n - from);
					if (take > 0 && from < n) { calls.push({ d: d, from: from, take: take }); }
					at += c ? n : 0;
				});
				if (!doms.length) { return []; }
				return Promise.all((calls.length ? calls : [{ d: doms[0], from: 0, take: size }]).map(function (x) {
					return Live.quarantinePage(x.d, x.from, x.take, params).then(function (r) {
						var others = (that._cfg.rules || []).filter(function (y) { return y.domain !== x.d; });
						if ((r.rules || []).length) { that._cfg.rules = others.concat(r.rules); }
						return { d: x.d, r: r };
					});
				})).then(function (got) {
					var qt = {};
					doms.forEach(function (d, i) { if (c) { qt[d] = c[i].totals; } });
					got.forEach(function (g) { qt[g.d] = g.r.totals; });
					return { qt: qt, items: got.reduce(function (a, g) { return a.concat(g.r.items); }, []) };
				});
			}).then(function (res) {
				if (seq !== that._seq) { return; }  // a newer filter or page was asked for meanwhile
				that.getView().setBusy(false);
				that._q = res.items || [];
				that._qt = res.qt || {};
				var none = !params.q && !f.src.length && !rules.length && !f.repo;
				if (none) { Object.keys(that._qt).forEach(function (d) { that._all[d] = Object.assign({}, that._all[d], that._qt[d]); }); }
				that._again();
				that._refresh();
			}, function () {
				if (seq !== that._seq) { return; }
				that.getView().setBusy(false);
				MessageToast.show(that.text("p.rf.failed"));
			});
		},
		/* The open record after a read: shown as it is now, or closed because it passed or was discarded */
		_again: function () {
			var id = this._openId, x = id && this._find(id);
			if (!id) { return; }
			if (x) { this._show(x); return; }
			if (this.viewModel().getProperty("/qa/it/actions") !== "pending") { return; } // on another page of the list, still held
			MessageToast.show(this.text("qa.t.done", [id]));
			this.onClose();
		},
		_count: function () {
			var that = this;
			return Object.keys(this._qt || {}).reduce(function (n, d) { return n + (that._qt[d].total || 0); }, 0);
		},
		_sum: function (key) {
			var that = this, m = {};
			Object.keys(this._qt || {}).forEach(function (d) { var b = that._qt[d][key] || {}; Object.keys(b).forEach(function (k) { m[k] = (m[k] || 0) + b[k]; }); });
			return m;
		},
		onPage: function (oEvent) {
			this.viewModel().setProperty("/qa/size", oEvent.getParameter("pageSize") || 50);
			this.viewModel().setProperty("/qa/page", oEvent.getParameter("page"));
			this._load();
		},
		/* A filter change goes back to the first page; typing in search waits for a pause. */
		_reload: function () { this.viewModel().setProperty("/qa/page", 1); this._load(); },
		onSearch: function () {
			var that = this;
			clearTimeout(this._typing);
			this._typing = setTimeout(function () { that._reload(); }, 350);
		},
		/* skip: the dimension a visual filter card counts, so each card shows the other filters applied (ALP behaviour). */
		_match: function (x, skip) {
			var f = this.viewModel().getProperty("/qa/f"), q = (f.q || "").trim().toLowerCase(), r = this._rule(x.rule, x.domain);
			if (q && [x.id, x.record.name, x.sourceKey, this._ruleVal(x, r)].join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			if (f.repo && x.repo !== f.repo) { return false; }
			if (skip !== "src" && f.src.length && f.src.indexOf(x.source) < 0) { return false; }
			if (skip !== "status" && f.status.length && f.status.indexOf(x.status) < 0) { return false; }
			if (f.severity && r.severity !== f.severity) { return false; }
			if (skip !== "rules" && f.rules.length && f.rules.indexOf(x.rule) < 0) { return false; }
			return true;
		},
		/* The list title, value lists, summary and visual filter cards. */
		_header: function (rows, f, T) {
			var that = this, vm = this.viewModel();
			this.putRows("/qa/rows", rows);
			this._syncSelection();
			// The table shows one page; the title and the pager count what the filters match on the server, the summary
			// every held record
			var count = this._count(), all = Object.keys(this._all || {}).reduce(function (n, d) { return n + (that._all[d].total || 0); }, 0);
			vm.setProperty("/qa/listTitle", T("qa.list", [this.fmt.num(count)]));
			vm.setProperty("/qa/count", count);
			var repos = {}, srcs = this._sum("bySource");
			Object.keys(this._all || {}).forEach(function (d) { if (that._all[d].total && that._all[d].repo) { repos[that._all[d].repo] = 1; } });
			this._q.forEach(function (x) { repos[x.repo] = 1; srcs[x.source] = 1; });
			(vm.getProperty("/qa/f/src") || []).forEach(function (k) { srcs[k] = 1; });
			vm.setProperty("/qa/repos", [{ key: "", text: T("gr.st.all") }].concat(Object.keys(repos).map(function (k) { return { key: k, text: that._repoName(k) }; })));
			vm.setProperty("/qa/srcs", Object.keys(srcs).map(function (k) { return { key: k, text: that._srcName(k) }; }));
			var oldest = Object.keys(this._all || {}).map(function (k) { return that._all[k].oldest; }).filter(Boolean).sort()[0]
				|| this._q.map(function (x) { return x.held; }).sort()[0] || "";
			vm.setProperty("/qa/summary", T("qa.summary", [this.fmt.num(all), oldest.slice(0, 10)]));
			var n = f.src.length + f.status.length + f.rules.length + (f.repo ? 1 : 0) + (f.severity ? 1 : 0);
			vm.setProperty("/qa/active", n);
			vm.setProperty("/qa/clearText", T("md.clear", [n]));
			var known = (this._cfg.rules || []).map(function (r) { return r.key; }),
				seen = Object.keys(this._sum("byRule")).concat(f.rules).filter(function (k, i, a) { return k && known.indexOf(k) < 0 && a.indexOf(k) === i; });
			vm.setProperty("/qa/ruleList", known.concat(seen).map(function (k) { return { key: k, text: that.label("go.dq.", k) }; }));
			this._charts();
			var one = f.rules.length === 1 ? f.rules[0] : "";
			vm.setProperty("/qa/byRuleText", one ? T("qa.a.byRule", [this.label("go.dq.", one), this.fmt.num(this._sum("byRule")[one] || 0)]) : "");
			this._selState();
		},
		_selState: function () {
			var that = this, n = Object.keys(this._checked || {}).filter(function (k) { return that._checked[k]; }).length;
			this.viewModel().setProperty("/qa/selCount", n);
			this.viewModel().setProperty("/qa/batchText", this.text("qa.a.reprocessN", [n]));
		},
		onFilter: function () { this._reload(); },
		/* Visual filter cards: held by rule, by status, by source system. */
		_charts: function () {
			var that = this, f = this.viewModel().getProperty("/qa/f"), C = this.colors, T = this.text.bind(this),
				cnt = function (dim, keyOf) { var m = {}; that._q.filter(function (x) { return that._match(x, dim); }).forEach(function (x) { var k = keyOf(x); m[k] = (m[k] || 0) + 1; }); return m; },
				rules = this._sum("byRule"), st = cnt("status", function (x) { return x.status; }), src = this._sum("bySource"),
				known = (this._cfg.rules || []).map(function (r) { return r.key; }),
				ruleKeys = known.concat(Object.keys(rules).filter(function (k) { return k && known.indexOf(k) < 0; }));
			this.byId("vfQaRule").setOption(VF.hbar(this, ruleKeys.map(function (k) {
				var r = that._rule(k);
				return { key: k, name: that.label("go.dq.", k), value: rules[k] || 0, color: r.severity === "warning" ? C.crit : C.neg };
			}).filter(function (x) { return x.value || f.rules.indexOf(x.key) > -1; }).sort(function (a, b) { return b.value - a.value; }).slice(0, 5), f.rules, { labelWidth: 150, empty: T("qa.none") }), true);
			this.byId("vfQaStatus").setOption(VF.donut(this, [["held", C.neg], ["pending", C.info]].map(function (s2) {
				return { key: s2[0], name: T("qa.st." + s2[0]), value: st[s2[0]] || 0, color: s2[1] };
			}).filter(function (x) { return x.value || f.status.indexOf(x.key) > -1; }), f.status));
			this.byId("vfQaSrc").setOption(VF.hbar(this, Object.keys(src).sort(function (a, b) { return src[b] - src[a]; }).map(function (k) {
				return { key: k, name: that._srcName(k), value: src[k], color: C.brand };
			}), f.src, { labelWidth: 110, empty: T("qa.none") }), true);
		},
		onVfSelect: function (oEvent) {
			var d = oEvent.getParameter("data"), dim = oEvent.getSource().data("dim"), vm = this.viewModel();
			if (!d || !d.key) { return; }
			vm.setProperty("/qa/f/" + dim, VF.toggle(vm.getProperty("/qa/f/" + dim), d.key));
			if (dim === "status") { this._refresh(); } else { this._reload(); }
		},
		onClear: function () {
			var vm = this.viewModel();
			vm.setProperty("/qa/f", { q: vm.getProperty("/qa/f/q"), repo: "", src: [], status: [], severity: "", rules: [] });
			this._reload();
		},
		/* The grid table selects by row index on the page */
		onSelectRows: function () {
			if (this._syncingSel) { return; }
			var that = this, rows = this.viewModel().getProperty("/qa/rows") || [], on = {};
			this.byId("qaTable").getSelectedIndices().forEach(function (i) { if (rows[i]) { on[rows[i].id] = true; } });
			this._checked = this._checked || {};
			rows.forEach(function (r) { that._checked[r.id] = !!on[r.id]; });
			this._selState();
		},
		_syncSelection: function () {
			var t = this.byId("qaTable"), rows = this.viewModel().getProperty("/qa/rows") || [], want = [];
			rows.forEach(function (r, i) { if (r.checked) { want.push(i); } });
			if (JSON.stringify(want) === JSON.stringify(t.getSelectedIndices())) { return; }
			this._syncingSel = true;
			t.clearSelection();
			want.forEach(function (i) { t.addSelectionInterval(i, i); });
			this._syncingSel = false;
		},
		onRowNav: function (oEvent) { this.router().navTo("quarantine", { id: oEvent.getParameter("row").getBindingContext("view").getProperty("id") }); },
		onCellClick: function (oEvent) {
			var c = oEvent.getParameter("rowBindingContext");
			if (c) { this.router().navTo("quarantine", { id: c.getProperty("id") }); }
		},

		/* ---------- one record ---------- */
		onOpen: function (oEvent) { this.router().navTo("quarantine", { id: oEvent.getSource().getBindingContext("view").getProperty("id") }); },
		_find: function (id) { return this._q.filter(function (x) { return x.id === id; })[0]; },
		_open: function (id) {
			var x = this._find(id), vm = this.viewModel();
			if (!x) { MessageToast.show(this.text("md.t.gone", [id])); this.router().navTo("quarantine", {}, true); return; }
			this._openId = id;
			if (vm.getProperty("/qa/layout") === "OneColumn") { vm.setProperty("/qa/layout", this.openLayout()); }
			this.byId("qaQueue").setHeaderExpanded(false); // the queue column is narrow while a record is open
			this._show(x);
			this._refresh();
		},
		_show: function (x) {
			var that = this, T = this.text.bind(this), rules = [x.rule].concat(x.also),
				bad = rules.reduce(function (a, k) { return a.concat(that._ruleCols(that._rule(k, x.domain))); }, []), seen = Object.assign({}, x.values || {}, x.record),
				st = this._status(x), pending = this._pending(x);
			var history = [{ icon: "sap-icon://locked", text: T("qa.h.held", [this.label("go.dq.", x.rule), x.run]), at: x.held }].concat(x.decisions.slice().reverse().map(function (d) {
				return { icon: d.failed ? "sap-icon://alert" : "sap-icon://synchronize", text: T(d.failed ? "qa.h.failed" : "qa.h.tried", [T("qa.how." + d.action), d.by, d.note ? " (" + d.note + ")" : ""]), at: d.at };
			}));
			this.viewModel().setProperty("/qa/it", {
				id: x.id, name: x.record.name || T("qa.noName"), subtitle: x.id + " · " + this._repoName(x.repo), run: T("qa.openRun", [x.run]),
				facts: [{ label: T("gr.f.src"), value: this._srcName(x.source) }, { label: T("go.c.key"), value: x.sourceKey, dir: "LTR" },
					{ label: T("qa.c.held"), value: x.held, dir: "LTR" }, { label: T("qa.c.attempts"), value: String(x.decisions.length + 1) }],
				statusText: T("qa.st." + x.status), statusState: st[0], statusIcon: st[1],
				strip: pending ? T("qa.strip.pending", [T("qa.how." + x.pending)]) : T(x.decisions.length ? "qa.strip.again" : "qa.strip.held"),
				stripType: x.decisions.length && !pending ? "Warning" : "Information",
				checks: rules.map(function (k) {
					var r = that._rule(k, x.domain);
					return { text: that.label("go.dq.", k), ge: r.ge, col: that._ruleCols(r).join(", "), value: that._ruleVal(x, r), expect: r.expect, severity: r.severity,
						sevText: r.severity ? T("qa.sev." + r.severity) : "" };
				}),
				fields: Object.keys(seen).concat(bad.filter(function (k) { return !(k in seen); })).filter(function (k) { return ["source", "id"].indexOf(k) < 0 && (seen[k] || bad.indexOf(k) > -1); }).map(function (k) {
					return { col: k, label: k === "changed" ? T("md.changedInSource") : that._col(x.repo, k), value: seen[k] || T("qa.empty"), bad: bad.indexOf(k) > -1,
						dir: that._dir(k) };
				}),
				history: history,
				actions: pending ? "pending" : "held",
				footNote: T("qa.foot")
			});
		},

		/* ---------- navigation ---------- */
		onRun: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("view"), id = o && o.getProperty("run") && o.getPath().indexOf("/qa/rows") === 0 ? o.getProperty("run") : (this._find(this._openId) || {}).run;
			this.router().navTo("jobRun", { runId: id });
		},
		onRuns: function () { this.router().navTo("jobs"); },
		onRule: function () { this.router().navTo("page", { key: "testCases" }); },
		onClose: function () {
			this._openId = null;
			this.viewModel().setProperty("/qa/layout", "OneColumn");
			this.byId("qaQueue").setHeaderExpanded(false); // filters stay closed until the user opens them
			this.router().navTo("quarantine", {}, true);
		},
		onFull: function () {
			var vm = this.viewModel();
			vm.setProperty("/qa/layout", vm.getProperty("/qa/layout") === "MidColumnFullScreen" ? "TwoColumnsMidExpanded" : "MidColumnFullScreen");
		},
		_step: function (d) {
			var rows = this.viewModel().getProperty("/qa/rows"), i = rows.findIndex(function (r) { return r.id === this._openId; }.bind(this)), n = rows[i + d];
			if (n) { this.router().navTo("quarantine", { id: n.id }, true); }
		},
		onPrev: function () { this._step(-1); },
		onNext: function () { this._step(1); }
	}));
});
