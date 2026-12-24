/* User management: the quick view of a user (openspec/changes/user-lifecycle): a click on the name shows who they are, their
   status and roles, without leaving the list. Mixed into UserManagement.controller.js, so `this` is the page's controller. */
sap.ui.define([
	"sap/m/ResponsivePopover", "sap/m/Avatar", "sap/m/Button", "sap/m/HBox", "sap/m/VBox", "sap/m/Label", "sap/m/Link", "sap/m/Text",
	"sap/m/Title", "sap/m/ObjectStatus", "repoio/console/util/access"
], function (ResponsivePopover, Avatar, Button, HBox, VBox, Label, Link, Text, Title, ObjectStatus, A) {
	"use strict";

	return {
		onQuickView: function (oEvent) {
			this._quickView(oEvent.getSource().getBindingContext("view").getProperty("id"), oEvent.getSource());
		},
		_quickView: function (sEmp, oOpener) {
			var that = this, d = this._d, e = this._emp(sEmp), u = A.user(d, sEmp), st = A.status(d, u, e), sv = A.STATUS[st],
				eff = A.effective(d, this._idx, u, e), then = function (fn) { return function () { oPop.close(); fn(); }; },
				row = function (sKey, oValue) { return new HBox({ renderType: "Bare", items: [new Label({ text: that.text(sKey), showColon: true, wrapping: false }).addStyleClass("repoioUqLabel"), oValue.addStyleClass("repoioUqValue")] }).addStyleClass("repoioUqRow"); },
				plain = function (v, bLtr) { return new Text({ text: v || "—", textDirection: bLtr && v ? "LTR" : "Inherit" }); },
				job = this._ar() ? e.title_ar : e.title_en,
				roles = eff.length ? new VBox({ renderType: "Bare", items: eff.map(function (x) { return new ObjectStatus({ text: that._roleText(x.role), icon: (A.role(d, x.role) || {}).icon, state: "Information" }); }) })
					: new ObjectStatus({ text: this.text("um.ud.noRoles"), state: "Warning" }),
				oPop = new ResponsivePopover({
					title: this.text("um.qv.title"), contentWidth: "24rem", placement: "PreferredRightOrFlip", showCloseButton: true,
					content: [new VBox({ renderType: "Bare", items: [
						new HBox({ alignItems: "Center", renderType: "Bare", items: [
							new Avatar({ displaySize: "M", initials: this._initials(e.nameEn), fallbackIcon: "sap-icon://person-placeholder" }),
							new VBox({ renderType: "Bare", items: [new Title({ text: this._ename(e), level: "H3", wrapping: true }), new Text({ text: job, visible: !!job }).addStyleClass("repoioUmMuted"),
								new ObjectStatus({ text: this.text("um.st." + st), state: sv[0], icon: sv[1] })] }).addStyleClass("repoioUqWho")
						] }).addStyleClass("repoioUqHead"),
						row("p.um.username", /@/.test(u.upn) ? new Link({ text: u.upn, href: "mailto:" + u.upn, textDirection: "LTR", wrapping: true }) : plain(u.upn, true)),
						row("um.f.mobile", plain(e.mobile, true)),
						row("um.f.team", plain(this._unitPath(e.team))),
						row("um.f.manager", plain(this._managerText(e))),
						row("um.col.roles", roles),
						row("um.col.lastSignIn", plain(u.lastSignIn ? this._ago(u.lastSignIn) : this.text("um.never"))),
						row("um.val.label", plain(this._validityText(u)))
					] }).addStyleClass("repoioUq")],
					beginButton: new Button({ text: this.text("um.qv.open"), type: "Emphasized", press: then(function () { that.router().navTo("users", { user: sEmp }, true); }) }),
					endButton: new Button({ text: this.text("um.ud.addRole"), icon: "sap-icon://add", type: "Transparent", press: then(function () { that._pickRolesFor([sEmp], that.text("um.ud.addRole")); }) }),
					afterClose: function () { oPop.destroy(); }
				});
			this.getView().addDependent(oPop);
			oPop.openBy(oOpener);
		}
	};
});
