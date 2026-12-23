sap.ui.define([], function () {
	"use strict";
	/* Reads a model's survivorship rules (openspec/changes/survivorship-per-attribute) to show them: which rule an attribute
	   follows, the order it gives, and the value a merge would keep. The stream decides (repoio_stream.survivorship); this
	   shows the same order. model.survivorship: { priority: [source], attributes: { name: rule }, groups: [group] } */
	function of(model) { return (model && model.survivorship) || { priority: [] }; }
	function groupOf(model, col) { return (of(model).groups || []).filter(function (g) { return g.attributes.indexOf(col) > -1; })[0]; }
	function ruleOf(model, col) { return groupOf(model, col) || (of(model).attributes || {})[col] || null; }
	/* The sources in the order a rule reads them */
	function order(model, rule) {
		var own = (rule && rule.sources) || [];
		return own.concat((of(model).priority || []).filter(function (s) { return own.indexOf(s) < 0; }));
	}
	/* The rule's key for its text (mr.rule.<key>) */
	function key(rule) { return rule && rule.rule === "recent" ? "recent" : "sourcePriority"; }
	function sorted(model, rule, rows) {
		var by = order(model, rule), rank = function (r) { var i = by.indexOf(r.source); return r.source === "steward" ? -1 : key(rule) === "recent" ? 0 : i < 0 ? by.length : i; };
		return rows.slice().sort(function (a, b) { return rank(a) - rank(b) || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0); });
	}
	/* "SAP → C4C" in the page's direction: each name is isolated, so Latin names in an Arabic page keep the order's direction */
	function orderText(model, rule, name, rtl) {
		return order(model, rule).map(function (s) { return "\u2068" + name(s) + "\u2069"; }).join(rtl ? " \u2190 " : " \u2192 ");
	}
	return {
		orderText: orderText, groupOf: groupOf, ruleOf: ruleOf, order: order, key: key,
		/* The source row whose value survives, or none. rows: [{ source, at }]; filled(row, col): does it have a value */
		winner: function (model, col, rows, filled) {
			var g = groupOf(model, col), by = sorted(model, ruleOf(model, col), rows), one = function (r) { return filled(r, col); };
			if (!g) { return by.filter(one)[0]; }
			var block = by.filter(function (r) { return r.source === "steward" && one(r); })[0] ||
				by.filter(function (r) { return r.source !== "steward" && g.attributes.some(function (c) { return filled(r, c); }); })[0];
			return block && one(block) ? block : undefined;
		}
	};
});
