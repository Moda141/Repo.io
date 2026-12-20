/* The helicopter view's reads (openspec/changes/ontology-helicopter-view): the domain's places and shared-mobile groups
   from the summary (GET /goldenRecords/{d}/map, no table read), one opened place's records (one filtered page of the
   golden records list, a read the user starts) and the search (the list's search). */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/live"], function (api, Live) {
	"use strict";

	var PAGE = 500;

	return {
		map: function (domain) { return api.get("api/v1/goldenRecords/" + domain + "/map"); },
		/* levels: the map's place levels ({ column, field }); values: the place's key at each level, from the top */
		records: function (domain, levels, values) {
			var eq = values.map(function (v, i) { return levels[i] ? levels[i].column + "=" + v : null; }).filter(Boolean);
			return Live.goldenPage(domain, { offset: 0, limit: PAGE, eq: eq });
		},
		search: function (domain, q) { return Live.goldenPage(domain, { offset: 0, limit: 20, q: q }); },
		PAGE: PAGE
	};
});
