/* Calls back once a page's layout has stopped changing: the heights of its title, header and content area are the same
   on three checks 100 ms apart (at most 1.5 s). Used to show a page that was hidden while it loaded only when it is in
   its final layout: filters, strips and tables drawn from data that came in, fields rebuilt, fonts applied. */
sap.ui.define([], function () {
	"use strict";
	return function settle(dom, cb) {
		var last = null, same = 0, t0 = Date.now();
		var sign = function () {
			if (!dom || !dom.isConnected) { return "gone"; }
			return [".sapFDynamicPageTitle", ".sapFDynamicPageHeader", ".sapFDynamicPageContent", ".sapMPageHeader", ".sapMPageEnableScrolling"]
				.map(function (s) { var e = dom.querySelector(s); return e ? e.offsetHeight + "x" + e.offsetWidth : "-"; }).join("|");
		};
		var check = function () {
			var s = sign();
			same = s === last ? same + 1 : 0;
			last = s;
			if (same >= 2 || s === "gone" || Date.now() - t0 > 1500) { cb(); return; }
			setTimeout(check, 100);
		};
		check();
	};
});
