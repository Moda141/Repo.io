sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains"
], function (BaseController, JSONModel, api, Domains) {
	"use strict";
	return BaseController.extend("repoio.console.controller.Domains", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ repos: [] }), "dm");
			this.router().getRoute("domains").attachPatternMatched(this.onRefresh, this);
		},
		onRefresh: function () {
			var that = this, m = this.getView().getModel("dm"), ar = this.lang() === "ar";
			m.setProperty("/busy", true);
			api.get("api/v1/repositories").then(function (list) {
				var repos = (list || []).map(function (r) {
					return Object.assign({}, r, { label: (ar ? r.displayNameAr : r.displayName) || r.name, icon: Domains.icon(r.domain),
						domainText: that.text("nav." + Domains.navKey(r.domain)), statusText: that.text("p.dom.st." + r.status), total: "—", quality: "—", qualityUnit: "" });
				});
				m.setProperty("/repos", repos);
				m.setProperty("/error", "");
				repos.forEach(function (r, i) {
					api.get("api/v1/goldenRecords/" + r.domain + "/stats").then(function (s) {
						m.setProperty("/repos/" + i + "/total", that.fmt.num(s.total));
						if (s.avgQuality !== null && s.avgQuality !== undefined) {
							m.setProperty("/repos/" + i + "/quality", Math.round(s.avgQuality * 100));
							m.setProperty("/repos/" + i + "/qualityUnit", "%");
						}
					}).catch(function () { /* golden store not reachable: counts stay unknown */ });
				});
			}).catch(function (e) { m.setProperty("/error", api.message(e, ar)); })
				.finally(function () { m.setProperty("/busy", false); });
		},
		onOpen: function (oEvent) { this.router().navTo("goldenEntity", { domain: oEvent.getSource().getBindingContext("dm").getProperty("domain") + "s" }); }
	});
});
