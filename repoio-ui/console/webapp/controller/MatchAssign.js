/* Match detection: who reviews which pair (openspec/changes/pair-assignment). Mixed into MatchDetection.controller.js
   (CLAUDE.md rule 18), so `this` is the page's controller; the service keeps the assignments and tells the person. */
sap.ui.define([
	"sap/m/MessageToast", "sap/m/MessageBox", "sap/m/Select", "sap/m/Label", "sap/m/Text", "sap/ui/core/Item", "sap/ui/layout/form/SimpleForm",
	"repoio/console/util/live", "repoio/console/util/directory"
], function (MessageToast, MessageBox, Select, Label, Text, Item, SimpleForm, Live, Directory) {
	"use strict";

	return {
		/* Gives the pairs to a steward (none: back in the queue), reads the page again and says what was done */
		_assign: function (items, who, note, toast) {
			var that = this;
			return Live.assignPairs(items, who, note).then(function () { MessageToast.show(toast); return that._loadPairs(); }, function (e) {
				MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
				return that._loadPairs();
			});
		},
		onAssignMe: function () {
			var that = this, items = Object.keys(this._checked || {}).filter(function (id) { return that._checked[id]; }).map(function (id) { return that._find(id).it; });
			this._checked = {};
			this._assign(items, this._me(), "", this.text("md.t.assigned", [items.length]));
		},
		onDefer: function () {
			var that = this, f = this._find(this._openId), it = f.it, who = new Select({ width: "100%", forceSelection: false });
			Directory.items(this._ar(), { roles: ["STEWARD"] }).then(function (people) {
				(it.assigned ? [{ key: "", text: that.text("md.as.nobody") }] : []).concat(people).forEach(function (p) { who.addItem(new Item({ key: p.key, text: p.text })); });
				who.setSelectedKey(it.assigned || that._me());
			});
			this._reasonDialog(this.text("md.a.defer"), null, false, function (r, note) {
				var to = who.getSelectedKey(), name = who.getSelectedItem() ? who.getSelectedItem().getText() : to;
				if (to === it.assigned) { return; }
				that._assign([it], to, note, !to ? that.text("md.t.unassigned", [it.id]) : it.assigned
					? that.text("md.t.reassigned", [it.id, name, that.personLabel(it.owner)]) : that.text("md.t.assigned1", [it.id, name])).then(function () {
					var again = that._find(it.id);
					if (again) { that._show(again); }
				});
			}, new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1,
				content: [new Label({ text: this.text("md.assignTo") }), who].concat(it.assigned ? [new Text({ text: this.text("md.slaStays", [this.personLabel(it.owner)]) }).addStyleClass("repoioUmMuted")] : []) }));
		}
	};
});
