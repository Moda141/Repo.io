/* Models & rules: suggested thresholds (ADR-0013, suggestions only, applied to the draft model version) and the
   Splink settings the matching service builds from the model. Split out of ModelsRules.controller.js (CLAUDE.md rule 18);
   mixed into that controller, so `this` is the page's controller. */
sap.ui.define([
	"sap/m/MessageToast",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/TextArea",
	"sap/m/MessageStrip",
	"repoio/console/util/live",
	"sap/ui/core/Fragment"
], function (MessageToast, Dialog, Button, TextArea, MessageStrip, Live, Fragment) {
	"use strict";

	return {
	/* ---------- suggested thresholds (openspec/changes/threshold-suggestion): the service computes them from the pairs
	   stewards decided; applying fills the draft's two thresholds, nothing else ---------- */
	onSuggestThresholds: function () {
		var that = this, vm = this.viewModel();
		this._tsDlg = this._tsDlg || Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.ThresholdSuggest", controller: this }).then(function (d) {
			that.getView().addDependent(d);
			return d;
		});
		vm.setProperty("/mr/ts", { wrongMerge: 10, missed: 5, busy: true, rows: [] });
		this._tsDlg.then(function (d) { d.open(); that.onTsChange(); });
	},
	onTsChange: function () {
		var that = this, vm = this.viewModel(), ts = vm.getProperty("/mr/ts"), m = this._model(), asked = this._tsAsked = {};
		vm.setProperty("/mr/ts/busy", true);
		// compared with the thresholds on the page, saved or not
		Live.thresholdSuggestion(m.apiId, { wrongMerge: ts.wrongMerge, missed: ts.missed, review: m.consolidation.review, autoMerge: m.consolidation.autoMerge }).then(function (r) {
			if (that._tsAsked === asked) { that._tsShow(r); }
		}, function (e) {
			if (that._tsAsked === asked) { vm.setProperty("/mr/ts", Object.assign({}, ts, { busy: false, rows: [], best: null, note: (e && e.detail) || that.text("p.rf.failed"), noteType: "Error" })); }
		});
	},
	_tsShow: function (r) {
		var vm = this.viewModel(), T = this.text.bind(this), n = this.fmt.num, b = r.suggested, c = r.current, ok = r.state === "ok", all = (r.confirmed || 0) + (r.rejected || 0),
			same = ok && b.review === c.review && b.autoMerge === c.autoMerge,
			row = function (key, f) { return { label: T("opt.ts." + key), cur: f(c), best: ok ? f(b) : "\u2014" }; },
			notes = { not_trained: ["Warning"], few_decisions: ["Warning", n(all), r.needed, r.neededOfEach, n(r.confirmed || 0), n(r.rejected || 0)], poor_likelihood: ["Warning", r.gap],
				no_evidence_in_range: ["Warning"], ok: same ? ["Information"] : ["Success", n(ok ? c.cost - b.cost : 0)] }[r.state];
		vm.setProperty("/mr/ts", Object.assign({}, vm.getProperty("/mr/ts"), {
			busy: false, best: same || !ok ? null : b, evidence: ok ? T("opt.ts.evidence", [n(all), n(r.confirmed), n(r.rejected)]) : "",
			note: T("opt.ts.st." + (same ? "same" : r.state), notes.slice(1)), noteType: notes[0],
			rows: !c ? [] : [row("auto", function (o) { return o.autoMerge.toFixed(2); }), row("review", function (o) { return o.review.toFixed(2); }),
				row("fm", function (o) { return n(o.wrongMerges); }), row("fs", function (o) { return n(o.missedDuplicates); }),
				row("reviews", function (o) { return n(o.reviews); }), row("cost", function (o) { return n(o.cost); })]
		}));
	},
	onTsApply: function () {
		var vm = this.viewModel(), b = vm.getProperty("/mr/ts/best");
		vm.setProperty("/mr/m/consolidation/review", b.review);
		vm.setProperty("/mr/m/consolidation/autoMerge", b.autoMerge);
		this.byId("tsDlg").close();
		this.onEdit();
		MessageToast.show(this.text("opt.ts.applied"));
	},
	onTsClose: function () { this.byId("tsDlg").close(); },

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
		out.push("", "# Consolidation: auto-merge >= " + this._n(m.consolidation.autoMerge) + " · review >= " + this._n(m.consolidation.review));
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
