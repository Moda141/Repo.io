sap.ui.define([
	"sap/ui/core/mvc/Controller",
	"sap/ui/core/UIComponent",
	"repoio/console/util/formatter",
	"repoio/console/control/PersonLink",
	"repoio/console/util/settle",
	"repoio/console/util/dqNames"
], function (Controller, UIComponent, formatter, PersonLink, Settle, DqNames) {
	"use strict";

	return Controller.extend("repoio.console.controller.BaseController", {
		fmt: formatter,

		router: function () { return UIComponent.getRouterFor(this); },
		text: function (sKey, aArgs) { return this.getOwnerComponent().bundle.getText(sKey, aArgs); },
		/* The label of a code the server sends (a check, a step …): the translated text when there is one, otherwise the
		   code itself (a check named by its author), never the bare key or "undefined". */
		/* The page shows it is loading until p settles, instead of an empty page while its first data comes in. */
		loading: function (p) {
			var v = this.getView(), t = setTimeout(function () { v.setBusyIndicatorDelay(0); v.setBusy(true); }, 150), first = !this.__drawn, that = this;
			// the first time the page opens it stays hidden under the indicator until it has drawn, so it appears once in its
			// final layout (filters, strips, tables in place) instead of moving while it fills
			if (first) { v.addStyleClass("repoioFirstLoad"); }
			var done = function () {
				clearTimeout(t); v.setBusy(false);
				if (first) { that.__drawn = true; Settle(v.getDomRef(), function () { v.removeStyleClass("repoioFirstLoad"); }); }
			};
			p.then(done, done);
			return p;
		},

		label: function (sPrefix, sCode) {
			if (sCode === undefined || sCode === null || sCode === "") { return "\u2014"; }
			var b = this.getOwnerComponent().bundle;
			if (sPrefix === "go.dq." && DqNames.of(sCode)) { return DqNames.of(sCode, this.lang() === "ar"); }  // a steward's own test
			return b.hasText(sPrefix + sCode) ? b.getText(sPrefix + sCode) : String(sCode);
		},
		viewModel: function () { return this.getOwnerComponent().getModel("view"); },
		/* An item opened from a list: beside the list on a wide screen; on a laptop (under 1600 px) on the whole page, so neither
		   the list nor the item is squeezed into a narrow column. Close returns to the list. */
		openLayout: function () { return window.innerWidth < 1600 ? "MidColumnFullScreen" : "TwoColumnsMidExpanded"; },
		/* An open item follows the window when it crosses that width: alone on a narrow one, beside its list on a wide one.
		   Between two crossings the user's own choice (the full-screen button) stays. */
		followWidth: function (sPath) {
			var vm = this.viewModel(), that = this, was = this.openLayout(), timer = null;
			window.addEventListener("resize", function () {
				clearTimeout(timer);
				timer = setTimeout(function () {
					var now = that.openLayout();
					if (now === was) { return; }
					was = now;
					if (vm.getProperty(sPath) && vm.getProperty(sPath) !== "OneColumn") { vm.setProperty(sPath, now); }
				}, 150);
			});
		},
		/** The row behind an event: a grid row press (rowContext) or a control inside the row (its binding context). */
		rowContext: function (oEvent, sModel) {
			return (oEvent.getParameter && oEvent.getParameter("rowContext")) || oEvent.getSource().getBindingContext(sModel);
		},
		/* Sets a table's rows only when they changed: the same rows again (the page shown again, a background read)
		   would re-render every row of the table for nothing. */
		putRows: function (sPath, aRows) {
			var sig;
			try { sig = JSON.stringify(aRows); } catch (e) { sig = null; }
			this._rowSig = this._rowSig || {};
			if (sig !== null && this._rowSig[sPath] === sig && this.viewModel().getProperty(sPath)) { return false; }
			this._rowSig[sPath] = sig;
			this.viewModel().setProperty(sPath, aRows);
			return true;
		},
		data: function () { return this.getOwnerComponent().getModel("data"); },
		isRtl: function () { return sap.ui.getCore().getConfiguration().getRTL(); },
		lang: function () { return sap.ui.getCore().getConfiguration().getLanguage().indexOf("ar") === 0 ? "ar" : "en"; },

		/* Navigate by a navigation-tree key: the one map from side-navigation keys to routes, used by the shell and by
		   pages that link by key (Home). Keys without a page yet open the placeholder. */
		NAV_ROUTES: {
			home: "home", domains: "domains", connections: "connections", ontologyExplorer: "ontology", newWorkflow: "workflow",
			dataJobs: "jobs", workflowsList: "workflows", reports: "reports", broadcasts: "broadcasts", dataSync: "dataSync",
			apiManagement: "apiManagement", users: "users", rolesAccess: "roles", systemConfiguration: "system", announcements: "announcements",
			auditLog: "audit", modelsRules: "models", goldenRecords: "goldenRecords", matchDetection: "matches", quarantine: "quarantine",
			testCases: "dqTests", alerts: "dqAlerts", feeds: "feeds", templateAuthoring: "templates", referenceData: "refdata", templatesCatalog: "catalog", openChangeRequests: "openRequests",
			goldenCustomers: "goldenEntity", goldenVendors: "goldenEntity", goldenProducts: "goldenEntity", goldenEmployees: "goldenEntity"
		},
		/* Route arguments for navigation keys that open one page with a parameter: Golden records per entity (domain) */
		NAV_ARGS: {
			goldenCustomers: { domain: "customers" }, goldenVendors: { domain: "vendors" }, goldenProducts: { domain: "products" },
			goldenEmployees: { domain: "employees" }
		},
		/* Open a person's business card from a control that is not a PersonLink (a feed sender, a card header). */
		openPerson: function (sName, oOpener, opts) { PersonLink.openFor(sName, oOpener, opts); },
		/* A person's display name in the current language (people are keyed by their Arabic name in the sample directory). */
		personLabel: function (sName) { return PersonLink.label(sName); },
		navKey: function (sKey, oArgs) {
			var r = this.NAV_ROUTES[sKey];
			if (r) { this.router().navTo(r, oArgs || this.NAV_ARGS[sKey] || {}); } else { this.router().navTo("page", { key: sKey }); }
		},
		onNavKey: function (oEvent) {
			var oSrc = oEvent.getSource(), sKey = oSrc.data("key");
			this.navKey(sKey);
		},
		navText: function (sKey) { return sKey ? this.text("nav." + sKey) : ""; },
		resultText: function (k) { return k ? this.text("result." + k) : ""; },
		statusText: function (k) { return k ? this.text("status." + k) : ""; },
		healthText: function (k) { return k ? this.text("health." + k) : ""; },
		goldenStateText: function (k) { return k ? this.text("golden." + k) : ""; },
		domainName: function (oDomain) { return oDomain ? (this.lang() === "ar" ? oDomain.name : oDomain.nameEn) : ""; },

		/* Store small per-browser conveniences; never required for the page to work. */
		store: function (sKey, vValue) {
			try {
				if (vValue === undefined) { return JSON.parse(localStorage.getItem(sKey) || "null"); }
				localStorage.setItem(sKey, JSON.stringify(vValue));
			} catch (e) { return null; }
			return null;
		},

		/* Shared ECharts palette (soft SAP semantic tints; they read on Morning Horizon). */
		colors: { brand: "#7c3aed", pos: "#5fae7c", crit: "#e3a256", neg: "#df7a7a", info: "#89b4e3", neutral: "#b4bac0", grid: "#eeeeee", text: "#32363a", label: "#6a6d70" }
	});
});
