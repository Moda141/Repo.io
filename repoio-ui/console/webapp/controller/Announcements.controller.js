sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/feedApi",
	"repoio/console/util/directory",
	"repoio/console/util/access",
	"sap/ui/core/Fragment",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"repoio/console/util/semantic"
], function (BaseController, Api, Directory, A, Fragment, MessageToast, MessageBox, Sem) {
	"use strict";

	var TYPE = { info: ["sap-icon://message-information", "#0a6ed1", "Information"], maintenance: ["sap-icon://wrench", "#e9730c", "Warning"], release: ["sap-icon://notification-2", "#107e3e", "Success"] },
		STATE = Sem.GROUPS.lifecycle;

	/* Announcements (J13): an admin writes, schedules, publishes and retires them; Feeds and Home show the ones for the reader. */
	return BaseController.extend("repoio.console.controller.Announcements", {
		onInit: function () {
			this.viewModel().setProperty("/an", { q: "", st: "all", rows: [], e: { vs: {}, history: [], audItems: [] } });
			this.router().getRoute("announcements").attachPatternMatched(this._onMatched, this);
		},
		_onMatched: function (oEvent) {
			var that = this, oU = this.getOwnerComponent().getModel("users"), sId = oEvent.getParameter("arguments").id;
			Promise.all([oU.dataLoaded(), this.getOwnerComponent().bundleReady, Directory.load()]).then(function () {
				that._u = oU.getData();
				return that._read();
			}).then(function () {
				if (sId === "new") { that.onCreate(); } else if (sId) { that._open(sId); }
			});
		},
		_read: function () {
			var that = this;
			return Api.all().then(function (l) { that._list = l; that._apply(); }, function (e) { that._list = []; that._apply(); that._failed(e); });
		},
		_failed: function (e) { MessageBox.error((e && e.detail) || this.text("p.rf.failed")); },

		_ar: function () { return this.lang() === "ar"; },
		_now: function () { return Api.local(new Date().toISOString()); },
		_fmt: function (s) { return s ? s.replace("T", " ") : ""; },
		_window: function (a) { return a.from ? this._fmt(a.from) + " → " + (a.until ? this._fmt(a.until) : this.text("an.f.noEnd")) : "—"; },
		_audText: function (aud) {
			if (aud.kind === "role") { var r = A.role(this._u, aud.value); return this.text("an.aud.roleX", [r ? (this._ar() ? r.ar : r.en) : aud.value]); }
			return this.text("an.aud.all");
		},
		_apply: function () {
			var that = this, vm = this.viewModel(), f = vm.getProperty("/an"), q = (f.q || "").toLowerCase(), ar = this._ar();
			var rows = this._list.map(function (a) { return { a: a, st: a.state }; }).filter(function (x) {
				if (f.st === "ended" && ["expired", "retired"].indexOf(x.st) < 0) { return false; }
				if (["live", "scheduled", "draft"].indexOf(f.st) > -1 && x.st !== f.st) { return false; }
				return !q || [x.a.id, x.a.en, x.a.ar, x.a.body_en, x.a.body_ar].join(" ").toLowerCase().indexOf(q) > -1;
			}).sort(function (x, y) {
				var o = ["live", "scheduled", "draft", "expired", "retired"];
				return o.indexOf(x.st) - o.indexOf(y.st) || (x.a.updated < y.a.updated ? 1 : -1);
			}).map(function (x) {
				var a = x.a, t = TYPE[a.type] || TYPE.info, s = STATE[x.st];
				return { id: a.id, titleText: ar ? a.ar : a.en, bodyText: (ar ? a.body_ar : a.body_en) || "—", icon: t[0], iconColor: t[1],
					audienceText: that._audText(a.audience), windowText: that._window(a), statusText: that.text("an.st." + x.st), statusState: s[0], statusIcon: s[1],
					pinned: a.pinned && x.st !== "retired" && x.st !== "expired", author: Directory.name(a.author, ar), authorKey: a.author, updatedText: that._fmt(a.updated).slice(0, 16) };
			});
			var live = this._list.filter(function (a) { return a.state === "live"; }), pin = live.filter(function (a) { return a.pinned; })[0];
			vm.setProperty("/an/rows", rows);
			vm.setProperty("/an/title", this.text("an.title", [rows.length]));
			vm.setProperty("/an/liveText", live.length ? this.text(pin ? "an.liveText" : "an.liveTextNoPin", [live.length, pin ? (ar ? pin.ar : pin.en) : ""]) : "");
		},
		onFilter: function () { this._apply(); },

		/* ---------- editor ---------- */
		_dlg: function () {
			var that = this;
			if (!this._p) {
				this._p = Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.AnnouncementEditor", controller: this }).then(function (o) {
					that.getView().addDependent(o);
					o.attachAfterClose(function () { if (/^admin\/announcements\/./.test(that.router().getHashChanger().getHash())) { that.router().navTo("announcements", {}, true); } });
					return o;
				});
			}
			return this._p;
		},
		onCreate: function () {
			this._edit({ id: "", type: "info", en: "", ar: "", body_en: "", body_ar: "", audience: { kind: "all", value: "" }, from: "", until: "", pinned: false, status: "draft" }, true);
		},
		onOpen: function (oEvent) { this.router().navTo("announcements", { id: oEvent.getSource().getBindingContext("view").getProperty("id") }, true); },
		_open: function (sId) { var a = this._list.filter(function (x) { return x.id === sId; })[0]; if (a) { this._edit(a, false); } },
		_edit: function (a, bNew) {
			var that = this, st = bNew ? "draft" : a.state, editable = ["draft", "scheduled", "live"].indexOf(st) > -1;
			this._cur = bNew ? null : a;
			this.viewModel().setProperty("/an/e", {
				isNew: bNew, tab: "edit", status: st, editable: editable, canRetire: st === "live" || st === "scheduled",
				dlgTitle: bNew ? this.text("an.create") : a.id + " · " + this.text("an.st." + st),
				lockText: this.text(st === "retired" ? "an.lock.retired" : "an.lock.expired"),
				publishText: this.text(st === "draft" ? "an.publish" : "an.update"),
				type: a.type, en: a.en, ar: a.ar, body_en: a.body_en, body_ar: a.body_ar, aud: a.audience.kind, audValue: a.audience.value,
				from: a.from, until: a.until, pinned: a.pinned, vs: {},
				history: []
			});
			this._audItems(); this.onPreview();
			if (!bNew) {
				Api.history(a).then(function (h) {
					that.viewModel().setProperty("/an/e/history", h.map(function (x) {
						return { text: that.text("an.h." + x.action.split(":").pop()), meta: that._fmt(Api.local(x.at)) + " · " + Directory.name(x.actor, that._ar()), icon: "sap-icon://edit" };
					}));
				});
			}
			this._reach();
			this._dlg().then(function (o) { if (!o.isOpen()) { o.open(); } });
		},
		_audItems: function () {
			var that = this, vm = this.viewModel(), k = vm.getProperty("/an/e/aud"), items = [];
			if (k === "role") { items = this._u.roles.map(function (r) { return { key: r.id, text: that._ar() ? r.ar : r.en }; }); }
			vm.setProperty("/an/e/audItems", items);
			if (k !== "all" && !items.some(function (i) { return i.key === vm.getProperty("/an/e/audValue"); })) { vm.setProperty("/an/e/audValue", items.length ? items[0].key : ""); }
			if (k === "all") { vm.setProperty("/an/e/audValue", ""); }
		},
		onAudKind: function () { this._audItems(); this.onPreview(); this._reach(); },
		/* How many active users the audience has today */
		_reach: function () {
			var vm = this.viewModel(), that = this;
			Api.reach(vm.getProperty("/an/e/aud") === "role" ? vm.getProperty("/an/e/audValue") : undefined).then(function (n) { vm.setProperty("/an/e/reachText", that.text("an.reach", [n])); }, function () { vm.setProperty("/an/e/reachText", ""); });
		},
		onPreview: function () {
			var vm = this.viewModel(), e = vm.getProperty("/an/e"), ar = this._ar(), t = TYPE[e.type] || TYPE.info,
				title = (ar ? e.ar : e.en) || this.text("an.preview.empty"), body = ar ? e.body_ar : e.body_en;
			vm.setProperty("/an/e/previewText", title + (body ? " — " + body : ""));
			vm.setProperty("/an/e/previewType", t[2]);
		},
		_validate: function (bPublish) {
			var vm = this.viewModel(), e = vm.getProperty("/an/e"), now = this._now(), err = [], vs = {};
			if (!e.en || !e.ar) { err.push(this.text("an.v.title")); vs.en = e.en ? "None" : "Error"; vs.ar = e.ar ? "None" : "Error"; }
			if (e.aud !== "all" && !e.audValue) { err.push(this.text("an.v.aud")); vs.aud = "Error"; }
			if (bPublish && !e.from) { err.push(this.text("an.v.from")); vs.from = "Error"; }
			if (e.from && e.until && e.until <= e.from) { err.push(this.text("an.v.order")); vs.until = "Error"; }
			if (bPublish && e.until && e.until <= now) { err.push(this.text("an.v.past")); vs.until = "Error"; }
			vm.setProperty("/an/e/vs", vs);
			if (err.length) { MessageBox.error(err.join("\n")); return false; }
			return true;
		},
		/* Runs a call, then shows the list as the service holds it */
		_after: function (p, toast) {
			var that = this, vm = this.viewModel();
			vm.setProperty("/an/e/busy", true);
			p.then(function (r) {
				vm.setProperty("/an/e/busy", false);
				that.byId("anDlg").close();
				MessageToast.show(that.text(typeof toast === "function" ? toast(r) : toast));
				return that._read();
			}, function (e) { vm.setProperty("/an/e/busy", false); that._failed(e); });
		},
		_save: function (publish) { var e = this.viewModel().getProperty("/an/e"); return this._cur ? Api.save(this._cur, e, publish) : Api.create(e, publish); },
		onSaveDraft: function () { if (this._validate(false)) { this._after(this._save(false), "an.t.draft"); } },
		onPublish: function () {
			if (!this._validate(true)) { return; }
			var draft = !this._cur || this._cur.state === "draft";
			this._after(this._save(true), function (a) { return a.state === "scheduled" ? "an.t.scheduled" : draft ? "an.t.published" : "an.t.updated"; });
		},
		onRetire: function () {
			var that = this, a = this._cur;
			MessageBox.confirm(this.text("an.retireConfirm", [this._ar() ? a.ar : a.en]), { onClose: function (x) { if (x === MessageBox.Action.OK) { that._after(Api.retire(a), "an.t.retired"); } } });
		},
		onDuplicate: function () {
			var a = JSON.parse(JSON.stringify(this._cur)), sFrom = this._cur.id;
			Object.assign(a, { id: "", from: "", until: "", pinned: false, state: "draft" });
			this._edit(a, true);
			this.viewModel().setProperty("/an/e/dlgTitle", this.text("an.duplicateOf", [sFrom]));
		},
		onDelete: function () {
			var that = this, a = this._cur;
			MessageBox.confirm(this.text("an.deleteConfirm"), { onClose: function (x) { if (x === MessageBox.Action.OK) { that._after(Api.remove(a), "an.t.deleted"); } } });
		},
		onClose: function () { this.byId("anDlg").close(); }
	});
});
