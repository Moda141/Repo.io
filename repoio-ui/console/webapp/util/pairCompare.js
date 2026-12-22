/* Two records of a possible duplicate, compared attribute by attribute for the steward (openspec/changes/
   match-rules-in-model §6): what is the same, what is similar and how much, what differs. This explains the pair to a
   person; whether it is a pair, and its probability, stay the matching engine's (Splink). */
sap.ui.define([], function () {
	"use strict";

	/* as the stream normalises a name (standardise.py): letters written several ways count as one */
	function norm(v) {
		return String(v === null || v === undefined ? "" : v).toLowerCase().replace(/[\u064b-\u0652\u0640]/g, "").replace(/[\u0623\u0625\u0622]/g, "\u0627")
			.replace(/\u0649/g, "\u064a").replace(/\u0629/g, "\u0647").replace(/\s+/g, " ").trim();
	}
	/* Jaro-Winkler, 0 to 1 */
	function likeness(a, b) {
		if (a === b) { return 1; }
		var w = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1), used = [], x = [], m = 0, i, j;
		for (i = 0; i < a.length; i++) {
			for (j = Math.max(0, i - w); j < Math.min(b.length, i + w + 1); j++) {
				if (!used[j] && a[i] === b[j]) { used[j] = true; x.push(a[i]); m++; break; }
			}
		}
		if (!m) { return 0; }
		var y = b.split("").filter(function (c, k) { return used[k]; }), t = x.filter(function (c, k) { return c !== y[k]; }).length / 2,
			s = (m / a.length + m / b.length + (m - t) / m) / 3, p = 0;
		while (p < 4 && a[p] && a[p] === b[p]) { p++; }
		return s + p * 0.1 * (1 - s);
	}
	/* the least alike word decides: "منه محمود" and "منه محمد" are as alike as محمود and محمد */
	function words(a, b) {
		var x = a.split(" "), y = b.split(" "), n = Math.min(x.length, y.length), least = 1;
		for (var i = 0; i < n; i++) { least = Math.min(least, likeness(x[i], y[i])); }
		return least;
	}
	function parts(v) { return norm(v).split(/[,;\u060c]/).map(function (s) { return s.trim(); }).filter(Boolean); }

	return {
		norm: norm, likeness: likeness, words: words,
		/* a: { name, type }; x, y: the two values; phones: every phone of the other record.
		   Answers { level: same | similar | shared | different | oneSide | hidden | none, pct } */
		one: function (a, x, y, phones) {
			var p = norm(x), q = norm(y);
			if (!p && !q) { return { level: "none" }; }
			if (!p || !q) { return { level: "oneSide" }; }
			if (p.indexOf("\u2022") > -1 || q.indexOf("\u2022") > -1) { return { level: "hidden" }; }  // masked: nothing is claimed about it
			if (p === q) { return { level: "same" }; }
			if (a.type === "phone") { return { level: (phones || []).some(function (v) { return norm(v) === p; }) ? "shared" : "different" }; }
			var ps = parts(x), qs = parts(y);
			if (ps.length + qs.length > 2 && ps.some(function (v) { return qs.indexOf(v) > -1; })) { return { level: "shared" }; }
			// only words are ever "similar": two numbers (a phone, an ID) are the same or they differ
			if ((a.type === "name" || a.type === "text") && !/^[+\d\s().@-]+$/.test(p) && !/^[+\d\s().@-]+$/.test(q)) {
				var s = words(p, q);
				if (s >= 0.85) { return { level: "similar", pct: Math.min(99, Math.round(s * 100)) }; }
			}
			return { level: "different" };
		}
	};
});
