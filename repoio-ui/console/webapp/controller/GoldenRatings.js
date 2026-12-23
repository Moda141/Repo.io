/* Golden records: the stars of the records on the page (openspec/changes/record-rating). Mixed into GoldenRecords.controller.js
   (CLAUDE.md rule 18), so `this` is the page's controller. Asked for once the page is in: the list opens without waiting. */
sap.ui.define(["repoio/console/util/live", "repoio/console/util/rating"], function (Live, Rating) {
	"use strict";

	return {
		_ratingOf: function (r) {
			return { rated: !!r.rating, stars: r.rating ? r.rating.stars : 0, rating: r.rating, ratingTip: r.rating ? this.text("rt.tip", [r.rating.stars, r.rating.score]) : "" };
		},
		_rate: function (rows) {
			var that = this, vm = this.viewModel(), ask = rows.filter(function (r) { return !r.rating && r.lifecycle === "Active"; });
			if (!ask.length || !vm.getProperty("/gr/cols/rating")) { return; }
			Live.ratings(Live.domainOfRepo(vm.getProperty("/gr/repo")), ask.map(function (r) { return r.id; })).then(function (by) {
				ask.forEach(function (r) { r.rating = by[r.id] || null; });
				if (that._page !== rows) { return; }  // another page or filter shows meanwhile
				that.putRows("/gr/rows", vm.getProperty("/gr/rows").map(function (x, i) { return Object.assign({}, x, that._ratingOf(rows[i])); }));
				that._syncSelection();
			});
		},
		onRating: function (oEvent) {
			var r = oEvent.getSource().getBindingContext("view").getProperty("rating");
			if (r) { Rating.open(this, r, oEvent.getSource()); }
		}
	};
});
