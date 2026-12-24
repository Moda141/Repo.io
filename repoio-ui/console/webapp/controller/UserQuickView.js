/* User management: a click on a name opens the person's quick view, the same as everywhere (control/PersonCard), with the way to
   add a role. Mixed into UserManagement.controller.js, so `this` is the page's controller. */
sap.ui.define(["repoio/console/control/PersonCard", "repoio/console/util/access"], function (PersonCard, A) {
	"use strict";

	return {
		onQuickView: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("view").getProperty("id"), title = this.text("um.ud.addRole");
			PersonCard.openFor(A.user(this._d, id).upn, oEvent.getSource(), { actions: [{ text: title, icon: "sap-icon://add", press: this._pickRolesFor.bind(this, [id], title) }] });
		}
	};
});
