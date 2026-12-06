sap.ui.define([
	"sap/ui/core/UIComponent",
	"sap/ui/model/json/JSONModel",
	"sap/ui/Device",
	"sap/ui/core/ResizeHandler",
	"repoio/console/util/live"
], function (UIComponent, JSONModel, Device, ResizeHandler, Live) {
	"use strict";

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
			// The approved prototype's pages read these models. In the product they hold what the APIs return, in the
			// prototype's shapes (util/live.js); configuration (check catalog, widgets, API catalog) comes from
			// model/config. No sample data is shipped (CLAUDE.md rule 2).
			Live.attach(this);
			// The i18n model loads asynchronously; start routing once texts are available.
			this.bundleReady = Promise.resolve(this.getModel("i18n").getResourceBundle()).then(function (oBundle) {
				this.bundle = oBundle;
				var oRouter = this.getRouter();
				oRouter.attachRouteMatched(this._pending, this);
				oRouter.initialize();
				oRouter.attachRouteMatched(this._warmUp, this);
				return oBundle;
			}.bind(this));
		},

		/* p1-trial B18: the first open of a page builds its view (XML to controls), ~100–300 ms on a fast laptop. Once
		   the first page shows, the P1 pages are built one at a time while the browser is idle, into the router's own view
		   cache, so opening them later only places them. A page opened before its turn is built as before. */
		_warmUp: function () {
			var oRouter = this.getRouter(), T = this.getManifestEntry("/sap.ui5/routing/targets") || {};
			oRouter.detachRouteMatched(this._warmUp, this);
			var queue = ["domains", "repository", "connections", "jobs", "jobRun", "table", "dataSync", "dataSyncFlow", "models",
				"goldenRecords", "goldenRecord", "users", "roles", "audit", "quarantine"].filter(function (k) { return T[k]; });
			var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 200); };
			var next = function () {
				var k = queue.shift();
				if (!k) { return; }
				idle(function () {
					oRouter.getViews().getView({ viewName: "repoio.console.view." + T[k].name, type: "XML", id: T[k].id })
						.then(next, next);
				}, { timeout: 3000 });
			};
			setTimeout(next, 2500);  // after the first page and its data
		},

		/* A page whose backend is not built yet keeps its layout and shows a strip naming the milestone (model/pages.json). */
		_pending: function (oEvent) {
			this._fitPages(oEvent.getParameter("view"));
			var sRoute = oEvent.getParameter("name"), oPages = this.getModel("pages"), vm = this.getModel("view"), B = this.bundle;
			oPages.dataLoaded().then(function () {
				var p = (oPages.getProperty("/pending") || {})[sRoute];
				vm.setProperty("/shell/pending", !p ? "" : p.text ? B.getText(p.text) :
					B.getText(B.hasText("p.pending." + p.milestone) ? "p.pending." + p.milestone : "p.pending.later", [p.milestone]) + " " + B.getText("p.pending.noSample"));
			});
		},

		/* The prototype's pages get their data before the first render; here it arrives from the API afterwards. A
		   sap.f.DynamicPage decides once, at render time, whether its content fits (white fill, no separation between the
		   tab strip and the table card) and does not look again when the content grows. Watching the content's size keeps
		   that decision current, so a page that scrolls looks like the prototype's. */
		_fitPages: function (oView) {
			if (!oView) { return; }
			oView.findAggregatedObjects(true, function (o) { return o.isA("sap.f.DynamicPage"); }).forEach(function (oPage) {
				if (oPage._repoioFit) { return; }
				oPage._repoioFit = true;
				var watch = function () {
					var oContent = oPage.getContent(), oDom = oContent && oContent.getDomRef();
					if (oPage._repoioFitId) { ResizeHandler.deregister(oPage._repoioFitId); oPage._repoioFitId = null; }
					if (oDom && typeof oPage._toggleScrollingStyles === "function") {
						oPage._repoioFitId = ResizeHandler.register(oDom, function () { oPage._toggleScrollingStyles(); });
					}
				};
				oPage.addEventDelegate({ onAfterRendering: watch });
				if (oPage.getDomRef()) { watch(); }
			});
		},

		getContentDensityClass: function () {
			return "sapUiSizeCompact";
		}
	});
});
