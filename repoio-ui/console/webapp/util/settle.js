/* Calls back once a page's layout has stopped changing: the heights of its title, header and content area are the same
   on two checks 60 ms apart, on five when one of them changed, a font was arriving or the content had not followed the title yet (at most 0.8 s). Used to show a page that was hidden while it loaded only when it is in
   its final layout: filters, strips and tables drawn from data that came in, fields rebuilt, fonts applied. */
sap.ui.define([], function () {
	"use strict";
	return function settle(dom, cb) {
		var last = null, same = 0, need = 1, t0 = Date.now();
		var sign = function () {
			if (!dom || !dom.isConnected) { return "gone"; }
			return [".sapFDynamicPageTitle", ".sapFDynamicPageHeader", ".sapFDynamicPageContent", ".sapMPageHeader", ".sapMPageEnableScrolling"]
				.map(function (s) { var e = dom.querySelector(s); return e ? e.offsetHeight + "x" + e.offsetWidth : "-"; }).join("|");
		};
		// a DynamicPage keeps the room of its title as padding over the content and follows the title's height a moment later
		var lags = function () {
			var t = dom && dom.querySelector(".sapFDynamicPageTitleWrapper"), w = dom && dom.querySelector(".sapFDynamicPageContentWrapper");
			return !!(t && w) && Math.abs(t.offsetHeight - parseFloat(getComputedStyle(w).paddingTop)) > 2;
		};
		var check = function () {
			var s = sign(), fonts = !!document.fonts && document.fonts.status === "loading";
			// a height that changed or a font still arriving: the content moves up to 200 ms after it (UI5 resize checks)
			if (fonts || lags() || (last !== null && s !== last)) { need = 4; }
			same = s === last && !fonts ? same + 1 : 0;
			last = s;
			if (same >= need || s === "gone" || Date.now() - t0 > 800) { cb(); return; }
			setTimeout(check, 60);
		};
		check();
	};
});
