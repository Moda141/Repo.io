/*
 * Opening or closing the side navigation as SAP Fiori's tool page does (2026-12-17): the side bar slides (0.3 s) and the
 * page follows it, never hidden. Its grids take their new number of rows right when the slide ends, in one step, instead
 * of after the slide and the page's own resize checks (the second, later jump).
 */
sap.ui.define([
	"repoio/console/util/gridFit"
], function (GridFit) {
	"use strict";

	var SLIDE_MS = 300, seq = 0;

	return {
		toggle: function (oToolPage) {
			var mine = ++seq;
			oToolPage.setSideExpanded(!oToolPage.getSideExpanded());
			setTimeout(function () {
				if (mine === seq) { requestAnimationFrame(function () { GridFit.refitAll(); }); }
			}, SLIDE_MS + 20);
		}
	};
});
