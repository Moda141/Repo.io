/* Shared by the golden record page and the full-screen lineage page (J2): texts for the ColumnLineage control. The
   lineage itself and its values are built by util/journey (openspec/changes/customer-journey-lineage). */
sap.ui.define([], function () {
	"use strict";

	var KEYS = ["columns", "find", "home", "open", "prev", "next", "zoomIn", "zoomOut", "fit", "clear", "moreUp", "moreDown", "noColumns",
		"type.table", "type.view", "type.file", "type.topic", "type.writeback", "type.report", "type.api", "type.step",
		"step.ingest", "step.standardise", "step.match", "step.associate", "dq.ok", "dq.warn", "badge.gone", "gone.pill", "badge.linked", "linked.pill", "nColumns"];

	return {
		texts: function (ctrl) {
			var o = {};
			KEYS.forEach(function (k) { o[k] = ctrl.text("lin." + k); });
			return o;
		}
	};
});
