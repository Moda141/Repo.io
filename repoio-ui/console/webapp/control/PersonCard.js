/* The quick view of a person, the only one in the console (openspec/changes/person-quick-view): who they are, whether they may
   sign in, how to reach them, their team, manager and roles; for administrators also mobile, sign-ins and the way to the user's
   details. PersonLink and PersonGroup open it, User management adds its own action. */
sap.ui.define([
	"sap/m/Popover", "sap/m/OverflowToolbar", "sap/m/ToolbarSpacer", "sap/m/Avatar", "sap/m/Button", "sap/m/HBox", "sap/m/VBox", "sap/m/Label", "sap/m/Link",
	"sap/m/Text", "sap/m/Title", "sap/m/ObjectStatus", "sap/ui/core/UIComponent", "sap/ui/core/Component", "repoio/console/util/people", "repoio/console/util/session", "repoio/console/util/access"
], function (Popover, OverflowToolbar, ToolbarSpacer, Avatar, Button, HBox, VBox, Label, Link, Text, Title, ObjectStatus, UIComponent, Component, People, Session, A) {
	"use strict";

	var isAr = function () { return sap.ui.getCore().getConfiguration().getLanguage().indexOf("ar") === 0; };
	function component(o) {
		var c = null;
		while (o && !c) { c = Component.getOwnerComponentFor(o); o = o.getParent && o.getParent(); }
		return c;
	}
	function status(p) {
		var d = new Date(), today = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
		if (!p.full) { return p.active ? "active" : "noSignIn"; }
		return !p.active ? "locked" : p.validTo && p.validTo < today ? "expired" : p.validFrom && p.validFrom > today ? "notYet" : p.mustChange && !p.lastSignIn ? "invited" : "active";
	}
	function ago(T, iso) {
		if (!iso) { return T("um.never"); }
		var m = Math.max(1, Math.round((Date.now() - new Date(iso)) / 6e4));
		return m < 60 ? T("um.ago.min", [m]) : m < 1440 ? T("um.ago.h", [Math.round(m / 60)]) : T("um.ago.d", [Math.round(m / 1440)]);
	}
	function days(T, p) {
		return !p.validFrom && !p.validTo ? T("um.val.always") : p.validFrom && p.validTo ? T("um.val.both", [p.validFrom, p.validTo])
			: p.validFrom ? T("um.val.from", [p.validFrom]) : T("um.val.to", [p.validTo]);
	}

	return {
		/* name: how the page names the person; oOwner: a control on the page. opts.actions: [{ text, icon, press }], opts.onClose; opts.at (openFor): the
		   element beside which the card stands, for a name inside a text.
		   Undefined for somebody not known. The caller adds it to its dependents and opens it. */
		create: function (sName, oOwner, opts) {
			var p = People.get(sName), c = p && component(oOwner);
			if (!p || !c || !c.bundle) { return undefined; }
			var ar = isAr(), T = c.bundle.getText.bind(c.bundle), st = status(p), sv = A.STATUS[st] || ["Warning", "sap-icon://locked"], job = ar ? p.role_ar : p.role_en, oPop = null,
				plain = function (v, bLtr) { return new Text({ text: v || "—", textDirection: bLtr && v ? "LTR" : "Inherit" }); },
				mail = function (v) { return /@/.test(v) ? new Link({ text: v, href: "mailto:" + v, textDirection: "LTR", wrapping: true }) : plain(v, true); },
				row = function (sKey, oValue) { return new HBox({ renderType: "Bare", items: [new Label({ text: T(sKey), showColon: true, wrapping: false }).addStyleClass("repoioUqLabel"), oValue.addStyleClass("repoioUqValue")] }).addStyleClass("repoioUqRow"); },
				// a role contains the ones under it (administrator, steward, requester): the highest says it all
				role = ["ADMIN", "STEWARD", "REQUESTER"].filter(function (r) { return p.roles.indexOf(r) > -1; })[0],
				roles = role ? new ObjectStatus({ text: T("pc.role." + role), state: "Information" }) : new ObjectStatus({ text: T("um.ud.noRoles"), state: "Warning" }),
				button = function (a, main) { return new Button({ text: a.text, icon: a.icon || "", type: main ? "Emphasized" : "Transparent", press: function () { oPop.close(); a.press(); } }); },
				rows = [row("p.um.username", mail(p.username))].concat(p.email && p.email.toLowerCase() !== p.username.toLowerCase() ? [row("um.col.email", mail(p.email))] : [],
					p.full ? [row("um.f.mobile", plain(p.mobile, true))] : [], [row("um.f.team", plain(p.team)), row("um.f.manager", plain(People.label(p.manager, ar))), row("um.col.roles", roles)],
					p.full ? [row("um.col.lastSignIn", plain(ago(T, p.lastSignIn))), row("um.val.label", plain(days(T, p)))] : []),
				acts = (Session.has("ADMIN") ? [button({ text: T("um.qv.open"), press: function () { UIComponent.prototype.getRouter.call(c).navTo("users", { user: p.id }); } }, true)] : [])
					.concat(((opts && opts.actions) || []).map(function (a) { return button(a); }));
			oPop = new Popover({ title: T("um.qv.title"), contentWidth: "24rem", placement: "PreferredRightOrFlip",
				content: [new VBox({ renderType: "Bare", items: [
					new HBox({ alignItems: "Center", renderType: "Bare", items: [
						new Avatar({ displaySize: "M", initials: p.initials, fallbackIcon: "sap-icon://person-placeholder" }),
						new VBox({ renderType: "Bare", items: [new Title({ text: ar ? p.ar : p.en, level: "H3", wrapping: true }), new Text({ text: job, visible: !!job }).addStyleClass("repoioUmMuted"),
							new ObjectStatus({ text: T("um.st." + st), state: sv[0], icon: sv[1] })] }).addStyleClass("repoioUqWho")
					] }).addStyleClass("repoioUqHead")].concat(rows) }).addStyleClass("repoioUq")],
				footer: acts.length ? new OverflowToolbar({ content: [new ToolbarSpacer()].concat(acts) }) : null,
				afterClose: function () { if (opts && opts.onClose) { opts.onClose(); } } }).addStyleClass("repoioPersonCard");
			// the focus stays off the links: the card also opens on hover
			oPop.setInitialFocus(oPop);
			return oPop;
		},
		openFor: function (sName, oOpener, opts) {
			var q = oOpener && this.create(sName, oOpener, Object.assign({}, opts, { onClose: function () { q.destroy(); } }));
			if (!q) { return; }
			// belongs to the page, not to the opener: a new dependent draws some controls again, and the card would lose its place
			var page = oOpener;
			while (page.getParent && page.getParent() && !page.isA("sap.ui.core.mvc.View")) { page = page.getParent(); }
			(page.isA("sap.ui.core.mvc.View") ? page : oOpener).addDependent(q);
			q.openBy((opts && opts.at) || oOpener);
		}
	};
});
