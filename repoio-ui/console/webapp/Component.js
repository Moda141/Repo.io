sap.ui.define([
	"sap/ui/core/UIComponent",
	"sap/ui/model/json/JSONModel",
	"sap/ui/Device"
], function (UIComponent, JSONModel, Device) {
	"use strict";

	/* Models the shell and the not-yet-wired prototype code read. In the product they start empty: data comes only from
	   the APIs (CLAUDE.md rule 2). Shapes are the minimum those readers expect (lists empty, lookups empty). */
	var EMPTY = {
		data: { domains: [], repos: {}, sources: {}, connections: [], trend: [] },
		feeds: { events: [], notifications: [], follows: {}, saved: [] },
		templates: { grants: null, refLists: {}, workflows: [], starters: {}, systems: {}, systemNames: {}, scope: {}, schema: {}, widgets: {}, types: [], identifiers: [], scopeSystems: [] },
		users: { users: [], employees: [], roles: [], permissions: [], org: {}, unitRoles: {}, navAccess: {}, sensitiveAccess: {}, history: [], sod: [], reviews: [], sync: {} },
		home: {}, workflows: { workflows: [] }, runs: { jobs: [], runs: [], streams: [] }, analytics: { reports: [], broadcasts: [] },
		sync: { flows: [] }, admin: { announcements: [], audit: [], system: {} }, api: { apis: [], apps: [], tokens: [], webhooks: [], events: [] },
		rules: { models: [], rules: [] }, apidocs: { docs: [] }, golden: { repos: {} }, stewardship: { pairs: [], quarantine: [], decided: [] },
		optimise: {}, tables: { tables: {} }, dq: { tests: [], alerts: [], alertRules: [] }, refdata: { lists: [] }, requests: { requests: [], flows: {} }
	};

	return UIComponent.extend("repoio.console.Component", {
		metadata: {
			manifest: "json",
			interfaces: ["sap.ui.core.IAsyncContentCreation"]
		},

		init: function () {
			UIComponent.prototype.init.apply(this, arguments);
			this.setModel(new JSONModel(Device), "device");
			// Per-page UI state (filters, open tabs) and the session (/me, /shell)
			this.setModel(new JSONModel({}), "view");
			Object.keys(EMPTY).forEach(function (k) { this.setModel(new JSONModel(JSON.parse(JSON.stringify(EMPTY[k]))), k); }, this);
			// The i18n model loads asynchronously; start routing once texts are available.
			this.bundleReady = Promise.resolve(this.getModel("i18n").getResourceBundle()).then(function (oBundle) {
				this.bundle = oBundle;
				var oRouter = this.getRouter();
				oRouter.attachRouteMatched(this._placeholder, this);
				oRouter.attachBypassed(function () { this._showPlaceholder(null, null); }, this);
				oRouter.initialize();
				return oBundle;
			}.bind(this));
		},

		/* Routes whose backend is not built yet (model/pages.json) open the placeholder that names their milestone. */
		_placeholder: function (oEvent) {
			var sRoute = oEvent.getParameter("name"), oPages = this.getModel("pages");
			oPages.dataLoaded().then(function () {
				var p = (oPages.getProperty("/pending") || {})[sRoute];
				if (sRoute === "page") { this._showPlaceholder(oEvent.getParameter("arguments").key, null); } else if (p) { this._showPlaceholder(p.nav, p.milestone); }
			}.bind(this));
		},
		_showPlaceholder: function (sKey, sMilestone) {
			var B = this.bundle, bKnown = sKey && B.hasText("nav." + sKey),
				sWhen = sMilestone ? B.getText(B.hasText("p.pending." + sMilestone) ? "p.pending." + sMilestone : "p.pending.later", [sMilestone]) : "";
			this.getModel("view").setProperty("/placeholder", {
				title: bKnown ? B.getText("nav." + sKey) : B.getText("placeholder.notFound"),
				text: (sWhen ? sWhen + "\n\n" : "") + (bKnown && B.hasText("scope." + sKey) ? B.getText("scope." + sKey) + "\n\n" : "") + B.getText("p.pending.noSample"),
				journey: bKnown && B.hasText("journey." + sKey) ? B.getText("journey." + sKey) : ""
			});
		},

		getContentDensityClass: function () {
			return "sapUiSizeCompact";
		}
	});
});
