/*
 * Decision optimisation (ADR-0013) — PROTOTYPE STAND-IN for the server.
 * In the product these answers come from the API (OR-Tools / CP-SAT, server-side):
 *   POST /models/{id}/segments/{seg}/threshold-suggestion, POST /models/{id}/blocking-suggestion,
 *   POST /stewardship/assignment-proposals, GET /stewardship/clusters?state=conflict,
 *   POST /workflows/assignment-proposals (ADR-0019: approval tasks of team steps, the same CP-SAT service).
 * The console never decides: it shows a proposal, and a person applies it (to a draft model version,
 * to the queue, or as normal match decisions). The small problems below are solved exactly by
 * enumeration so that the prototype shows real optimal answers on its sample data.
 */
sap.ui.define([], function () {
	"use strict";

	/* Expected daily outcome of a (review, auto-merge) threshold pair on calibrated match rates.
	   Bands at or above `auto` merge, bands from `review` up to `auto` go to review, the rest stay apart.
	   A review is assumed to be decided correctly. */
	function evaluate(seg, bands, review, auto, c) {
		var fm = 0, fs = 0, rv = 0, merged = 0;
		bands.forEach(function (b, i) {
			var v = seg.daily[i] || 0, p = seg.calibrated[i] || 0;
			if (b >= auto - 1e-9) { fm += v * (1 - p); merged += v; } else if (b >= review - 1e-9) { rv += v; } else { fs += v * p; }
		});
		return { review: review, auto: auto, fm: fm, fs: fs, reviews: rv, merged: merged,
			fmRate: merged ? fm / merged : 0, cost: fm * c.falseMerge + fs * c.falseSplit + rv * c.review };
	}

	/* Cost-based thresholds: the pair that minimises the expected daily cost subject to the review capacity and
	   the false-merge ceiling (exhaustive on the 0.01 band grid; auto = 1.00 means "no auto-merge"). */
	function thresholds(seg, bands, c, current) {
		var grid = bands.concat([1]), best = null, feasible = 0, curve = [];
		grid.forEach(function (auto) {
			var bestAt = null;
			grid.forEach(function (review) {
				if (review > auto + 1e-9) { return; }
				var e = evaluate(seg, bands, review, auto, c), ok = e.reviews <= c.capacity + 1e-9 && e.fmRate * 100 <= c.fmCeiling + 1e-9;
				if (!ok) { return; }
				feasible++;
				if (!bestAt || e.cost < bestAt.cost) { bestAt = e; }
				if (!best || e.cost < best.cost - 1e-9) { best = e; }
			});
			curve.push({ auto: auto, cost: bestAt ? bestAt.cost : null });
		});
		return { best: best, feasible: feasible, curve: curve,
			current: current ? evaluate(seg, bands, current.review, current.auto, c) : null };
	}

	/* Blocking: budgeted maximum coverage of the labelled true pairs (exact over all subsets of the candidates).
	   The comparison count of a set is the sum of its rules (an upper bound: Splink removes pairs found twice). */
	function blocking(b) {
		var n = b.candidates.length, best = null;
		for (var mask = 1; mask < (1 << n); mask++) {
			var comps = 0, seen = {}, cov = 0, k = 0;
			for (var i = 0; i < n; i++) {
				if (!(mask & (1 << i))) { continue; }
				k++; comps += b.candidates[i].comparisons;
				b.candidates[i].captured.forEach(function (p) { if (!seen[p]) { seen[p] = 1; cov++; } });
			}
			if (comps > b.budget) { continue; }
			if (!best || cov > best.covered || (cov === best.covered && (k < best.k || (k === best.k && comps < best.comparisons)))) {
				best = { mask: mask, covered: cov, comparisons: comps, k: k };
			}
		}
		var all = {};
		b.candidates.forEach(function (c) { c.captured.forEach(function (p) { all[p] = 1; }); });
		best.reachable = Object.keys(all).length;
		best.chosen = b.candidates.map(function (c, i) { return !!(best.mask & (1 << i)); });
		return best;
	}
	function coverage(b, chosen) {
		var seen = {}, cov = 0, comps = 0;
		b.candidates.forEach(function (c, i) {
			if (!chosen[i]) { return; }
			comps += c.comparisons;
			c.captured.forEach(function (p) { if (!seen[p]) { seen[p] = 1; cov++; } });
		});
		return { covered: cov, comparisons: comps };
	}

	/* Steward assignment proposal. Hard: domain grant, not out of office, segregation of duties (never the
	   requester), daily capacity, existing assignments fixed. Objective (lexicographic): most urgent first
	   (closest to the SLA), then the least loaded eligible steward, then continuity (a steward who already
	   holds a pair on one of the same records). Greedy on this small sample; CP-SAT in the product. */
	function assign(items, stewards, sla, domain) {
		var load = {}, held = {};
		stewards.forEach(function (s) { load[s.name] = 0; held[s.name] = {}; });
		items.forEach(function (it) {
			if (it.assigned && load[it.assigned] !== undefined) {
				load[it.assigned]++;
				(it.recordIds || []).forEach(function (r) { held[it.assigned][r] = 1; });
			}
		});
		var before = Object.assign({}, load), out = [];
		items.filter(function (it) { return !it.assigned; })
			.sort(function (a, b) { return (b.age - a.age) || (b.prob - a.prob); })
			.forEach(function (it) {
				var why = [], cands = stewards.filter(function (s) {
					if (s.domains.indexOf(domain) < 0) { return false; }
					if (s.ooo) { return false; }
					if (it.requester && it.requester === s.name) { why.push("sod"); return false; }
					if ((it.exclude || []).indexOf(s.name) > -1) { why.push("earlier"); return false; }   // ADR-0019: not an earlier approver
					return load[s.name] < s.capacity;
				});
				if (!cands.length) { out.push({ item: it, to: "", reasons: ["capacity"] }); return; }
				cands.sort(function (a, b) {
					var ca = (it.recordIds || []).some(function (r) { return held[a.name][r]; }) ? 1 : 0,
						cb = (it.recordIds || []).some(function (r) { return held[b.name][r]; }) ? 1 : 0;
					return (cb - ca) || (load[a.name] / a.capacity - load[b.name] / b.capacity) || (b.capacity - a.capacity);
				});
				var s = cands[0], cont = (it.recordIds || []).some(function (r) { return held[s.name][r]; });
				load[s.name]++;
				(it.recordIds || []).forEach(function (r) { held[s.name][r] = 1; });
				out.push({ item: it, to: s.name, reasons: [it.delegateFor ? "delegate" : null, it.age >= sla ? "due" : null, cont ? "continuity" : "load"]
					.concat(why).filter(function (r, i, a) { return r && a.indexOf(r) === i; }) });
			});
		return { proposals: out, before: before, after: load };
	}

	/* Correlation clustering of one component: maximise the sum of match weights of pairs placed together,
	   with must-links and cannot-links from steward decisions. Exact over all set partitions (small components;
	   CP-SAT with a time limit in the product, heuristic above the size limit). */
	function cluster(comp) {
		var n = comp.records.length, W = [], i, j;
		for (i = 0; i < n; i++) { W.push([]); for (j = 0; j < n; j++) { W[i].push(0); } }
		comp.edges.forEach(function (e) { W[e.a][e.b] = W[e.b][e.a] = e.w; });
		var must = comp.must || [], cannot = comp.cannot || [], best = null, lab = [];
		function score(l) { var s = 0; for (var a = 0; a < n; a++) { for (var b = a + 1; b < n; b++) { if (l[a] === l[b]) { s += W[a][b]; } } } return s; }
		function ok(l) {
			return must.every(function (m) { return l[m[0]] === l[m[1]]; }) && cannot.every(function (m) { return l[m[0]] !== l[m[1]]; });
		}
		(function rec(k, groups) {           // restricted growth strings enumerate each partition once
			if (k === n) { if (ok(lab)) { var s = score(lab); if (!best || s > best.score) { best = { score: s, labels: lab.slice() }; } } return; }
			for (var g = 0; g <= groups; g++) { lab[k] = g; rec(k + 1, Math.max(groups, g + 1)); }
		})(0, 0);
		return best;
	}
	/* What simple transitive closure would do: join every pair at or above the review threshold. */
	function closure(comp, review) {
		var n = comp.records.length, p = [];
		for (var i = 0; i < n; i++) { p.push(i); }
		function f(x) { while (p[x] !== x) { x = p[x]; } return x; }
		comp.edges.forEach(function (e) { if (e.prob >= review) { p[f(e.a)] = f(e.b); } });
		return comp.records.map(function (r, k) { return f(k); });
	}

	/* ADR-0019 §4: SLA suggestion for an approval step. Not a solver: for each option, the share of past tasks
	   that finished within it; the suggestion is the shortest option that meets the on-time target. */
	function sla(durations, options, target, started) {
		var n = durations.length || 1, best = null;
		var rows = options.map(function (o) {
			var ok = durations.filter(function (h) { return h <= o.hours; }).length, pct = ok / n * 100;
			return { key: o.key, hours: o.hours, onTime: pct, breaches: Math.round(started * (1 - ok / n)) };
		});
		rows.forEach(function (r) { if (!best && r.onTime + 1e-9 >= target) { best = r; } });
		return { rows: rows, best: best };
	}

	return { sla: sla, evaluate: evaluate, thresholds: thresholds, blocking: blocking, coverage: coverage, assign: assign, cluster: cluster, closure: closure };
});
