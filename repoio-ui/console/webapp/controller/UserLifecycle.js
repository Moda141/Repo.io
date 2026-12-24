/* User management: the cycle of a user (openspec/changes/user-lifecycle): create with roles, details, edit, roles, temporary
   password, lock and unlock. Mixed into UserManagement.controller.js (CLAUDE.md rule 18), so `this` is the page's controller.
   The service keeps the rules; a message says saved only after it has answered. */
sap.ui.define([
	"sap/m/MessageToast", "sap/m/MessageBox", "sap/m/Dialog", "sap/m/Button", "sap/m/Label", "sap/m/Text", "sap/m/TextArea", "sap/m/Input",
	"sap/m/VBox", "sap/m/HBox", "sap/m/MessageStrip", "repoio/console/util/access", "repoio/console/util/live", "repoio/console/util/session"
], function (MessageToast, MessageBox, Dialog, Button, Label, Text, TextArea, Input, VBox, HBox, MessageStrip, A, Live, Session) {
	"use strict";

	var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, MOBILE = /^\+?[0-9][0-9 \-]{6,18}[0-9]$/;

	return {
		/* What the service refused, in the page's language */
		_failed: function (e) {
			var ar = this._ar(), errs = (e && e.errors) || [];
			MessageBox.error(errs.length ? errs.map(function (x) { return ar && x.messageAr ? x.messageAr : x.message; }).join("\n") : (e && e.detail) || this.text("p.rf.failed"));
		},
		/* The directory as the service has it now, on the page and in an open details dialog */
		_reload: function () {
			this._d = this.getOwnerComponent().getModel("users").getData();
			this._idx = A.index(this._d.org);
			this._now = new Date(this._d.now);
			this._refresh();
			var o = this.byId("umUserDlg");
			if (o && o.isOpen() && A.user(this._d, this._ud)) { this._fillUser(); this._fillHistory(); }
		},

		/* ---------- create and edit ---------- */
		onManual: function (oEvent) {
			({ import: this._import, template: this.onTemplate, roles: this.onUploadAsg })[oEvent.getParameter("item").getKey()].call(this);
		},
		onCreateUser: function () {
			var k = this.viewModel().getProperty("/um/unit"), team = k && this._idx[k].unit.type === "team" ? k : "";
			this._userForm({ mode: "create", title: this.text("um.create"), btn: this.text("um.create.btn"), nameAr: "", nameEn: "", id: "", email: "", mobile: "", titleEn: "", titleAr: "", team: team, manager: "", roles: [] });
		},
		onEditUser: function () { this._editUser(this._ud); },
		_editUser: function (sEmp) {
			var e = this._emp(sEmp);
			this._userForm({ mode: "edit", userId: e.userId, title: this.text("um.edit.title", [this._ename(e)]), btn: this.text("common.save"), nameAr: e.ownAr, nameEn: e.ownEn, id: e.id, email: e.email,
				mobile: e.mobile, titleEn: e.ownTitleEn, titleAr: e.ownTitleAr, team: e.team, manager: e.manager, roles: [] });
		},
		_userForm: function (o) {
			var that = this, vm = this.viewModel();
			o.vs = {};
			vm.setProperty("/um/roleList", this._d.roles.map(function (r) { return { key: r.id, text: that._t(r) }; }));
			vm.setProperty("/um/c", o);
			this._dlg("umCreateDlg").then(function (d) { d.open(); });
		},
		/* Create: the account, then its roles; the temporary password is shown whatever happens to the roles, as it is shown once */
		onCreateSave: function (oEvent) {
			var that = this, vm = this.viewModel(), o = vm.getProperty("/um/c"), oDlg = oEvent.getSource().getParent(), make = o.mode === "create",
				t = function (v) { return String(v || "").trim(); }, named = !!(t(o.nameAr) || t(o.nameEn)), mobileOk = !t(o.mobile) || MOBILE.test(t(o.mobile)),
				idOk = !make || !!t(o.id), mailOk = !make || EMAIL.test(t(o.email)), managerOk = !t(o.manager) || EMAIL.test(t(o.manager)), st = function (b) { return b ? "None" : "Error"; };
			vm.setProperty("/um/c/vs", { nameAr: st(named), nameEn: st(named), id: st(idOk), email: st(mailOk), mobile: st(mobileOk), manager: st(managerOk) });
			if (!named || !idOk || !mailOk || !mobileOk || !managerOk) { MessageBox.error(this.text(make ? "um.v.form" : "um.v.edit")); return; }
			var body = { name_ar: t(o.nameAr), name_en: t(o.nameEn), mobile: t(o.mobile), job_title_en: t(o.titleEn), job_title_ar: t(o.titleAr), team_id: t(o.team), manager_email: t(o.manager) };
			oDlg.setBusy(true);
			(make ? Live.createUser(Object.assign({ employee_id: t(o.id), email: t(o.email) }, body), o.roles) : Live.updateUser(o.userId, body)).then(function (r) {
				oDlg.setBusy(false); oDlg.close();
				that._reload();
				if (make) { that._showPassword(r.user.username, r.temporaryPassword, r.rolesFailed); } else { MessageToast.show(that.text("um.t.saved")); }
			}).catch(function (e) { oDlg.setBusy(false); that._failed(e); });
		},
		/* A temporary password, shown once, with a button that copies it */
		_showPassword: function (sUser, sPassword, bRolesFailed) {
			var that = this, oIn = new Input({ value: sPassword, editable: false, textDirection: "LTR", width: "100%" }).addStyleClass("repoioMono"),
				oDlg = new Dialog({ title: this.text("um.pw.title"), contentWidth: "28rem", content: [new VBox({ items: [
					new MessageStrip({ type: "Warning", showIcon: true, text: this.text("um.pw.roles"), visible: !!bRolesFailed }).addStyleClass("sapUiSmallMarginBottom"),
					new Label({ text: this.text("p.um.username") }), new Text({ text: sUser, textDirection: "LTR" }).addStyleClass("sapUiSmallMarginBottom"),
					new Label({ text: this.text("um.res.password"), labelFor: oIn }),
					new HBox({ alignItems: "Center", items: [oIn, new Button({ icon: "sap-icon://copy", text: this.text("um.pw.copy"), type: "Transparent", press: function () {
						(navigator.clipboard ? navigator.clipboard.writeText(sPassword) : Promise.reject()).then(function () { MessageToast.show(that.text("um.pw.copied")); },
							function () { oIn.focus(); oIn.selectText(0, sPassword.length); MessageToast.show(that.text("um.pw.select")); });
					} }).addStyleClass("sapUiTinyMarginBegin")] }),
					new Text({ text: this.text("um.pw.note") }).addStyleClass("repoioUmMuted sapUiSmallMarginTop")] }).addStyleClass("sapUiSmallMargin")],
					endButton: new Button({ text: this.text("common.close"), type: "Emphasized", press: function () { oDlg.close(); } }), afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		onResetPassword: function () {
			var that = this, u = A.user(this._d, this._ud) || {};
			MessageBox.confirm(this.text("p.um.resetConfirm", [u.upn]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				Live.resetPassword(u.userId).then(function (r) { that._showPassword(r.username, r.temporaryPassword); that._reload(); }).catch(that._failed.bind(that));
			} });
		},

		/* ---------- roles: one user or several ---------- */
		/* add: { employee ID: [roles] }. Each user is saved by the service; the message counts only those it kept. */
		_grant: function (add) {
			var that = this, d = this._d, ids = Object.keys(add), before = this._sodBefore(ids), list = ids.map(function (id) {
				var u = A.user(d, id);
				return { id: id, userId: u.userId, roles: u.direct.concat(add[id]).filter(function (r, i, a) { return a.indexOf(r) === i; }) };
			});
			this.getView().setBusy(true);
			return Live.setRolesOf(list).then(function (failed) {
				that.getView().setBusy(false);
				that._reload();
				if (failed.length) {
					MessageBox.error(that.text("um.t.rolesFailed", [failed.map(function (f) { return that._ename(that._emp(f.id)) + (f.detail ? ": " + f.detail : ""); }).join("\n")]));
				} else { MessageToast.show(that.text("um.t.granted", [ids.length])); that._sodWarn(ids, before); }
			}).catch(function (e) { that.getView().setBusy(false); that._failed(e); });
		},
		_pickRolesFor: function (aIds, sTitle) {
			var that = this, d = this._d, free = d.roles.filter(function (r) { return aIds.some(function (id) { return A.user(d, id).direct.indexOf(r.id) < 0; }); });
			A.pickRoles(this, free, sTitle, function (aRoles) {
				var add = {};
				aIds.forEach(function (id) { add[id] = aRoles; });
				that._grant(add);
			});
		},
		onBulkAssign: function () {
			var ids = this.byId("userTable").getSelectedItems().map(function (it) { return it.getBindingContext("view").getProperty("id"); });
			this._pickRolesFor(ids, this.text("um.bulk.title", [ids.length]));
		},
		onUserAddRole: function () { this._pickRolesFor([this._ud], this.text("um.ud.addRole")); },
		onUserRemoveRole: function (oEvent) {
			var that = this, r = oEvent.getSource().getBindingContext("view").getObject(), u = A.user(this._d, this._ud);
			if (!A.keepsAdmin(this._d, this._idx, function (c) { c.users.forEach(function (x) { if (x.employee === u.employee) { x.direct = x.direct.filter(function (y) { return y !== r.id; }); } }); })) { this._noAdminLeft(); return; }
			MessageBox.confirm(this.text("um.ud.removeConfirm", [r.text]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				Live.setRoles(u.userId, u.direct.filter(function (x) { return x !== r.id; })).then(function () { that._reload(); MessageToast.show(that.text("um.t.rvRemoved")); }).catch(that._failed.bind(that));
			} });
		},

		/* ---------- business user details ---------- */
		onOpenUser: function (oEvent) {
			var o = this.rowContext(oEvent, "view").getObject();
			this.router().navTo("users", { user: o.id }, true);
		},
		onOpenEmpUser: function (oEvent) { this.onOpenUser(oEvent); },
		_openUser: function (sEmp) {
			var that = this, e = this._emp(sEmp), u = A.user(this._d, sEmp);
			if (!e || !u) { return; }
			this._ud = sEmp;
			this._fillUser("general");
			this._fillHistory();
			this._dlg("umUserDlg").then(function (o) {
				if (!o.isOpen()) { o.attachEventOnce("afterClose", function () { if (!that._noBack && /^admin\/users\/./.test(that.router().getHashChanger().getHash())) { that.router().navTo("users", {}, true); } that._noBack = false; }); o.open(); }
			});
		},
		/* History from the service: sign-ins, password changes, creation, corrections and role changes (auth_event) */
		_fillHistory: function () {
			var that = this, sEmp = this._ud;
			Live.userHistory(A.user(this._d, sEmp).userId).then(function (list) {
				if (that._ud !== sEmp) { return; }
				that.viewModel().setProperty("/um/ud/history", (list || []).map(function (h) {
					var key = "um.h." + h.event + (h.event === "signin" && !h.success ? ".fail" : "");
					return { text: that.text(key) + (h.detail ? " · " + h.detail : ""), at: String(h.at || "").replace("T", " ").slice(0, 16),
						icon: h.event === "signin" || h.event === "signout" ? "sap-icon://log" : h.event === "roles" ? "sap-icon://role" : "sap-icon://edit" };
				}));
			}).catch(function () { /* the history stays empty */ });
		},
		_fillUser: function (sTab) {
			var that = this, d = this._d, e = this._emp(this._ud), u = A.user(d, this._ud),
				st = A.status(d, u, e), sv = A.STATUS[st], eff = A.effective(d, this._idx, u, e), cf = A.conflicts(d, this._idx, u, e);
			var roles = eff.map(function (x) {
				var r = A.role(d, x.role), via = x.type === "direct" ? that.text("um.via.direct") : that.text("um.via." + x.type, [that._t(x.unit)]);
				return { id: r.id, text: that._t(r), icon: r.icon, sensitive: r.sensitive, domainsText: that._domainsText(r), type: x.type,
					viaText: via + (x.until ? " · " + that.text("um.until.short", [x.until]) : ""), viaState: x.until ? "Warning" : x.type === "direct" ? "Information" : "None",
					viaIcon: x.until ? "sap-icon://fob-watch" : x.type === "direct" ? "sap-icon://person-placeholder" : A.TYPE_ICON[x.type],
					viaTip: x.also.length ? that.text("um.via.also", [x.also.map(function (a) { return a.type === "direct" ? that.text("um.via.direct") : that._t(a.unit); }).join(", ")]) : "" };
			});
			var order = d.permissions.map(function (x) { return x.id; });
			var access = A.access(d, this._idx, u, e).sort(function (a, b) { return order.indexOf(a.perm) - order.indexOf(b.perm); }).map(function (a) {
				var pm = d.permissions.filter(function (x) { return x.id === a.perm; })[0];
				return { text: that._t(pm), sensitive: !!pm.sensitive, group: that.text("ra.pg." + pm.group), domainsText: that._domText(Object.keys(a.domains)),
					viaText: a.roles.map(function (r) { return that._roleText(r); }).join(", ") };
			});
			this.viewModel().setProperty("/um/ud", {
				tab: sTab || this.viewModel().getProperty("/um/ud/tab") || "general",
				initials: this._initials(e.nameEn), nameText: this._ename(e), sub: [this._ar() ? e.title_ar : e.title_en, this._unitPath(e.team)].filter(Boolean).join(" · "),
				id: e.id, email: e.email, title: (this._ar() ? e.title_ar : e.title_en) || "—", path: this._unitPath(e.team, true) || "—", manager: this._managerText(e), mobile: e.mobile || "—", me: u.upn === Session.username(),
				upn: u.upn, statusText: this.text("um.st." + st), statusState: sv[0], statusIcon: sv[1], statusNote: this.text("um.stNote." + st, [e.left || u.validTo || u.validFrom || "", u.lockReason || "—"]),
				locked: !!u.locked, left: !!e.left, canLock: !e.left && u.upn !== Session.username(),
				validityText: this._validityText(u), lastText: u.lastSignIn ? u.lastSignIn.replace("T", " ").slice(0, 16) : this.text("um.never"),
				roles: roles, access: access, history: [],
				conflicts: cf.map(function (c) { return { text: that._t(c.rule) + (c.domains.length ? " — " + that._domText(c.domains) : ""), roles: c.roles.map(function (r) { return that._roleText(r); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(" + ") }; }),
				conflictText: cf.length ? this.text("um.sod.user", [cf.map(function (c) { return that._t(c.rule) + (c.domains.length ? " (" + that._domText(c.domains) + ")" : ""); }).join("; ")]) : ""
			});
		},
		/* Lock and unlock go to the Admin API; it keeps the last administrator and refuses the caller's own account */
		_lockCall: function (oCall, toastKey) {
			var that = this;
			return oCall.then(function () {
				that._reload();
				MessageToast.show(that.text(toastKey));
			}).catch(that._failed.bind(that));
		},
		onLockUser: function () {
			var that = this, u = A.user(this._d, this._ud);
			if (u.locked) { this._lockCall(Live.unlockUser(u.userId), "um.t.unlocked"); return; }
			var oTa = new TextArea({ width: "100%", rows: 3, maxLength: 300, placeholder: this.text("um.lock.ph"), liveChange: function () { oTa.setValueState("None"); } });
			var oDlg = new Dialog({ title: this.text("um.lock.title", [this.viewModel().getProperty("/um/ud/nameText")]), contentWidth: "28rem", type: "Message", state: "Warning",
				content: [new VBox({ items: [new Text({ text: this.text("um.lock.note") }).addStyleClass("sapUiSmallMarginBottom"), new Label({ text: this.text("um.lock.reason"), required: true, labelFor: oTa }), oTa] })],
				beginButton: new Button({ text: this.text("um.lock.btn"), type: "Reject", press: function () {
					var r = oTa.getValue().trim(); if (!r) { oTa.setValueState("Error"); return; }
					oDlg.close();
					that._lockCall(Live.lockUser(u.userId, r), "um.t.locked");
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		}
	};
});
