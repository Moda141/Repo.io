/*
 * Decision optimisation (ADR-0013) — PROTOTYPE STAND-IN for the server.
 * In the product these answers come from the API (OR-Tools / CP-SAT, server-side):
 *   POST /stewardship/assignment-proposals,
 *   POST /workflows/assignment-proposals (ADR-0019: approval tasks of team steps, the same CP-SAT service).
 * The console never decides: it shows a proposal, and a person applies it (to a draft model version,
 * to the queue, or as normal match decisions). The small problems below are solved exactly by
 * enumeration so that the prototype shows real optimal answers on its sample data.
 */
sap.ui.define([], function () {
	"use strict";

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

	return { sla: sla, assign: assign };
});
