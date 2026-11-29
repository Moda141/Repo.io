sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains"
], function (BaseController, JSONModel, api, Domains) {
	"use strict";
	return BaseController.extend("repoio.console.controller.TemplatesCatalog", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ domains: [] }), "cat");
			this.router().getRoute("catalog").attachPatternMatched(this._matched, this);
		},
		_matched: function () {
			var that = this, m = this.getView().getModel("cat");
			api.get("api/v1/domains").then(function (list) {
				m.setProperty("/domains", (list || []).map(function (d) {
					return { name: d.name, title: that.text("nav." + Domains.navKey(d.name)), example: d.example, icon: Domains.icon(d.name) };
				}));
				m.setProperty("/error", "");
			}).catch(function (e) { m.setProperty("/error", api.message(e, that.lang() === "ar")); });
		},
		_d: function (oEvent) { return oEvent.getSource().getBindingContext("cat").getProperty("name"); },
		onCreate: function (oEvent) { this.router().navTo("newRequest", { id: this._d(oEvent), "?query": { type: "Create" } }); },
		onBrowse: function (oEvent) { this.router().navTo("goldenEntity", { domain: this._d(oEvent) + "s" }); }
	});
});
