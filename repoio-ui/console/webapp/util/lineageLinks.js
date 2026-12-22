/* The source tables linked to a record's source tables (Associations, openspec/changes/source-table-model-view §8), on
   the record's lineage: each linked table a card before the source table it is linked to, a dashed line through
   the "Associations" step to the column it is linked on, and the columns the link brings. Only links the user saved; nothing is guessed, and a
   link is drawn as a relation of the two tables, not as a value this record holds. */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/sourceLogo"], function (api, Logo) {
	"use strict";

	var STEP = "t_link", KEEP = 15000, last = null, at = 0;

	/* the saved links, read once for the records opened within a few seconds; none for a reader without the right */
	function read() {
		if (!last || Date.now() - at > KEEP) {
			at = Date.now();
			last = api.getQuiet("api/v1/source-associations").then(function (r) { return r || []; }, function () { return []; });
		}
		return last;
	}
	function is(t, n) { return t.domain === n.table.domain && t.source === n.table.source; }

	/* L: journey.lineage's answer; its source cards carry table: { domain, source }. Answers L with the links added. */
	function add(L, links, srcName) {
		var nodes = L.nodes.slice(), edges = L.edges.slice(), cards = {};
		L.nodes.forEach(function (n, i) {
			if (!n.table) { return; }
			links.forEach(function (l) {
				var mine = is(l.from, n) ? "from" : is(l.to, n) ? "to" : "", other = mine === "from" ? l.to : l.from, key = "link_" + l.id, own;
				if (!mine) { return; }
				if (!cards[key]) {
					var cols = l.pairs.map(function (p) { return p[mine === "from" ? "to" : "from"]; });
					if (mine === "from") { cols = cols.concat(l.bring || []); }
					cards[key] = { key: key, level: -3, type: "table", system: "csv", path: [srcName(other.source), "raw." + other.domain], name: "raw." + other.domain, from: srcName(other.source),
						logo: Logo.of(other.source), title: "raw." + other.domain, meta: "", badge: "linked", linked: other,
						cols: cols.filter(function (c, k) { return cols.indexOf(c) === k; }).map(function (c) { return [c, "text"]; }) };
					nodes.push(cards[key]);
				}
				// the column the link is on shows on the source card, mapped or not
				own = nodes[i].cols.map(function (c) { return c[0]; });
				var more = l.pairs.map(function (p) { return p[mine]; }).filter(function (c, k, a) { return own.indexOf(c) < 0 && a.indexOf(c) === k; });
				if (more.length) { nodes[i] = Object.assign({}, nodes[i], { cols: nodes[i].cols.concat(more.map(function (c) { return [c, "text"]; })) }); }
				l.pairs.forEach(function (p) {
					var a = p[mine === "from" ? "to" : "from"], b = p[mine];
					edges.push({ from: [key, a], to: [n.key, b], via: STEP, link: b + (p.compare === "fuzzy" ? " \u2248 " : " = ") + a });
				});
			});
		});
		if (Object.keys(cards).length) { nodes.push({ key: STEP, level: -2.5, type: "step", name: "associate", engine: "" }); }
		return Object.assign({}, L, { nodes: nodes, edges: edges });
	}
	/* while the journey plays, a linked table shows with the source card it is linked to */
	function shown(keys, L) {
		var more = L.edges.filter(function (e) { return e.link && keys.indexOf(e.to[0]) > -1; }).map(function (e) { return e.from[0]; });
		return keys.concat(more, more.length ? [STEP] : []);
	}

	return { read: read, add: add, shown: shown };
});
