/* The access preview of Roles and User management: which pages of the menu a person with these roles sees. The answer is the
   service's, the same one the menu itself uses (GET /api/v1/navigation), so the two never differ. */
sap.ui.define(["sap/m/Dialog", "sap/m/Button", "sap/m/List", "sap/m/StandardListItem", "sap/m/GroupHeaderListItem", "sap/m/MessageStrip", "sap/m/Text", "sap/m/VBox", "repoio/console/util/api"],
	function (Dialog, Button, List, StandardListItem, GroupHeaderListItem, MessageStrip, Text, VBox, api) {
	"use strict";

	function leaves(n) { return n.items ? n.items.reduce(function (a, x) { return a.concat(leaves(x)); }, []) : [n]; }
	/* The menu as [{ title key, pages }]: pages on their own share one General group, first; folders keep their name */
	function sections(items) {
		var alone = [], folders = [];
		items.forEach(function (it) {
			(it.group ? it.items : [it]).forEach(function (x) { if (x.items) { folders.push({ title: "nav." + x.key, pages: leaves(x) }); } else { alone.push(x); } });
		});
		return (alone.length ? [{ title: "ra.pv.general", pages: alone }] : []).concat(folders);
	}

	return {
		/* c: the page's controller; roles: role IDs, none for a person who cannot sign in; domains: a text */
		open: function (c, title, roles, domains) {
			var all = sections(c.getOwnerComponent().getModel("nav").getProperty("/items")),
				list = new List({ showSeparators: "Inner", noDataText: "" }).addStyleClass("repoioPvList"),
				summary = new Text().addStyleClass("sapUiSmallMarginBeginEnd sapUiTinyMarginBottom repoioUmMuted"),
				strip = new MessageStrip({ text: c.text("ra.pv.note"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin"),
				close = new Button({ text: c.text("common.close"), press: function () { dialog.close(); } }),
				dialog = new Dialog({ title: title, contentWidth: "30rem", contentHeight: "34rem", initialFocus: close, busyIndicatorDelay: 0,
					content: [new VBox({ items: [strip, summary, list] })], endButton: close, afterClose: function () { dialog.destroy(); } });
			c.getView().addDependent(dialog);
			dialog.setBusy(true).open();
			(roles.length ? api.get("api/v1/navigation", { role: roles }) : Promise.resolve([])).then(function (pages) {
				if (dialog.isDestroyed()) { return; }
				var total = 0, open = 0;
				all.forEach(function (s) {
					list.addItem(new GroupHeaderListItem({ title: c.text(s.title) }));
					s.pages.forEach(function (p) {
						var ok = pages.indexOf(p.key) > -1;
						total++;
						open += ok ? 1 : 0;
						list.addItem(new StandardListItem({ title: c.text("nav." + p.key), icon: ok ? "sap-icon://accept" : "sap-icon://hide",
							info: c.text(ok ? "ra.pv.visible" : "ra.pv.hidden"), infoState: ok ? "Success" : "None" }).addStyleClass(ok ? "" : "repoioPvOff"));
					});
				});
				summary.setText(c.text("ra.pv.summary", [open, total]) + (domains ? " · " + domains : ""));
				dialog.setBusy(false);
			}, function (e) {
				if (dialog.isDestroyed()) { return; }
				strip.setType("Error").setText((e && e.detail) || c.text("p.rf.failed"));
				dialog.setBusy(false);
			});
		}
	};
});
