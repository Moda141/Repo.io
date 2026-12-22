/* Shared by the golden record page and the full-screen lineage page (J2): texts for the ColumnLineage control. The
   lineage itself and its values are built by util/journey (openspec/changes/customer-journey-lineage). */
sap.ui.define([], function () {
	"use strict";

	var KEYS = ["columns", "find", "home", "open", "prev", "next", "zoomIn", "zoomOut", "fit", "clear", "moreUp", "moreDown", "noColumns",
		"type.table", "type.view", "type.file", "type.topic", "type.writeback", "type.report", "type.api", "type.step",
		"step.ingest", "step.standardise", "step.match", "dq.ok", "dq.warn", "badge.gone", "dq.pill", "stage.source", "stage.staged", "stage.golden", "stage.used"];

	return {
		texts: function (ctrl) {
			var o = {};
			KEYS.forEach(function (k) { o[k] = ctrl.text("lin." + k); });
			return o;
		}
	};
});
