/*
 * Opening or closing the side navigation without the page's redraw showing (2026-12-17): the side bar keeps its slide
 * (0.3 s open, a slower 0.45 s close, set in css/style.css), and the page is hidden while the side bar slides and the page
 * redraws at its new width (headers wrap, grids take their new rows); it fades in once its new layout has settled.
 */
sap.ui.define([
	"repoio/console/util/gridFit",
	"repoio/console/util/settle"
], function (GridFit, Settle) {
	"use strict";

	var HIDE = "repoioSideMove", CLOSING = "repoioSideClosing", OPEN_MS = 300, CLOSE_MS = 450, seq = 0;

	return {
		/* oPage: the control holding the pages (the shell's NavContainer) */
		toggle: function (oToolPage, oPage) {
			var mine = ++seq, open = !oToolPage.getSideExpanded();
			if (oPage) { oPage.addStyleClass(HIDE); }
			oToolPage.toggleStyleClass(CLOSING, !open);
			oToolPage.setSideExpanded(open);
			// once the slide is over: the grids take their new rows, then the page shows in its final layout
			setTimeout(function () {
				if (mine !== seq) { return; }
				requestAnimationFrame(function () {
					GridFit.refitAll();
					Settle(oPage && oPage.getDomRef(), function () {
						requestAnimationFrame(function () {
							if (mine !== seq) { return; }
							if (oPage) { oPage.removeStyleClass(HIDE); }
							oToolPage.removeStyleClass(CLOSING);
						});
					});
				});
			}, (open ? OPEN_MS : CLOSE_MS) + 20);
		}
	};
});
