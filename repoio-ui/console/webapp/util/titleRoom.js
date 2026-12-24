/* A DynamicPage keeps the room of its title as padding over its content. A page drawn while it is hidden (a list whose record
   was opened first, full screen) measures a title of no height, so its content starts under the title when it shows, and moves
   down later or never: UI5 looks again only when a size changes, and hidden pages are not watched (App: _quietHiddenPages).
   fix(page): called by the shell's size observer, which runs before the browser paints (App: _watchScrollAreas). */
sap.ui.define(["sap/ui/core/Element"], function (Element) {
	"use strict";
	return {
		fix: function (oDom) {
			var t = oDom && oDom.querySelector(".sapFDynamicPageTitleWrapper"), w = oDom && oDom.querySelector(".sapFDynamicPageContentWrapper"), c;
			if (!t || !w || !t.offsetHeight || Math.abs(t.offsetHeight - parseFloat(getComputedStyle(w).paddingTop)) <= 2) { return; }
			c = Element.closestTo(oDom);
			// restricted to UI5 (stable in the pinned OpenUI5 version); without it UI5 corrects the page itself, a moment later
			if (c && c.isA("sap.f.DynamicPage") && c._updateTitlePositioning) { c._updateTitlePositioning(); }
		}
	};
});
