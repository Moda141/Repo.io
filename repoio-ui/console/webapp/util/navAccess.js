sap.ui.define([], function () {
	"use strict";
	/* Whether the menu shows an entry: pages = the keys GET /api/v1/navigation gives the person (none yet: everything, the
	   APIs still refuse), grants = the domains of their entity pages. A folder shows while one of its pages does. */
	function sees(pages, grants, n) {
		if (n.domain && grants && grants.indexOf(n.domain) < 0) { return false; }
		if (n.items) { return n.items.some(function (c) { return sees(pages, grants, c); }); }
		return !pages || pages.indexOf(n.key) > -1;
	}
	return { sees: sees };
});
