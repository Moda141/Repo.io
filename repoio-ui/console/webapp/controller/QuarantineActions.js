/* Quarantine: what a steward does with held records (openspec/changes/held-record-correction). Mixed into
   Quarantine.controller.js (CLAUDE.md rule 18), so `this` is the page's controller. The service records each decision, the
   mastering job applies it; the page reads again until it has. */
sap.ui.define([
	"sap/m/MessageToast", "sap/m/MessageBox", "sap/m/Dialog", "sap/m/Button", "sap/m/Label", "sap/m/Input", "sap/m/TextArea", "sap/m/Text",
	"sap/ui/layout/form/SimpleForm", "repoio/console/util/heldRecords"
], function (MessageToast, MessageBox, Dialog, Button, Label, Input, TextArea, Text, SimpleForm, Held) {
	"use strict";

	var EVERY = 6000, LONGEST = 40; // read again every 6 seconds, for 4 minutes at most

	return {
		/* The decisions are sent, then the page shows them as being applied */
		_send: function (calls, toast) {
			var that = this;
			this._checked = {};
			return Promise.all(calls).then(function () { MessageToast.show(toast); }, function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); })
				.then(function () { return that._load(); }).then(function () { that._watch(LONGEST); });
		},
		/* While a decision is being applied the list is read again; a record that is gone has passed (or was discarded) */
		_watch: function (left) {
			var that = this;
			clearTimeout(this._watching);
			if (!left || !this._ruleRuns && !this._q.some(this._pending)) { return; }
			this._watching = setTimeout(function () {
				if (that._away) { return; }
				if (that._ruleRuns) { that._ruleRuns--; }
				that._load(true).then(function () { that._watch(left - 1); });
			}, EVERY);
		},
		_label: function (c) { return new Label({ text: c, required: true }); },
		/* A form with a required reason; fields come before it. fnOk(note) runs once ready() agrees. */
		_reason: function (title, intro, fields, okText, ready, fnOk) {
			var that = this, oNote = new TextArea({ rows: 3, width: "100%", maxLength: 2000, placeholder: this.text("md.noteRequired") }),
				oDlg = new Dialog({ title: title, contentWidth: "30rem",
					content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1,
						content: [new Text({ text: intro })].concat(fields, [this._label(this.text("md.c.note")), oNote]) })],
					beginButton: new Button({ text: okText, type: "Emphasized", press: function () {
						var note = oNote.getValue().trim(), ok = ready();
						oNote.setValueState(note ? "None" : "Error").setValueStateText(note ? "" : that.text("mr.v.required"));
						if (!note || !ok) { return; }
						oDlg.close();
						fnOk(note);
					} }),
					endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		/* Correct and reprocess: a new value for what the failed checks read. Only what changed is sent. */
		onCorrect: function () {
			var that = this, x = this._find(this._openId), inputs = {}, fields = [];
			[x.rule].concat(x.also).reduce(function (a, k) { return a.concat(that._ruleCols(that._rule(k, x.domain))); }, []).forEach(function (c) {
				if (inputs[c]) { return; }
				var v = (x.values || {})[c];
				inputs[c] = new Input({ value: v === null || v === undefined ? "" : String(v), maxLength: 500, textDirection: that._dir(c) });
				inputs[c].was = inputs[c].getValue();
				fields.push(new Label({ text: that._col(x.repo, c), labelFor: inputs[c] }), inputs[c]);
			});
			var changed = function () {
				return Object.keys(inputs).reduce(function (o, c) {
					var v = inputs[c].getValue().trim();
					if (v && v !== inputs[c].was) { o[c] = v; }
					return o;
				}, {});
			};
			this._reason(this.text("qa.a.correct"), this.text("qa.correctIntro", [this._srcName(x.source)]), fields, this.text("qa.a.correctBtn"), function () {
				var any = Object.keys(changed()).length > 0;
				Object.keys(inputs).forEach(function (c) { inputs[c].setValueState(any ? "None" : "Error").setValueStateText(any ? "" : that.text("qa.changeOne")); });
				return any;
			}, function (note) { that._send([Held.decide(x, "correct", note, changed())], that.text("qa.t.sent", [x.id])); });
		},
		onReprocess: function () {
			var x = this._find(this._openId);
			this._send([Held.decide(x, "reprocess")], this.text("qa.t.sent", [x.id]));
		},
		onReprocessSelected: function () {
			var that = this, list = Object.keys(this._checked || {}).filter(function (k) { return that._checked[k]; }).map(function (k) { return that._find(k); })
				.filter(function (x) { return x && !that._pending(x); });
			if (list.length) { this._send(list.map(function (x) { return Held.decide(x, "reprocess"); }), this.text("qa.t.sentN", [list.length])); }
		},
		/* After a rule, a list or a test was fixed: everything the rule holds, in every domain that has it */
		onReprocessRule: function () {
			var that = this, k = this.viewModel().getProperty("/qa/f/rules")[0], n = this._sum("byRule")[k] || 0;
			MessageBox.confirm(this.text("qa.ruleConfirm", [this.fmt.num(n), this.label("go.dq.", k)]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				var doms = Object.keys(that._qt).filter(function (d) { return (that._qt[d].byRule || {})[k]; });
				that._ruleRuns = 10; // the rows do not show a decision on their rule, so the page reads for a minute
				that._send(doms.map(function (d) { return Held.reprocessRule(d, k); }), that.text("qa.t.sentN", [that.fmt.num(n)]));
			} });
		},
		_close: function (action, title) {
			var that = this, x = this._find(this._openId);
			this._reason(title, this.text("qa.intro." + action), [], this.text("gr.ok"), function () { return true; }, function (note) {
				that._send([Held.decide(x, action, note)], that.text("qa.t.sent", [x.id]));
			});
		},
		onWaive: function () { this._close("release", this.text("qa.a.waive")); },
		onDiscard: function () { this._close("discard", this.text("qa.a.discard")); }
	};
});
