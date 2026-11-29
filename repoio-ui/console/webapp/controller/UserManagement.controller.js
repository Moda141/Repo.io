sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"sap/m/Dialog",
	"sap/m/CheckBox",
	"sap/m/VBox",
	"sap/m/Button",
	"sap/m/MessageBox"
], function (BaseController, JSONModel, api, Dialog, CheckBox, VBox, Button, MessageBox) {
	"use strict";
	var ROLES = ["ADMIN", "STEWARD", "REQUESTER"],
		COLUMNS = ["employee_id", "name_ar", "name_en", "email", "job_title_en", "job_title_ar", "team_id", "manager_email"];
	return BaseController.extend("repoio.console.controller.UserManagement", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ all: [], shown: [], imp: { rows: [] } }), "um");
			this.router().getRoute("users").attachPatternMatched(this.onRefresh, this);
		},
		_m: function () { return this.getView().getModel("um"); },
		onRefresh: function () {
			var that = this, m = this._m(), ar = this.lang() === "ar";
			m.setProperty("/busy", true);
			api.get("api/v1/users").then(function (list) {
				m.setProperty("/all", (list || []).map(function (u) {
					return Object.assign({}, u, {
						name: (ar ? u.displayNameAr : u.displayName) || u.displayName || u.username, job: (ar ? u.jobTitleAr : u.jobTitleEn) || "—",
						rolesText: (u.roles || []).map(function (r) { return that.text("p.role." + r); }).join(" · ") || that.text("p.um.noRoles"),
						lastSignIn: u.lastSignInAt ? u.lastSignInAt.replace("T", " ").slice(0, 16) : "—",
						statusText: that.text(!u.active ? "p.um.st.inactive" : u.mustChangePassword ? "p.um.st.mustChange" : "p.um.st.active"),
						statusState: !u.active ? "Error" : u.mustChangePassword ? "Warning" : "Success" });
				}));
				m.setProperty("/error", "");
				that.onFilter();
			}).catch(function (e) {
				m.setProperty("/all", []); m.setProperty("/shown", []);
				m.setProperty("/error", e.status === 403 ? that.text("p.um.forbidden") : api.message(e, ar));
			}).finally(function () { m.setProperty("/busy", false); });
		},
		onFilter: function () {
			var m = this._m(), q = (m.getProperty("/q") || "").toLowerCase(), all = m.getProperty("/all");
			var shown = all.filter(function (u) { return !q || [u.name, u.username, u.email, u.employeeId].join(" ").toLowerCase().indexOf(q) > -1; });
			m.setProperty("/shown", shown);
			m.setProperty("/summary", this.text("p.um.summary", [all.length]));
		},
		onTemplate: function () {
			var blob = new Blob(["﻿" + COLUMNS.join(",") + "\n"], { type: "text/csv;charset=utf-8" }), a = document.createElement("a");
			a.href = URL.createObjectURL(blob); a.download = "repoio-users-template.csv";
			document.body.appendChild(a); a.click(); a.remove();
			setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
		},
		onImportOpen: function () {
			this._file = null;
			this._m().setProperty("/imp", { rows: [], error: "", summary: "", valid: 0, committed: false, busy: false });
			this.byId("impFile").clear();
			this.byId("impDlg").open();
		},
		onImpFile: function (oEvent) {
			this._file = (oEvent.getParameter("files") || [])[0] || null;
			this._m().setProperty("/imp", { rows: [], error: "", summary: "", valid: 0, committed: false, busy: false });
		},
		_imp: function (commit) {
			var that = this, m = this._m(), ar = this.lang() === "ar";
			if (!this._file) { m.setProperty("/imp/error", this.text("p.jobs.noFile")); return; }
			m.setProperty("/imp/busy", true);
			m.setProperty("/imp/error", "");
			api.upload("api/v1/users/import" + (commit ? "?commit=true" : ""), this._file).then(function (r) {
				var rep = r.body;
				m.setProperty("/imp/valid", rep.valid);
				m.setProperty("/imp/committed", rep.committed);
				m.setProperty("/imp/summary", that.text(rep.committed ? "p.um.created" : "p.um.checked", [rep.total, rep.valid, rep.invalid]));
				m.setProperty("/imp/summaryType", rep.invalid ? "Warning" : "Success");
				m.setProperty("/imp/rows", (rep.rows || []).map(function (x) {
					return Object.assign({}, x, { detail: x.temporaryPassword ? that.text("p.um.tempPw", [x.temporaryPassword])
						: (x.errors || []).map(function (e) { return ar && e.messageAr ? e.messageAr : e.message; }).join(" · ") || "—" });
				}));
				if (rep.committed) { that.onRefresh(); }
			}).catch(function (e) { m.setProperty("/imp/error", api.message(e, ar)); })
				.finally(function () { m.setProperty("/imp/busy", false); });
		},
		onImpCheck: function () { this._imp(false); },
		onImpCommit: function () { this._imp(true); },
		onImpClose: function () { this.byId("impDlg").close(); this._m().setProperty("/imp/rows", []); },
		_user: function (oEvent) { return oEvent.getSource().getBindingContext("um").getObject(); },
		onRoles: function (oEvent) {
			var that = this, u = this._user(oEvent), boxes = ROLES.map(function (r) { return new CheckBox({ text: that.text("p.role." + r), selected: (u.roles || []).indexOf(r) > -1 }).data("role", r); }),
				oDlg = new Dialog({ title: this.text("p.um.rolesFor", [u.name]), contentWidth: "22rem",
					content: [new VBox({ renderType: "Bare", items: boxes }).addStyleClass("sapUiSmallMargin")],
					beginButton: new Button({ text: this.text("p.save"), type: "Emphasized", press: function () {
						var roles = boxes.filter(function (b) { return b.getSelected(); }).map(function (b) { return b.data("role"); });
						api.put("api/v1/users/" + u.id + "/roles", { roles: roles }).then(function () { oDlg.close(); that.onRefresh(); })
							.catch(function (e) { MessageBox.error(api.message(e, that.lang() === "ar")); });
					} }),
					endButton: new Button({ text: this.text("p.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		onReset: function (oEvent) {
			var that = this, u = this._user(oEvent), m = this._m();
			MessageBox.confirm(this.text("p.um.resetConfirm", [u.name]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				api.post("api/v1/users/" + u.id + "/resetPassword", {}).then(function (r) {
					m.setProperty("/secret", that.text("p.um.resetDone", [r.body.username, r.body.temporaryPassword]));
					that.onRefresh();
				}).catch(function (e) { m.setProperty("/error", api.message(e, that.lang() === "ar")); });
			} });
		}
	});
});
