sap.ui.define([
	"sap/m/ResponsivePopover", "sap/m/NotificationList", "sap/m/NotificationListGroup", "sap/m/NotificationListItem", "sap/m/IllustratedMessage",
	"sap/m/Bar", "sap/m/Title", "sap/m/Text", "sap/m/Button", "sap/m/MessageToast",
	"repoio/console/util/api", "repoio/console/util/liveFormat", "repoio/console/control/PersonLink"
], function (ResponsivePopover, NotificationList, NotificationListGroup, NotificationListItem, IllustratedMessage, Bar, Title, Text, Button, MessageToast, api, F, PersonLink) {
	"use strict";

	/* The bell and its tray (ADR-0012 §2): what waits for me, and what others said or decided about my work. The service
	   answers both; the tray only shows them and says what was read. Mixed into the shell's controller. */
	var URL = "api/v1/notifications", EVERY = 60000,
		ROUTE = { list: "refList", listApproved: "refList", listRejected: "refList", template: "template", publish: "template", sentBack: "template", dqTest: "dqTest", dqTestBack: "dqTest", dqTestLive: "dqTest" },
		ICON = { rejected: "sap-icon://decline", listRejected: "sap-icon://decline", sentBack: "sap-icon://undo", dqTestBack: "sap-icon://undo", dqTestLive: "sap-icon://accept", approved: "sap-icon://accept", listApproved: "sap-icon://accept", deployed: "sap-icon://accept", feedLike: "sap-icon://heart" };

	return {
		/* Reads the tray now and every minute while the page is on screen */
		_startTray: function () {
			var that = this;
			this._notes = this._notes || [];
			clearInterval(this._trayT);
			this._trayT = setInterval(function () { if (!document.hidden) { that._readTray(); } }, EVERY);
			return this._readTray();
		},
		_stopTray: function () { clearInterval(this._trayT); this._notes = []; this._syncBell(); },
		_readTray: function () {
			var that = this;
			return api.getQuiet(URL).then(function (r) { that._notes = r || []; that._syncBell(); }, function () { /* the next read tries again */ });
		},
		_unread: function () { return (this._notes || []).filter(function (x) { return x.unread; }).length; },
		_syncBell: function () {
			var n = this._unread(), b = this.byId("bellBtn"), d = this.byId("bellBadge");
			if (d) { d.setValue(String(n)); d.setVisible(n > 0); }
			b.unbindProperty("tooltip");
			b.setTooltip(n ? this._t("tray.tipN", [n]) : this._t("shell.notifications"));
		},
		_noteAgo: function (s) {
			var m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
			if (m < 60) { return this._t("feed.ago.m", [Math.max(m, 1)]); }
			if (m < 1440) { return this._t("feed.ago.h", [Math.round(m / 60)]); }
			return m < 10080 ? this._t("feed.ago.d", [Math.round(m / 1440)]) : F.day(s);
		},
		_noteItem: function (x) {
			var that = this, a = x.actor, who = a ? PersonLink.label(a.displayName || a.username) : this._t("feed.system");
			return new NotificationListItem({
				title: this._t("tray.n." + x.kind, [who, "\u2066" + x.subject + "\u2069"]), description: x.about || "", datetime: this._noteAgo(x.at), unread: x.unread,
				showCloseButton: false, truncate: false, hideShowMoreButton: true, authorAvatarColor: "Accent6", authorPicture: a && a.username === "repoio-system" ? "img/favicon.svg" : ICON[x.kind] || (x.group === "needs" ? "sap-icon://task" : "sap-icon://comment"),
				priority: x.group === "needs" ? "Medium" : "None", press: function () { that._openNote(x); }
			}).addStyleClass("repoioTrayItem");
		},
		_openNote: function (x) {
			if (x.unread) { x.unread = false; this._syncBell(); api.post(URL + "/read", { key: x.key }).catch(function () { /* unread again at the next read */ }); }
			this._tray.close();
			if (x.kind.indexOf("feed") === 0) {
				// Feeds shows the item with its thread open, also when the page is already on screen
				this.getOwnerComponent()._feedFocus = x.subject;
				this.getOwnerComponent().getRouter().navTo("feeds", {});
				sap.ui.getCore().getEventBus().publish("repoio.feeds", "focus");
				return;
			}
			if (x.kind === "pair") { this.getOwnerComponent().getRouter().navTo("matches", { "?query": { tab: "pairs", assigned: "me" } }); return; }
			this.getOwnerComponent().getRouter().navTo(ROUTE[x.kind] || "request", { id: x.subject });
		},
		_trayContent: function () {
			var that = this, list = new NotificationList({ showNoData: false });
			["needs", "talk"].forEach(function (g) {
				var items = that._notes.filter(function (x) { return x.group === g; });
				if (!items.length) { return; }
				list.addItem(new NotificationListGroup({ title: that._t("tray." + g) + " (" + items.length + ")", showItemsCounter: false, showCloseButton: false, autoPriority: false,
					collapsed: false, enableCollapseButtonWhenEmpty: false, items: items.map(that._noteItem.bind(that)) }));
			});
			return that._notes.length ? list : new IllustratedMessage({ illustrationType: "sapIllus-NoNotifications", illustrationSize: "Spot", title: this._t("tray.empty") });
		},
		onNotifications: function (oEvent) {
			var that = this, btn = oEvent.getSource();
			if (this._tray && this._tray.isOpen()) { this._tray.close(); return; }
			this._readTray().then(function () { that._openTray(btn); });
		},
		_openTray: function (btn) {
			var that = this, t = this._t.bind(this), n = this._unread();
			if (this._tray) { this._tray.destroy(); }
			this._tray = new ResponsivePopover({
				title: t("tray.title"), placement: "Bottom", contentWidth: "26rem", showHeader: true,
				customHeader: new Bar({
					contentLeft: [new Title({ text: t("tray.title"), level: "H2" }), new Text({ text: n ? t("tray.unreadN", [n]) : "" }).addStyleClass("repoioUmMuted")],
					contentRight: [new Button({ text: t("tray.markAll"), type: "Transparent", enabled: n > 0, press: function () {
						api.post(URL + "/read", {}).then(function () { that._tray.close(); MessageToast.show(t("tray.t.allRead")); return that._readTray(); })
							.catch(function (e) { MessageToast.show(e.detail || ""); });
					} })]
				}),
				content: [this._trayContent()],
				afterClose: function () { btn.focus(); }
			}).addStyleClass("repoioTray");
			this.getView().addDependent(this._tray);
			this._tray.openBy(btn);
		}
	};
});
