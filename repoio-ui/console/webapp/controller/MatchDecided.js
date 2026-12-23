/* Match detection: the pairs stewards decided, newest first, read from the service when the page opens. Mixed into
   MatchDetection.controller.js (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define(["repoio/console/util/live"], function (Live) {
	"use strict";
	return {
		_loadDecided: function () {
			var that = this, domains = Object.keys(this._pAll || {}).filter(function (d) { return !!Live.repoOfDomain(d); });
			return Live.pairsDecided(domains).then(function (r) {
				that._q.decided = r.items.map(function (x) { return Object.assign(x, { names: that._names(x) }); });
				that._decidedTotal = r.total;
				that._refresh();
			}, function () { /* the queue itself is on screen; the next visit reads the decisions again */ });
		},
		_decidedToday: function () {
			var d = new Date(), p = function (n) { return String(n).padStart(2, "0"); }, today = d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
			return this._q.decided.filter(function (x) { return x.at.indexOf(today) === 0; }).length;
		}
	};
});
