sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"repoio/console/util/apiDocs",
	"repoio/console/util/saveFile"
], function (BaseController, MessageToast, MessageBox, ApiDocs, saveFile) {
	"use strict";

	var AREA = ["data", "stewardship", "integration", "platform", "admin"];

	/* API reference (J16): the platform's own contract, one document per API family. */
	return BaseController.extend("repoio.console.controller.ApiReference", {
		onInit: function () {
			this._docs = [];
			this.viewModel().setProperty("/ref", { q: "", items: [], sel: {} });
			this.router().getRoute("apiReference").attachPatternMatched(this._onMatched, this);
		},

		_onMatched: function (oEvent) {
			var that = this, sId = oEvent.getParameter("arguments").api;
			this.loading(ApiDocs.load()).then(function (docs) { that._docs = docs; that._select(sId); }, function (e) {
				MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
			});
		},

		_name: function (d) { return this.text("ref.api." + d.id); },
		_items: function () {
			var that = this, vm = this.viewModel(), q = (vm.getProperty("/ref/q") || "").toLowerCase(), sel = vm.getProperty("/ref/sel/id");
			vm.setProperty("/ref/items", this._docs.filter(function (d) {
				return !q || (that._name(d) + " " + d.id + " " + Object.keys(d.spec.paths).join(" ") + " " + d.desc).toLowerCase().indexOf(q) > -1;
			}).map(function (d) {
				return { id: d.id, title: that._name(d), pathsText: that.text("ref.ops", [d.operations]), selected: d.id === sel,
					areaText: (AREA.indexOf(d.area) + 1) + ". " + that.text("ref.area." + d.area) };
			}));
		},

		_select: function (sId) {
			var d = this._docs.filter(function (x) { return x.id === sId; })[0] || this._docs[0];
			this.viewModel().setProperty("/ref/sel", { id: d.id, title: this._name(d), version: d.version, base: d.base, spec: d.spec });
			this._items();
		},

		onSearch: function () { this._items(); },
		onPick: function (oEvent) {
			var id = oEvent.getParameter("listItem").getBindingContext("view").getProperty("id");
			this.router().navTo("apiReference", { api: id }, true);
		},
		onBack: function () { this.router().navTo("apiManagement"); },
		onDownload: function () {
			var s = this.viewModel().getProperty("/ref/sel");
			saveFile(new Blob([JSON.stringify(s.spec, null, 2)], { type: "application/json" }), "repoio-" + s.id + "-" + s.version + ".openapi.json");
		},
		onCopyLink: function () {
			var that = this, id = this.viewModel().getProperty("/ref/sel/id");
			sap.ui.require(["repoio/console/util/links"], function (Links) {
				Links.share("integration/api/reference/" + id).then(function (link) {
					try { navigator.clipboard.writeText(link).then(function () { MessageToast.show(that.text("api.t.copied")); }, function () { MessageToast.show(that.text("api.t.copyFail")); }); } catch (e) { MessageToast.show(link); }
				});
			});
		}
	});
});
