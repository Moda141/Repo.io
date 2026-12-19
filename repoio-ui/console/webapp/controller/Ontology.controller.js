/* The ontology page (openspec/changes/ontology-workspaces): one interactive screen. The network and its walk —
   domain → repositories → golden records → source records — live in controller/OntologyHome.js; this controller
   only starts it when the page opens. */
sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/controller/OntologyHome"
], function (BaseController, Home) {
	"use strict";

	return BaseController.extend("repoio.console.controller.Ontology", Object.assign({}, Home, {
		onInit: function () {
			this.router().getRoute("ontology").attachPatternMatched(this._onMatched, this);
		},

		_onMatched: function () {
			var that = this, oData = this.data();
			if (this._started) { return; }
			this._started = true;
			var start = function () {
				var o = oData.getProperty("/ontology") || {};
				that._o = { concepts: o.concepts || [], relations: o.relations || [], versions: o.versions || [] };
				that.viewModel().setProperty("/onto", { name: that.lang() === "ar" ? o.nameAr : o.nameEn, prefix: o.prefix, ns: o.ns, rtl: that.isRtl() });
				that._homeInit();
			};
			if (oData.dataLoaded) { oData.dataLoaded().then(start); } else { start(); }
		}
	}));
});
