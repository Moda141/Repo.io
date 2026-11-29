sap.ui.define([
	"sap/ui/core/UIComponent",
	"sap/ui/model/json/JSONModel",
	"sap/ui/Device",
	"repoio/console/util/live"
], function (UIComponent, JSONModel, Device, Live) {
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
				return oBundle;
			}.bind(this));
		},

		/* A page whose backend is not built yet keeps its layout and shows a strip naming the milestone (model/pages.json). */
		_pending: function (oEvent) {
			var sRoute = oEvent.getParameter("name"), oPages = this.getModel("pages"), vm = this.getModel("view"), B = this.bundle;
			oPages.dataLoaded().then(function () {
				var p = (oPages.getProperty("/pending") || {})[sRoute];
				vm.setProperty("/shell/pending", !p ? "" : p.text ? B.getText(p.text) :
					B.getText(B.hasText("p.pending." + p.milestone) ? "p.pending." + p.milestone : "p.pending.later", [p.milestone]) + " " + B.getText("p.pending.noSample"));
			});
		},

		getContentDensityClass: function () {
			return "sapUiSizeCompact";
		}
	});
});
