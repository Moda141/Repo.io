sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/api",
	"sap/m/MessageToast",
	"sap/m/MessageBox"
], function (BaseController, api, MessageToast, MessageBox) {
	"use strict";

	var URL = "api/v1/system-settings",
		SECTIONS = [["session", "sap-icon://shield"], ["dataQuality", "sap-icon://quality-issue"], ["backup", "sap-icon://save"]];

	var clone = function (o) { return JSON.parse(JSON.stringify(o)); };

	/* System configuration (openspec/changes/system-settings): only settings that change what the platform does. The console
	   edits a copy; each changed section is one audited call, and the server checks the ranges. */
	return BaseController.extend("repoio.console.controller.SystemConfig", {
		onInit: function () {
			this.viewModel().setProperty("/sc", { sec: "session", dirty: false, busy: false, w: null, sections: [], copies: [] });
			this.router().getRoute("system").attachPatternMatched(this._onMatched, this);
			this.viewModel().attachPropertyChange(function (e) {
				var c = e.getParameter("context"), p = (c ? c.getPath() + "/" : "") + (e.getParameter("path") || "");
				if (p.indexOf("/sc/w") === 0) { this._sections(); }
			}, this);
		},
		_onMatched: function (oEvent) {
			var sec = (oEvent.getParameter("arguments") || {}).section, vm = this.viewModel();
			if (sec && SECTIONS.some(function (s) { return s[0] === sec; })) { vm.setProperty("/sc/sec", sec); }
			if (!vm.getProperty("/sc/dirty")) { this._read(); }
			this._sections();
		},
		_read: function () {
			var that = this;
			this.viewModel().setProperty("/sc/busy", true);
			return api.get(URL).then(function (r) { that._show(r); }).catch(function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); })
				.then(function () { that.viewModel().setProperty("/sc/busy", false); });
		},
		_show: function (r) {
			var vm = this.viewModel(), that = this, gb = function (kb) { return typeof kb === "number" ? that.text("sc.bk.gb", [(kb / 1048576).toFixed(kb < 10485760 ? 2 : 0)]) : "—"; };
			this._saved = { session: r.session, dataQuality: r.dataQuality, backup: r.backup };
			vm.setProperty("/sc/w", clone(this._saved));
			vm.setProperty("/sc/copies", (r.backupStatus || []).map(function (c) {
				return { kind: that.text("sc.bk.kind." + c.kind), last: c.lastAt ? that.fmt.dateTime ? that.fmt.dateTime(c.lastAt) : new Date(c.lastAt).toLocaleString("en-GB") : that.text("sc.bk.none"),
					copies: String(c.copies), size: gb(c.sizeKb), free: gb(c.freeKb) };
			}));
			this._sections();
		},
		_changed: function () {
			var w = this.viewModel().getProperty("/sc/w"), s = this._saved;
			return w && s ? SECTIONS.map(function (x) { return x[0]; }).filter(function (k) { return JSON.stringify(w[k]) !== JSON.stringify(s[k]); }) : [];
		},
		_sections: function () {
			var that = this, vm = this.viewModel(), cur = vm.getProperty("/sc/sec"), ch = this._changed();
			vm.setProperty("/sc/dirty", ch.length > 0);
			vm.setProperty("/sc/dirtyText", ch.length ? this.text("sc.dirty", [ch.map(function (k) { return that.text("sc.sec." + k); }).join(", ")]) : "");
			vm.setProperty("/sc/sections", SECTIONS.map(function (s) {
				return { key: s[0], text: that.text("sc.sec." + s[0]), icon: s[1], selected: s[0] === cur, info: ch.indexOf(s[0]) > -1 ? that.text("sc.unsaved") : "" };
			}));
		},
		onSection: function (oEvent) {
			this.viewModel().setProperty("/sc/sec", oEvent.getParameter("listItem").getBindingContext("view").getProperty("key"));
			this._sections();
		},
		onSave: function () {
			var that = this, vm = this.viewModel(), w = vm.getProperty("/sc/w"), ch = this._changed();
			vm.setProperty("/sc/busy", true);
			ch.reduce(function (p, k) { return p.then(function () { return api.put(URL + "/" + k, w[k]); }).then(function () { that._saved[k] = clone(w[k]); }); }, Promise.resolve())
				.then(function () { MessageToast.show(that.text("sc.t.saved", [ch.length])); })
				.catch(function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); })
				.then(function () { vm.setProperty("/sc/busy", false); that._sections(); });
		},
		onDiscard: function () {
			this.viewModel().setProperty("/sc/w", clone(this._saved));
			this._sections();
			MessageToast.show(this.text("sc.t.discarded"));
		}
	});
});
