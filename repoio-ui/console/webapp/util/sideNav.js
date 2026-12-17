/*
 * Opening or closing the side navigation without the page moving under the user's eyes (2026-12-17): the side bar changes
 * in one step (no 0.3 s slide that narrowed the page in every frame), and the page is hidden for that step and shown
 * again once its new layout has settled (headers wrapped to the new width, grids refitted to their new room), with a
 * short fade. Before, the page slid, then its headers and grids jumped once more after the slide.
 */
sap.ui.define([
	"repoio/console/util/gridFit",
	"repoio/console/util/settle"
], function (GridFit, Settle) {
	"use strict";

	var HIDE = "repoioSideMove", seq = 0;

	return {
		/* oPage: the control holding the pages (the shell's NavContainer) */
		toggle: function (oToolPage, oPage) {
			var mine = ++seq;
			if (oPage) { oPage.addStyleClass(HIDE); }
			oToolPage.setSideExpanded(!oToolPage.getSideExpanded());
			// after the side navigation has drawn at its new width: the grids take their new rows, then the page shows
			setTimeout(function () {
				requestAnimationFrame(function () {
					GridFit.refitAll();
					var dom = oPage && oPage.getDomRef();
					Settle(dom, function () {
						requestAnimationFrame(function () { if (mine === seq && oPage) { oPage.removeStyleClass(HIDE); } });
					});
				});
			}, 0);
		}
	};
});
