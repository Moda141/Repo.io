/*
 * Opening or closing the side navigation the way SAP Fiori's flexible column layout moves its columns (2026-12-18): the
 * page keeps its width while the side bar slides (0.3 s), so nothing inside it reflows or jumps during the movement —
 * the side bar slides over its edge (opening) or uncovers room beside it (closing) — and the page takes its new width in
 * one step when the slide ends, its grids refitted in the same step. Before, the page narrowed in every frame of the slide
 * and its grids jumped once more after it.
 */
sap.ui.define([
	"repoio/console/util/gridFit"
], function (GridFit) {
	"use strict";

	var SLIDE_MS = 300, MOVING = "repoioSideMoving", seq = 0;

	return {
		/* oPage: the control holding the pages (the shell's NavContainer) */
		toggle: function (oToolPage, oPage) {
			var mine = ++seq, dom = oPage && oPage.getDomRef(), w = dom && dom.getBoundingClientRect().width;
			if (dom && w) {
				dom.style.width = w + "px";   // the page keeps its width while the side bar slides
				oToolPage.addStyleClass(MOVING);
			}
			oToolPage.setSideExpanded(!oToolPage.getSideExpanded());
			setTimeout(function () {
				if (mine !== seq) { return; }
				if (dom) { dom.style.width = ""; }   // its new width, in one step
				oToolPage.removeStyleClass(MOVING);
				GridFit.refitAll();
			}, SLIDE_MS + 20);
		}
	};
});
