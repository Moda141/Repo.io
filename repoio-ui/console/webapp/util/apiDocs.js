sap.ui.define(["repoio/console/util/api"], function (api) {
	"use strict";
	/* The API reference (J16): the service's own contract (GET /api/v1/openapi) cut into one document per tag, in the shape
	   the page shows. Read when the page opens, once per session. */
	var AREA = { auth: "admin", users: "admin", audit: "admin", system: "admin", customers: "data", repositories: "data", goldenRecords: "data", changeRequests: "data",
			refdata: "data", templates: "data", search: "data", stewardship: "stewardship", modeling: "stewardship", dq: "stewardship", jobs: "integration", connections: "integration" },
		loaded = null;

	function split(doc) {
		var paths = {}, count = {};
		Object.keys(doc.paths).forEach(function (p) {
			Object.keys(doc.paths[p]).forEach(function (m) {
				var op = doc.paths[p][m], tag = (op.tags || [])[0];
				if (!tag) { return; }
				paths[tag] = paths[tag] || {};
				paths[tag][p] = paths[tag][p] || {};
				paths[tag][p][m] = op;
				count[tag] = (count[tag] || 0) + 1;
			});
		});
		return (doc.tags || []).filter(function (t) { return paths[t.name]; }).map(function (t) {
			return { id: t.name, area: AREA[t.name] || "platform", desc: t.description || "", operations: count[t.name], version: doc.info.version, base: window.location.origin,
				spec: { openapi: doc.openapi, info: { title: t.name, version: doc.info.version, description: t.description || "" }, servers: doc.servers,
					security: doc.security, paths: paths[t.name], components: doc.components } };
		});
	}
	return {
		split: split,
		load: function () {
			loaded = loaded || api.get("api/v1/openapi").then(split).catch(function (e) { loaded = null; throw e; });
			return loaded;
		}
	};
});
