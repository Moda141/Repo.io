/* Models & rules: decision optimisation (ADR-0013, suggestions only, applied to the draft model version) and the
   Splink settings the matching service builds from the model. Split out of ModelsRules.controller.js (CLAUDE.md rule 18);
   mixed into that controller, so `this` is the page's controller. */
sap.ui.define([
	"sap/m/MessageToast",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/TextArea",
	"sap/m/MessageStrip",
	"repoio/console/util/optimise",
	"sap/ui/core/Fragment"
], function (MessageToast, Dialog, Button, TextArea, MessageStrip, Opt, Fragment) {
	"use strict";

	return {
	/* ---------- decision optimisation (ADR-0013): suggestions only, applied to the draft model version ---------- */
	_opt: function () { return this.getOwnerComponent().getModel("optimise"); },
	_frag: function (name) {
		var that = this;
		this._frags = this._frags || {};
		if (!this._frags[name]) {
			this._frags[name] = Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment." + name, controller: this }).then(function (d) {
				that.getView().addDependent(d); return d;
			});
		}
		return Promise.all([this._frags[name], this._opt().dataLoaded()]).then(function (a) { return a[0]; });
	},
	onOptClose: function (oEvent) { oEvent.getSource().getParent().close(); },
	_pct: function (v, d) { return (v * 100).toFixed(d === undefined ? 1 : d); },
	_num1: function (v) { return v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(1); },

	/* §1 Cost-based thresholds per segment */
	onSuggestThresholds: function (oEvent) {
		var that = this, m = this._model(), ctx = oEvent.getSource().getBindingContext("view"), vm = this.viewModel();
		this._frag("ThresholdSuggest").then(function (d) {
			var data = (that._opt().getProperty("/thresholds") || {})[m.repo];
			if (!data) { MessageToast.show(that.text("opt.ts.noLabels", [that._t(m)])); return; }
			var segs = (m.segments || []).filter(function (s) { return data[s.key]; });
			vm.setProperty("/mr/ts", { title: that.text("opt.ts.title", [that._t(m)]), segs: segs.map(function (s) { return { key: s.key, text: that._t(s) }; }),
				seg: ctx && ctx.getProperty("key") && data[ctx.getProperty("key")] ? ctx.getProperty("key") : segs[0].key,
				c: JSON.parse(JSON.stringify(that._opt().getProperty("/costs"))) });
			that._tsCompute();
			d.open();
		});
	},
	onTsChange: function () { this._tsCompute(); },
	_tsCompute: function () {
		var that = this, vm = this.viewModel(), T = this.text.bind(this), ts = vm.getProperty("/mr/ts"), m = this._model(), s = this._seg(m, ts.seg),
			data = this._opt().getProperty("/thresholds/" + m.repo + "/" + ts.seg), bands = this._opt().getProperty("/bands"),
			cur = { review: this._eff(m, s, "review"), auto: m.consolidation.auto ? this._eff(m, s, "autoMerge") : 1 },
			r = Opt.thresholds(data, bands, ts.c, cur), b = r.best, c = r.current, flagged = data.ece > 0.25,
			over = function (e) { return e.reviews > ts.c.capacity + 1e-9 || e.fmRate * 100 > ts.c.fmCeiling + 1e-9; },
			thr = function (v) { return v >= 1 ? T("opt.ts.noAuto") : v.toFixed(2); };
		this._ts = r;
		var rows = [
			{ label: T("opt.ts.review"), cur: thr(c.review), best: b ? thr(b.review) : "—" },
			{ label: T("opt.ts.auto"), cur: thr(c.auto), best: b ? thr(b.auto) : "—" },
			{ label: T("opt.ts.fm"), cur: this._num1(c.fm), best: b ? this._num1(b.fm) : "—", curState: c.fmRate * 100 > ts.c.fmCeiling ? "Error" : "None" },
			{ label: T("opt.ts.fs"), cur: this._num1(c.fs), best: b ? this._num1(b.fs) : "—" },
			{ label: T("opt.ts.reviews"), cur: this._num1(c.reviews), best: b ? this._num1(b.reviews) : "—", curState: c.reviews > ts.c.capacity ? "Error" : "None" },
			{ label: T("opt.ts.fmRate"), cur: this._pct(c.fmRate, 2) + "%", best: b ? this._pct(b.fmRate, 2) + "%" : "—", curState: c.fmRate * 100 > ts.c.fmCeiling ? "Error" : "None" },
			{ label: T("opt.ts.cost"), cur: this._num1(c.cost), best: b ? this._num1(b.cost) : "—", strong: true, bestState: b && b.cost < c.cost - 1e-9 ? "Success" : "None" }
		];
		var note = "", noteType = "None";
		if (!b) { note = T("opt.ts.infeasible"); noteType = "Error"; }
		else if (over(c)) { note = T("opt.ts.curOver", [this._num1(c.reviews), ts.c.capacity, this._pct(c.fmRate, 2), ts.c.fmCeiling]); noteType = "Warning"; }
		else if (b.cost < c.cost - 1e-9) { note = T("opt.ts.saves", [this._num1(c.cost - b.cost), this._pct((c.cost - b.cost) / c.cost, 0)]); noteType = "Success"; }
		else { note = T("opt.ts.same"); noteType = "Information"; }
		if (b && b.review >= this._eff(m, s, "request")) { note += " " + T("opt.ts.raiseRequest", [this._n(this._eff(m, s, "request")), this._n(Math.min(b.review + 0.01, 0.99))]); }
		vm.setProperty("/mr/ts/rows", rows);
		vm.setProperty("/mr/ts/note", note);
		vm.setProperty("/mr/ts/noteType", noteType);
		vm.setProperty("/mr/ts/canApply", !!b && !flagged && (b.review !== c.review || b.auto !== c.auto));
		vm.setProperty("/mr/ts/calText", flagged ? T("opt.ts.calBad", [data.labelled, data.ece.toFixed(2)]) : T("opt.ts.calOk", [data.labelled, data.matches, data.ece.toFixed(2)]));
		vm.setProperty("/mr/ts/calType", flagged ? "Warning" : "Information");
		// Charts: expected cost per day by auto-merge threshold (best review at each), and calibration
		var C = this.colors, rtl = this.isRtl(), pts = r.curve.filter(function (p) { return p.auto >= 0.8; });
		this.byId("tsChart").setOption({
			animation: false, grid: { left: 10, right: 16, top: 16, bottom: 10, containLabel: true },
			xAxis: { type: "category", inverse: rtl, data: pts.map(function (p) { return p.auto >= 1 ? T("opt.ts.noAutoShort") : p.auto.toFixed(2); }),
				axisLabel: { color: C.label, interval: 3 } },
			yAxis: { type: "value", position: rtl ? "right" : "left", axisLabel: { color: C.label }, splitLine: { lineStyle: { color: C.grid } } },
			tooltip: { trigger: "axis", valueFormatter: function (v) { return v === null || v === undefined ? "—" : Math.round(v).toLocaleString("en-US"); } },
			series: [{ type: "line", name: T("opt.ts.cost"), data: pts.map(function (p) { return p.cost === null ? null : Math.round(p.cost * 10) / 10; }), connectNulls: false,
				symbolSize: 4, lineStyle: { color: C.brand, width: 2 }, itemStyle: { color: C.brand },
				markLine: { symbol: "none", label: { color: C.text, formatter: "{b}" }, data: [
					{ name: T("opt.ts.current"), xAxis: pts.findIndex(function (p) { return Math.abs(p.auto - c.auto) < 1e-9; }), lineStyle: { color: C.neutral, type: "dashed" },
						label: { position: "insideStartTop" } },
					b ? { name: T("opt.ts.suggested"), xAxis: pts.findIndex(function (p) { return Math.abs(p.auto - b.auto) < 1e-9; }), lineStyle: { color: C.pos },
						label: { position: "insideEndTop" } } : null
				].filter(function (x) { return x && x.xAxis > -1; }) } }]
		});
		this.byId("tsCal").setOption({
			animation: false, grid: { left: 10, right: 16, top: 12, bottom: 10, containLabel: true },
			xAxis: { type: "value", min: 0.5, max: 1, inverse: rtl, axisLabel: { color: C.label } },
			yAxis: { type: "value", min: 0, max: 1, position: rtl ? "right" : "left", axisLabel: { color: C.label }, splitLine: { lineStyle: { color: C.grid } } },
			tooltip: { trigger: "item" },
			series: [
				{ type: "line", name: T("opt.ts.perfect"), data: [[0.5, 0.5], [1, 1]], symbol: "none", lineStyle: { color: C.neutral, type: "dashed" } },
				{ type: "line", name: T("opt.ts.observed"), data: data.reliability.map(function (x) { return [x.score, x.observed]; }), symbolSize: 6,
					lineStyle: { color: flagged ? C.crit : C.brand }, itemStyle: { color: flagged ? C.crit : C.brand } }
			]
		});
	},
	onTsApply: function () {
		var vm = this.viewModel(), ts = vm.getProperty("/mr/ts"), m = this._model(), s = this._seg(m, ts.seg), b = this._ts.best,
			req = this._eff(m, s, "request");
		s.own = { autoMerge: Math.round(b.auto * 100) / 100, review: Math.round(b.review * 100) / 100, request: b.review >= req ? Math.min(Math.round((b.review + 0.01) * 100) / 100, 0.99) : req };
		this.byId("tsDlg").close();
		MessageToast.show(this.text("opt.ts.applied", [this._t(s)]));
		this.onEdit();
	},

	/* §3 Blocking rule selection within the comparison budget */
	onSuggestBlocking: function () {
		var that = this, m = this._model();
		this._frag("BlockingSuggest").then(function (d) {
			var b = (that._opt().getProperty("/blocking") || {})[m.repo];
			if (!b) { MessageToast.show(that.text("opt.ts.noLabels", [that._t(m)])); return; }
			that._bsBest = Opt.blocking(b);
			that._bsOn = that._bsBest.chosen.slice();
			that._bsCompute();
			d.open();
		});
	},
	_bsKey: function (f) { return f.slice().sort().join("|"); },
	_bsCompute: function () {
		var that = this, vm = this.viewModel(), T = this.text.bind(this), m = this._model(), b = this._opt().getProperty("/blocking/" + m.repo),
			best = this._bsBest, cov = Opt.coverage(b, this._bsOn), cur = m.blocking.map(function (x) { return that._bsKey(x.fields); }),
			curOn = b.candidates.map(function (c) { return cur.indexOf(that._bsKey(c.fields)) > -1; }), curCov = Opt.coverage(b, curOn),
			over = cov.comparisons > b.budget;
		vm.setProperty("/mr/bs", {
			title: T("opt.bs.title", [this._t(m)]), intro: T("opt.bs.intro", [this._int(b.budget), this._int(b.batch), b.truePairs]),
			recall: this._pct(cov.covered / b.truePairs), recallState: cov.covered >= best.covered ? "Success" : "None",
			recallText: T("opt.bs.recallText", [cov.covered, b.truePairs]),
			compText: this._int(cov.comparisons), compPct: Math.min(100, cov.comparisons / b.budget * 100), compState: over ? "Error" : "Success",
			budgetText: T("opt.bs.ofBudget", [this._int(b.budget)]),
			curRecall: this._pct(curCov.covered / b.truePairs), curText: T("opt.bs.curText", [curCov.covered, this._int(curCov.comparisons)]),
			unreach: T("opt.bs.unreach", [b.truePairs - best.reachable, best.reachable - best.covered]),
			canApply: !over && this._bsOn.some(Boolean),
			rows: b.candidates.map(function (c, i) {
				var r = { fields: c.fields };
				that._decorateBlk(r);
				return { i: i, on: !!that._bsOn[i], text: r.text, fieldsText: c.fields.join(" + "), compText: that._int(c.comparisons),
					compState: c.comparisons > b.budget ? "Error" : "None", capText: T("opt.bs.cap", [c.captured.length]),
					suggested: best.chosen[i], current: curOn[i], over: c.comparisons > b.budget };
			})
		});
	},
	onBsToggle: function (oEvent) {
		var i = oEvent.getSource().getBindingContext("view").getProperty("i");
		this._bsOn[i] = oEvent.getParameter("selected");
		this._bsCompute();
	},
	onBsReset: function () { this._bsOn = this._bsBest.chosen.slice(); this._bsCompute(); },
	onBsApply: function () {
		var m = this._model(), b = this._opt().getProperty("/blocking/" + m.repo), on = this._bsOn;
		m.blocking = b.candidates.filter(function (c, i) { return on[i]; }).map(function (c) { return { fields: c.fields.slice() }; });
		this.byId("bsDlg").close();
		MessageToast.show(this.text("opt.bs.applied", [m.blocking.length]));
		this.onEdit();
	},

	/* ---------- the Splink settings the matching service builds from this model (read-only preview) ---------- */
	_splinkText: function (m) {
		/* The Splink settings the stream builds from this model's match rules (repoio-stream rules.py): the same blocking
		   rules, comparisons and starting weights, or the weights learned by the draft's last training when it saved them. */
		var that = this, mt = m.match || {}, types = {}, learned = (this._trWeights || {}).comparisons || {};
		(m.attributes || []).forEach(function (a) { types[a.name] = a.type; });
		var W = { id: [[0.9, 0.1], [0.0002, 0.9998]], similar: [[0.4, 0.3, 0.15, 0.1, 0.05], [0.0002, 0.0005, 0.002, 0.02, 0.9773]],
			agree: [[0.95, 0.05], [0.1, 0.9]], evidence: [[0.8, 0.2], [0.2, 0.8]], evSimilar: [[0.6, 0.25, 0.15], [0.05, 0.15, 0.8]] };
		var mu = function (col, w) {
			var lv = learned[col];
			if (lv && lv.length === w[0].length && lv.every(function (x) { return x.m !== null && x.m !== undefined && x.u !== null && x.u !== undefined; })) {
				return [lv.map(function (x) { return +Number(x.m).toPrecision(4); }), lv.map(function (x) { return +Number(x.u).toPrecision(4); })];
			}
			return w;
		};
		var cfg = function (w, i) { return ".configure(m_probability=" + w[0][i] + ", u_probability=" + w[1][i] + ")"; };
		var plan = function (roles) {
			var p = { ids: [], phones: [], similar: [], agree: [], evidence: [], sep: {} };
			Object.keys(roles || {}).forEach(function (a) {
				var r = roles[a] || {}, cmp = r.compare || "exact";
				if (r.role === "identifier") { (types[a] === "phone" ? p.phones : p.ids).push(a); }
				else if (r.role === "similar") { p.similar.push(a); }
				else if (r.role === "agree") { p.agree.push([a, cmp]); }
				else if (r.role === "evidence") { p.evidence.push([a, cmp]); }
				if (cmp === "overlap") { p.sep[a] = r.separator || ","; }
			});
			return p;
		};
		var agreeSql = function (p) {
			return ["l.blk_seg = r.blk_seg"].concat(p.agree.map(function (x) {
				var c = x[1] === "overlap" ? "ov_" + x[0] : x[0];
				return x[1] === "overlap" ? "(l." + c + " IS NULL OR r." + c + " IS NULL OR len(list_intersect(l." + c + ", r." + c + ")) > 0)"
					: "(l." + c + " IS NULL OR r." + c + " IS NULL OR l." + c + " = r." + c + ")";
			})).join(" AND ");
		};
		var blocking = function (p, cross) {
			var cond = cross ? "l.blk_seg <> r.blk_seg" : agreeSql(p), out = p.ids.map(function (a) { return "        CustomRule(\"l." + a + " = r." + a + " AND " + cond + "\"),"; });
			if (p.phones.length) { out.push("        CustomRule(\"l.blk_phones = r.blk_phones AND " + cond + "\", arrays_to_explode=[\"blk_phones\"]),"); }
			if (p.similar.length && !cross) { out.push("        CustomRule(\"l.blk_words = r.blk_words AND " + cond + "\", arrays_to_explode=[\"blk_words\"]),"); }
			return out;
		};
		var exact = function (col, w) { w = mu(col, w); return ["        cl.CustomComparison(output_column_name=\"" + col + "\", comparison_levels=[",
			"            cll.NullLevel(\"" + col + "\"),", "            cll.ExactMatchLevel(\"" + col + "\")" + cfg(w, 0) + ",",
			"            cll.ElseLevel()" + cfg(w, 1) + ",", "        ]),"].join("\n"); };
		var overlap = function (col, w, sep) { w = mu(col, w); return ["        cl.CustomComparison(output_column_name=\"" + col + "\", comparison_levels=[  # " +
			(sep ? "values split on \"" + sep + "\"" : "the phone set"),
			"            cll.CustomLevel(\"" + col + "_l IS NULL OR " + col + "_r IS NULL OR len(" + col + "_l) = 0 OR len(" + col + "_r) = 0\").configure(is_null_level=True),",
			"            cll.CustomLevel(\"len(list_intersect(" + col + "_l, " + col + "_r)) > 0\", \"share a value\")" + cfg(w, 0) + ",",
			"            cll.ElseLevel()" + cfg(w, 1) + ",", "        ]),"].join("\n"); };
		var text = function (a) { var c = "nm_" + a, w = mu(c, W.similar), stop = (mt.stopwords || {})[a] || [];
			return ["        cl.CustomComparison(output_column_name=\"" + c + "\", comparison_levels=[  # the normalised name" +
				(stop.length ? "; common words left out of the blocking keys: " + stop.join(", ") : ""),
				"            cll.NullLevel(\"" + c + "\"),", "            cll.ExactMatchLevel(\"" + c + "\")" + cfg(w, 0) + ",",
				"            cll.CustomLevel(\"contains(' ' || " + c + "_l || ' ', ' ' || " + c + "_r || ' ') OR contains(' ' || " + c + "_r || ' ', ' ' || " + c + "_l || ' ')\", \"one contains the other\")" + cfg(w, 1) + ",",
				"            cll.JaroWinklerLevel(\"" + c + "\", 0.92)" + cfg(w, 2) + ",", "            cll.JaroWinklerLevel(\"" + c + "\", 0.8)" + cfg(w, 3) + ",",
				"            cll.ElseLevel()" + cfg(w, 4) + ",", "        ]),"].join("\n"); };
		var comparisons = function (p) {
			var out = p.ids.map(function (a) { return exact(a, W.id); });
			if (p.phones.length) { out.push(overlap("blk_phones", W.id)); }
			out = out.concat(p.similar.map(text));
			[[p.agree, W.agree], [p.evidence, W.evidence]].forEach(function (g) {
				g[0].forEach(function (x) {
					if (x[1] === "overlap") { out.push(overlap("ov_" + x[0], g[1], p.sep[x[0]])); }
					else if (x[1] === "similar") { var w = mu(x[0], W.evSimilar); out.push("        cl.JaroWinklerAtThresholds(\"" + x[0] + "\", [0.9]).configure(m_probabilities=" + JSON.stringify(w[0]) + ", u_probabilities=" + JSON.stringify(w[1]) + "),"); }
					else { out.push(exact(x[0], g[1])); }
				});
			});
			return out;
		};
		var roleLine = function (p) {
			return "#   identifiers: " + (p.ids.concat(p.phones).join(", ") || "—") + " · similar: " + (p.similar.join(", ") || "—") +
				" · must agree: " + (p.agree.map(function (x) { return x[0]; }).join(", ") || "—") + " · evidence: " + (p.evidence.map(function (x) { return x[0]; }).join(", ") || "—");
		};
		var base = plan(mt.roles), segs = mt.segments || {}, segKeys = Object.keys(segs),
			prior = (this._trWeights && this._trWeights.prior) || null,
			out = ["# " + this._t(m) + " · " + m.repo + " · " + this.text("mr.ver.short", [m.dirty && m.status === "active" ? Number(m.version) + 1 : m.version]),
				"# Built from the model's match rules, as the stream builds it (repoio-stream rules.py). Weights: " +
					(Object.keys(learned).length ? "learned by training." : "the starting weights (not trained yet)."),
				"from splink import SettingsCreator",
				"from splink.blocking_rule_library import CustomRule",
				"import splink.comparison_library as cl",
				"import splink.comparison_level_library as cll",
				"",
				roleLine(base),
				"settings = SettingsCreator(",
				"    link_type=\"dedupe_only\",  # consolidation: the repository's own records (the request check: link_only)",
				"    unique_id_column_name=\"uid\",",
				"    probability_two_random_records_match=" + (prior ? Number(prior).toPrecision(3) : "PRIOR") + ",  # " + (prior ? "learned" : "the model's configured prior"),
				"    blocking_rules_to_generate_predictions=["].concat(blocking(base, false), ["    ],", "    comparisons=["], comparisons(base),
				["    ],", "    retain_intermediate_calculation_columns=False,", ")"]);
		if (mt.segmentBy) {
			out.push("", "# Segments by " + mt.segmentBy + ": records are compared within their segment (blk_seg); " +
				(base.ids.length || base.phones.length ? "identifiers and phones are also compared across segments:" : "nothing is compared across segments."));
			if (base.ids.length || base.phones.length) { out = out.concat(blocking(base, true).map(function (l) { return "#" + l.slice(1); })); }
			segKeys.forEach(function (v) {
				var r = (segs[v] || {}).roles;
				out.push("#   " + v + ": " + (r && Object.keys(r).length ? "its own roles" : "the model's roles") + (r && Object.keys(r).length ? "\n" + roleLine(plan(r)) : ""));
			});
		}
		out.push("", "# Consolidation: " + (m.consolidation.auto ? "auto-merge >= " + this._n(m.consolidation.autoMerge) + " · " : "no auto-merge · ") + "review >= " + this._n(m.consolidation.review),
			"# Request check: stop >= " + this._n(m.requestCheck.stop) + " · flag for the approver >= " + this._n(m.requestCheck.review));
		return out.join("\n");
	},
	onSplink: function () {
		var that = this, m = this._model(), s = this._splinkText(m);
		var oDlg = new Dialog({
			title: this.text("mr.splinkTitle", [this._t(m)]), contentWidth: "48rem",
			content: [new MessageStrip({ text: this.text("mr.splinkNote"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin"),
				new TextArea({ value: s, editable: false, width: "100%", rows: 26, textDirection: "LTR" }).addStyleClass("repoioMrCode")],
			beginButton: new Button({ text: this.text("mr.copy"), icon: "sap-icon://copy", press: function () {
				try { navigator.clipboard.writeText(s).catch(function () { /* clipboard blocked */ }); } catch (e) { /* clipboard blocked */ }
				MessageToast.show(that.text("mr.t.copied"));
			} }),
			endButton: new Button({ text: this.text("common.close"), press: function () { oDlg.close(); } }),
			afterClose: function () { oDlg.destroy(); }
		});
		this.getView().addDependent(oDlg);
		oDlg.open();
	}
	};
});
