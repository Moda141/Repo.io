sap.ui.define([
	"sap/ui/model/json/JSONModel", "sap/ui/model/Filter", "sap/m/SelectDialog", "sap/m/StandardListItem", "sap/m/MessageBox"
], function (JSONModel, Filter, SelectDialog, StandardListItem, MessageBox) {
	"use strict";

	/* Which list an action of the toolbar is for: the one selected in the table, otherwise the user picks it here. With no
	   list yet it says so and offers to create the first. */
	return function (ctl, title, selected, lists, onNew, then) {
		if (selected.length === 1) { then(selected[0]); return; }
		var T = ctl.text.bind(ctl), ar = ctl.lang() === "ar";
		if (!lists.length) {
			var create = T("rd.nl.new");
			MessageBox.information(T("rd.pick.none"), { title: title, actions: [create, MessageBox.Action.CANCEL], emphasizedAction: create,
				onClose: function (a) { if (a === create) { onNew(); } } });
			return;
		}
		var from = selected.length ? selected : lists,
			dlg = new SelectDialog({ title: title, contentWidth: "26rem", contentHeight: "20rem", noDataText: T("rd.none"),
				items: { path: "p>/", template: new StandardListItem({ title: "{p>name}", description: "{p>code}", type: "Active" }), templateShareable: false },
				liveChange: function (e) { search(e.getParameter("value")); },
				search: function (e) { search(e.getParameter("value")); },
				confirm: function (e) {
					var code = e.getParameter("selectedItem").getBindingContext("p").getProperty("code");
					dlg.destroy();
					then(from.filter(function (l) { return l.code === code; })[0]);
				},
				cancel: function () { dlg.destroy(); } });
		function search(q) {
			dlg.getBinding("items").filter(q ? [new Filter({ filters: [new Filter("name", "Contains", q), new Filter("code", "Contains", q)], and: false })] : []);
		}
		dlg.setModel(new JSONModel(from.map(function (l) { return { code: l.code, name: ar ? l.ar : l.en }; })), "p");
		ctl.getView().addDependent(dlg);
		dlg.open();
	};
});
