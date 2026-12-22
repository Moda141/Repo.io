sap.ui.define(["repoio/console/util/feedApi", "sap/m/MessageToast"], function (Api, MessageToast) {
	"use strict";

	/* Follow a golden record from its page: its changes then show in Feeds → Following. Mixed into the record's controller. */
	return {
		_readFollow: function (id) {
			var that = this, vm = this.viewModel();
			vm.setProperty("/goFollow", false);
			Api.preference().then(function (p) { if (that._id === id) { vm.setProperty("/goFollow", (p.records || []).indexOf(id) > -1); } }, function () { /* the button starts as not followed */ });
		},
		/* The toggle button has already turned over in the model */
		onFollow: function () {
			var that = this, id = this._id, vm = this.viewModel(), on = vm.getProperty("/goFollow");
			Api.preference().then(function (p) {
				p.records = (p.records || []).filter(function (r) { return r !== id; }).concat(on ? [id] : []);
				return Api.prefer(p);
			}).then(function () { MessageToast.show(that.text(on ? "feed.t.followRecord" : "feed.t.unfollowRecord", [id])); },
				function (e) { vm.setProperty("/goFollow", !on); MessageToast.show((e && e.detail) || that.text("p.rf.failed")); });
		}
	};
});
