/* User management: the days a user may sign in (openspec/changes/user-validity). Mixed into UserManagement.controller.js
   (CLAUDE.md rule 18), so `this` is the page's controller; the service keeps the rules. */
sap.ui.define([
	"sap/m/Dialog", "sap/m/Button", "sap/m/Label", "sap/m/DatePicker", "sap/m/Text", "sap/ui/layout/form/SimpleForm",
	"repoio/console/util/access", "repoio/console/util/live"
], function (Dialog, Button, Label, DatePicker, Text, SimpleForm, A, Live) {
	"use strict";

	return {
		_validityText: function (u) {
			return !u.validFrom && !u.validTo ? this.text("um.val.always") : u.validFrom && u.validTo ? this.text("um.val.both", [u.validFrom, u.validTo])
				: u.validFrom ? this.text("um.val.from", [u.validFrom]) : this.text("um.val.to", [u.validTo]);
		},
		onValidity: function () {
			var that = this, u = A.user(this._d, this._ud), day = function (v) {
					return new DatePicker({ value: v || "", valueFormat: "yyyy-MM-dd", displayFormat: "dd/MM/yyyy", placeholder: that.text("um.val.none"), width: "100%", change: function () { check(); } });
				},
				from = day(u.validFrom), to = day(u.validTo),
				check = function () {
					var bad = [from, to].filter(function (d) { return !d.isValidValue(); }), order = !bad.length && from.getValue() && to.getValue() && to.getValue() < from.getValue();
					[from, to].forEach(function (d) { d.setValueState(bad.indexOf(d) > -1 ? "Error" : "None").setValueStateText(that.text("um.val.badDay")); });
					if (order) { to.setValueState("Error").setValueStateText(that.text("um.val.order")); }
					return !bad.length && !order;
				},
				oDlg = new Dialog({ title: this.text("um.val.title", [this.viewModel().getProperty("/um/ud/nameText")]), contentWidth: "26rem",
					content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
						new Text({ text: this.text("um.val.note") }), new Label({ text: this.text("um.f.validFrom"), labelFor: from }), from, new Label({ text: this.text("um.f.validTo"), labelFor: to }), to] })],
					beginButton: new Button({ text: this.text("common.save"), type: "Emphasized", press: function () {
						if (!check()) { return; }
						oDlg.close();
						that._lockCall(Live.setValidity(u.userId, from.getValue(), to.getValue()), "um.val.saved");
					} }),
					endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		}
	};
});
