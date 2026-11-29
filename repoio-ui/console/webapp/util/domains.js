sap.ui.define([], function () {
	"use strict";
	/* Presentation only: which navigation entry, icon and list columns each domain uses. Field definitions, rules and
	   values come from the API (GET /api/v1/schemas/{domain}); this file never decides what a record contains. */
	var UI = {
		customer: { nav: "goldenCustomers", icon: "sap-icon://customer", name: "name", cols: ["accountType", "address.city"] },
		vendor: { nav: "goldenVendors", icon: "sap-icon://supplier", name: "name", cols: ["taxNumber", "address.city"] },
		product: { nav: "goldenProducts", icon: "sap-icon://product", name: "title", cols: ["isbn", "productType"] },
		author: { nav: "goldenAuthors", icon: "sap-icon://employee-pane", name: "name", cols: ["penName", "nationality"] },
		employee: { nav: "goldenEmployees", icon: "sap-icon://employee", name: "name", cols: ["employeeId", "department"] },
		store: { nav: "goldenStores", icon: "sap-icon://retail-store", name: "name", cols: ["storeCode", "region"] }
	};
	function ui(d) { return UI[d] || UI.customer; }
	return {
		navKey: function (d) { return ui(d).nav; },
		icon: function (d) { return ui(d).icon; },
		nameField: function (d) { return ui(d).name; },
		listColumns: function (d) { return ui(d).cols; },
		leaf: function (path) { return String(path).split(".").pop(); },
		/* "address.city" → x.address.city; arrays shown as a count-free list */
		value: function (x, path) {
			var v = String(path).split(".").reduce(function (o, k) { return o === null || o === undefined ? undefined : o[k]; }, x);
			if (Array.isArray(v)) { return v.map(function (e) { return typeof e === "object" ? Object.values(e).filter(Boolean).join(" / ") : e; }).join(" · "); }
			return v === null || v === undefined || v === "" ? "—" : String(v);
		}
	};
});
