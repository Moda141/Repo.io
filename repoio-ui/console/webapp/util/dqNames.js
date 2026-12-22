sap.ui.define([], function () {
	"use strict";

	/* The names of the stewards' data quality tests by the id a record's failures carry (test_12): a page that shows a failed
	   check names it as its author did. Filled from the tests and from a domain's rules, whichever the page read. */
	var names = {};
	return {
		set: function (list) { (list || []).forEach(function (t) { if (t.key && (t.ar || t.en)) { names[t.key] = { ar: t.ar || t.en, en: t.en || t.ar }; } }); },
		of: function (key, ar) { var n = names[key]; return n ? ar ? n.ar : n.en : ""; }
	};
});
