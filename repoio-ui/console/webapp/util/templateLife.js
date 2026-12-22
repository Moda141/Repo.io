sap.ui.define([
	"repoio/console/util/templatesLive", "repoio/console/util/live",
	"sap/m/Dialog", "sap/m/Button", "sap/m/TextArea", "sap/m/VBox", "sap/m/MessageBox", "sap/m/MessageToast"
], function (Tpls, Live, Dialog, Button, TextArea, VBox, MessageBox, MessageToast) {
	"use strict";

	/* A template's life in the studio: save, submit, approve, send back, publish, next version, archive, discard. Each is a
	   call to the registry, which decides; the page then shows what the registry holds. Mixed into the studio's controller. */
	return {
		/* Runs a call, reads the templates again and shows the result; a refusal is shown with the fields it names */
		_run: function (p, toast) {
			var that = this, id = this._t.id;
			this._m.setProperty("/busy", true);
			return p.then(function () { return Live.reload("templates"); }).then(function () {
				var t = that._T().templates.filter(function (x) { return x.id === id; })[0];
				that._m.setProperty("/busy", false);
				if (toast) { MessageToast.show(toast); }
				if (t) { that._load(t); } else { that.router().navTo("templates", {}, true); }
				return true;
			}).catch(function (e) {
				that._m.setProperty("/busy", false);
				MessageBox.error(Tpls.explain(e, that._ar(), function (x) { return that._anyLabel(x); }) || that.text("p.rf.failed"));
				return false;
			});
		},
		/* Saves what changed first, so a step always acts on what the author sees */
		_saved: function () { return this._m.getProperty("/dirty") ? Tpls.save(this._t.id, this._w) : Promise.resolve(); },
		_step: function (step, toast) {
			var id = this._t.id;
			return this._run(this._saved().then(function () { return Tpls.move(id, step); }), toast);
		},
		onSave: function () { this._run(this._saved(), this.text("ts.saved")); },
		onSubmit: function () {
			if (this._errors()) { MessageBox.error(this.text("ts.fixFirst", [this._errors()])); return; }
			this._step("submit", this.text("ts.submitted"));
		},
		onApprove: function () { this._step("approve", this.text("ts.approved")); },
		onReject: function () {
			var that = this,
				area = new TextArea({ width: "100%", rows: 3, maxLength: 500, placeholder: this.text("rd.rejectWhy"), liveChange: function () { ok.setEnabled(!!area.getValue().trim()); } }),
				ok = new Button({ text: this.text("ts.reject"), type: "Reject", enabled: false, press: function () {
					dlg.close();
					that._run(Tpls.move(that._t.id, "reject", area.getValue().trim()), that.text("ts.rejected"));
				} }),
				dlg = new Dialog({ title: this.text("ts.reject"), contentWidth: "28rem", content: [new VBox({ items: [area] }).addStyleClass("sapUiSmallMargin")], beginButton: ok,
					endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
		},
		_ask: function (q, then) {
			MessageBox.confirm(q, { onClose: function (a) { if (a === MessageBox.Action.OK) { then(); } } });
		},
		onPublish: function () {
			var that = this, v = this._w.version;
			this._ask(this.text("ts.publishQ", [v]), function () { that._step("publish", that.text("ts.published", [v])); });
		},
		onNewVersion: function () { this._run(Tpls.openDraft(this._t.id), this.text("ts.versionOpened", [this._t.version + 1])); },
		onArchive: function () {
			var that = this;
			this._ask(this.text("ts.archiveQ"), function () { that._run(Tpls.archive(that._t.id, true)); });
		},
		onRestore: function () { this._run(Tpls.archive(this._t.id, false), this.text("ts.restored")); },
		onDiscard: function () {
			var that = this;
			this._ask(this.text("ts.discardQ"), function () { that._run(Tpls.discard(that._t.id), that.text("ts.discarded")); });
		},
		onBackToList: function () {
			var that = this, leave = function () { that.router().navTo("templates"); };
			if (!this._m.getProperty("/dirty")) { leave(); return; }
			MessageBox.confirm(this.text("ts.leaveQ"), { actions: [MessageBox.Action.YES, MessageBox.Action.NO, MessageBox.Action.CANCEL], onClose: function (a) {
				if (a === MessageBox.Action.YES) { that._run(that._saved()).then(function (ok) { if (ok) { leave(); } }); }
				else if (a === MessageBox.Action.NO) { leave(); }
			} });
		}
	};
});
