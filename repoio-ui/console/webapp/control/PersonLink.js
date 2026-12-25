/*
 * PersonLink — a person shown as an Avatar (the name is in the tooltip and the quick view), or as Avatar + name with
 * showName="true" for places where the name is the content (forms, headers, "assigned to …"). Hovering opens the quick view
 * (control/PersonCard); clicking pins it open. Usable inside forms (IFormContent).
 * PersonLink.openFor(name, oOpener) opens the same card from another control (FeedListItem sender, card header).
 * Every person in the console is shown this way: never as plain text.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/m/Avatar",
	"sap/m/Link",
	"repoio/console/control/PersonCard",
	"repoio/console/util/people"
], function (Control, Avatar, Link, PersonCard, people) {
	"use strict";

	var isAr = function () { return sap.ui.getCore().getConfiguration().getLanguage().indexOf("ar") === 0; };

	var PersonLink = Control.extend("repoio.console.control.PersonLink", {
		metadata: {
			interfaces: ["sap.ui.core.IFormContent"],
			properties: {
				name: { type: "string", defaultValue: "" },
				/* Show the name next to the avatar */
				showName: { type: "boolean", defaultValue: false }
			},
			aggregations: {
				_avatar: { type: "sap.m.Avatar", multiple: false, visibility: "hidden" },
				_link: { type: "sap.m.Link", multiple: false, visibility: "hidden" }
			}
		},

		init: function () {
			this.setAggregation("_avatar", new Avatar({ displaySize: "Custom", customDisplaySize: "1.5rem", customFontSize: "0.625rem", showBorder: false, press: this._open.bind(this, true) }));
			this.setAggregation("_link", new Link({ press: this._open.bind(this, true) }));
			// the people arrive, or change, after the page is drawn
			this._onPeople = function () { this._sync(true); }.bind(this);
			people.onChange(this._onPeople);
			this._sync();
		},

		/* Inner controls are updated when the name changes, never during rendering (that would re-render in a loop) */
		setName: function (v) { this.setProperty("name", v); this._sync(); return this; },
		setShowName: function (v) { this.setProperty("showName", v); this._sync(); return this; },
		_sync: function (bForce) {
			var n = this.getName(), p = people.get(n), named = !!n && (this.getShowName() || !p);
			var label = people.label(n, isAr()), a = this.getAggregation("_avatar"), l = this.getAggregation("_link");
			if (n && !p) { people.missed(); }
			if (!a || !bForce && this._synced === [n, named].join("|")) { return; }
			this._synced = [n, named].join("|");
			/* Someone not in the directory (yet): a neutral avatar and the name as plain text, no card */
			a.setInitials(p ? p.initials : "").setFallbackIcon("sap-icon://person-placeholder").setVisible(!!n).setTooltip(label);
			l.setText(label).setEnabled(!!p).setVisible(named);
			this.toggleStyleClass("repoioPersonNamed", named);
			this.toggleStyleClass("repoioPersonUnknown", !!n && !p);
		},

		renderer: {
			apiVersion: 2,
			render: function (oRm, oControl) {
				oRm.openStart("span", oControl).class("repoioPerson").openEnd();
				oRm.renderControl(oControl.getAggregation("_avatar"));
				oRm.renderControl(oControl.getAggregation("_link"));
				oRm.close("span");
			}
		},

		onAfterRendering: function () {
			var oDom = this.getDomRef(); if (!oDom || oDom === this._dom) { return; }
			this._dom = oDom;
			oDom.addEventListener("mouseenter", this._onPointer.bind(this));
			oDom.addEventListener("mousemove", this._onPointer.bind(this));
			oDom.addEventListener("mouseleave", function (e) { this._at = [e.screenX, e.screenY]; clearTimeout(this._t); this._t = setTimeout(this._closeIfAway.bind(this), 300); }.bind(this));
		},

		/* Hover opens the card. When a card closes, the browser reports that the pointer entered the name again although it
		   never moved: that is not a hover, so a closed card stays closed until the pointer moves.
		   A card that closed because the pointer left opens on the next hover. */
		_onPointer: function (e) {
			var moved = !this._at || this._at[0] !== e.screenX || this._at[1] !== e.screenY, again = this._closed && moved;
			this._at = [e.screenX, e.screenY];
			if (this._closed && !moved || e.type === "mousemove" && !again) { return; }
			this._closed = false;
			clearTimeout(this._t);
			this._t = setTimeout(this._open.bind(this, false), 350);
		},

		_closeIfAway: function () {
			var q = this._qv, d = q && q.getDomRef();
			if (q && !this._pinned && !(d && d.matches(":hover"))) { this._away = true; q.close(); }
		},

		_open: function (bPinned) {
			var n = this.getName(); if (!people.get(n)) { return; }
			clearTimeout(this._t);
			this._pinned = bPinned;
			this._away = false;
			if (this._qv && this._qv.isOpen()) { return; }
			if (this._qv) { this._qv.destroy(); this._qv = null; }
			this._qv = PersonCard.create(n, this, { onClose: function () { this._pinned = false; this._closed = !this._away; }.bind(this) });
			if (!this._qv) { return; }
			this.addDependent(this._qv);
			this._qv.openBy(this.getAggregation("_avatar").getVisible() ? this.getAggregation("_avatar") : this);
			var that = this;
			setTimeout(function () {
				var d = that._qv.getDomRef();
				if (d) { d.addEventListener("mouseleave", function () { that._t = setTimeout(that._closeIfAway.bind(that), 300); }); d.addEventListener("mouseenter", function () { clearTimeout(that._t); }); }
			}, 0);
		},

		exit: function () { clearTimeout(this._t); people.offChange(this._onPeople); }
	});
	/* Open the card for a person from any control (e.g. a FeedListItem sender or a card header). */
	PersonLink.openFor = function (sName, oOpener, opts) { PersonCard.openFor(sName, oOpener, opts); };
	/* The display name of a person in the current language (plain text, for tooltips and sorting only). */
	PersonLink.label = function (sName) { return people.label(sName, isAr()); };
	return PersonLink;
});
