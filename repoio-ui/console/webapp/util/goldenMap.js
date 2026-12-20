/* The ontology helicopter view's reads (openspec/changes/ontology-helicopter-view): a domain's groups and shared values
   (from its summary, or counted for the grouping the user chose), one group's records (one page), the links of an attribute, and a search. */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/live"], function (api, Live) {
	"use strict";
	var PAGE = 500;
	return {
		/* choice: { by: [field, field], shared: field } the user picked; none: the summary's grouping */
		map: function (domain, choice) {
			var p = choice ? { custom: true, by: choice.by || [], shared: choice.shared || "" } : undefined;
			return api.get("api/v1/goldenRecords/" + domain + "/map", p);
		},
		records: function (domain, levels, values) {
			var eq = values.map(function (v, i) { return levels[i] ? levels[i].column + "=" + v : null; }).filter(Boolean);
			return Live.goldenPage(domain, { offset: 0, limit: PAGE, eq: eq });
		},
		/* the links of a domain's attribute the user picked, resolved to golden records of any domain (master IDs only) */
		links: function (domain, field) { return api.get("api/v1/goldenRecords/" + domain + "/links", { field: field }); },
		search: function (domain, q) { return Live.goldenPage(domain, { offset: 0, limit: 20, q: q }); },
		PAGE: PAGE
	};
});
