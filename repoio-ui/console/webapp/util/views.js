/* Saved list views and the filter reset (openspec/changes/saved-list-views), as SAP Fiori's variant management does.
   A list page starts from Standard each time the user comes back to it, unless they pinned it ("Keep my filters").
   Its views menu lists Standard, the page's preset views, and the user's own saved views, which the service keeps per
   user so they follow them to any browser. The page gives three functions: capture() (its state: tab, search,
   filters, sort), apply(state) and reset() (its standard state). Layout (columns, the repository picked) is not part
   of a view and never resets. */
sap.ui.define([
	"sap/m/Menu",
	"sap/m/MenuItem",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/Input",
	"sap/m/Label",
	"sap/m/Text",
	"sap/m/VBox",
	"sap/m/MessageToast",
	"repoio/console/util/api"
], function (Menu, MenuItem, Dialog, Button, Input, Label, Text, VBox, MessageToast, api) {
	"use strict";

	var CHECK = "sap-icon://accept", cache = {}; // page -> promise of the user's views, for this load

	function local(key, value) {
		try {
			if (value === undefined) { return JSON.parse(window.localStorage.getItem(key) || "null"); }
			if (value === null) { window.localStorage.removeItem(key); } else { window.localStorage.setItem(key, JSON.stringify(value)); }
		} catch (e) { /* storage blocked: nothing kept on this browser */ }
		return null;
	}
	function copy(o) { return JSON.parse(JSON.stringify(o || {})); }

	/* A page whose state is a few model paths gives them, and what to run once they change (after) */
	function byPaths(ctrl, o) {
		var M = function () { return o.model ? ctrl.getView().getModel(o.model) : ctrl.viewModel(); }, defs = null,
			grab = function () { var s = {}; o.paths.forEach(function (p) { var v = M() && M().getProperty(p); if (v !== undefined) { s[p] = JSON.parse(JSON.stringify(v)); } }); return s; },
			set = function (v) {
				o.paths.forEach(function (p) { if (v && v[p] !== undefined) { M().setProperty(p, JSON.parse(JSON.stringify(v[p]))); } });
				// before the page's data is in, the page's own route handler draws it; nothing to redraw yet
				if (o.after) { try { o.after.call(ctrl); } catch (e) { /* not drawn yet */ } }
			};
		o.capture = grab;
		o.apply = function (v) { set(Object.assign({}, defs || {}, v)); };
		o.reset = function () { if (defs) { set(defs); } };
		o.start = function () { if (!defs && M()) { defs = grab(); } };
		o.watch = M;
	}

	function Views(ctrl, o) {
		if (o.paths) { byPaths(ctrl, o); }
		this.c = ctrl;
		this.o = o;
		this.current = "";     // "" is Standard; a preset key; or a saved view's name
		this.saved = [];
		this.shown = false;    // the page is on screen
		this.fresh = true;     // the next enter() starts the page again (first open, or after leaving)
		var that = this, routes = o.routes || [];
		ctrl.router().attachRouteMatched(function (e) {
			var name = e.getParameter("name");
			if (routes.indexOf(name) > -1) { return; }
			if (that.shown) {
				// leaving the page: a pinned page keeps its state for next time, the rest start again
				if (that.pinned()) { local(that._key("last"), { view: that.current, state: that._capture(), base: that.base }); }
				that.shown = false;
				that.fresh = true;
			}
		});
	}

	Views.prototype = {
		_key: function (k) { return "repoio-view-" + k + "-" + this.o.page; },
		_t: function (k, a) { return this.c.text(k, a); },
		_capture: function () { try { return copy(this.o.capture()); } catch (e) { return {}; } },
		pinned: function () { return !!local(this._key("pin")); },

		/* Call first in the page's route handler, before it applies the route's own parameters. */
		enter: function () {
			var first = !this.shown && this.fresh, that = this;
			if (this.o.start) { this.o.start(); }
			// the user's own changes to the filters mark the view changed ("*")
			if (this.o.watch && !this._watched && this.o.watch()) { this._watched = true; this.o.watch().attachPropertyChange(function () { that.refresh(); }); }
			this.shown = true;
			if (first) {
				this.fresh = false;
				var last = this.pinned() ? local(this._key("last")) : null;
				if (last && last.state) { this.current = last.view || ""; this.o.apply(copy(last.state)); this.base = last.base; }
				else { this.current = ""; this.o.reset(); this._base(); }
			}
			this._load();
			return first;
		},

		/* The user's saved views, from the service (moved there once from this browser's older list, if any). */
		_load: function () {
			var that = this, page = this.o.page;
			if (!this.o.button) { return Promise.resolve([]); }
			if (!cache[page]) {
				var old = this.o.legacy ? local(this.o.legacy) : null;
				cache[page] = (old && old.length ? Promise.all(old.map(function (x) {
					var s = copy(x); delete s.name;
					return api.post("api/v1/ui-views", { page: page, name: x.name, state: s }).catch(function () { return null; });
				})).then(function () { local(that.o.legacy, null); }) : Promise.resolve()).then(function () {
					return api.getQuiet("api/v1/ui-views", { page: page });
				}).catch(function () { delete cache[page]; return []; });
			}
			return cache[page].then(function (list) { that.saved = list || []; that._menu(); return that.saved; });
		},
		_reload: function () { delete cache[this.o.page]; return this._load(); },

		/* The state the current view stands for: the menu shows "*" once the page's state differs from it. */
		_base: function () { this.base = JSON.stringify(this._capture()); },
		refresh: function () {
			var btn = this.c.byId(this.o.button);
			if (btn) { btn.setText(this._label() + (this.base !== undefined && JSON.stringify(this._capture()) !== this.base ? " *" : "")); }
		},
		_presets: function () { return this.o.presets || []; },
		_ptext: function (p) { return typeof p.text === "function" ? p.text() : p.text; },
		_label: function () {
			var cur = this.current, p = this._presets().filter(function (x) { return x.key === cur; })[0];
			return !cur ? this._t("v.standard") : p ? this._ptext(p) : cur;
		},
		_menu: function () {
			var that = this, btn = this.c.byId(this.o.button), cur = this.current, isSaved = this.saved.some(function (x) { return x.name === cur; });
			if (!btn) { return; } // a page with the reset only
			var menu = new Menu({ itemSelected: this._select.bind(this) });
			menu.addItem(new MenuItem({ text: this._t("v.standard"), key: "__std", icon: cur ? "" : CHECK }));
			this._presets().forEach(function (x) { menu.addItem(new MenuItem({ text: that._ptext(x), key: "p:" + x.key, icon: x.key === cur ? CHECK : "" })); });
			this.saved.forEach(function (x, i) { menu.addItem(new MenuItem({ text: x.name, key: "s:" + x.name, icon: x.name === cur ? CHECK : "", startsSection: i === 0 })); });
			menu.addItem(new MenuItem({ text: this._t("v.save"), key: "__save", icon: "sap-icon://save", startsSection: true }));
			if (isSaved) { menu.addItem(new MenuItem({ text: this._t("v.delete", [cur]), key: "__del", icon: "sap-icon://delete" })); }
			menu.addItem(new MenuItem({ text: this._t("v.pin"), key: "__pin", icon: this.pinned() ? CHECK : "", startsSection: true }));
			if (btn.getMenu()) { btn.getMenu().destroy(); }
			btn.setMenu(menu);
			this.refresh();
			btn.setIcon(this.pinned() ? "sap-icon://pushpin-off" : "");
			btn.setTooltip(this.pinned() ? this._t("v.pinnedTip") : this._t("v.tip"));
		},
		_select: function (e) {
			var k = e.getParameter("item").getKey(), that = this;
			if (k === "__save") { this._save(); return; }
			if (k === "__pin") {
				var on = !this.pinned();
				local(this._key("pin"), on ? true : null);
				if (!on) { local(this._key("last"), null); }
				MessageToast.show(this._t(on ? "v.pinOn" : "v.pinOff"));
			} else if (k === "__del") {
				var v = this.saved.filter(function (x) { return x.name === that.current; })[0];
				if (v) {
					api.del("api/v1/ui-views/" + v.id).then(function () {
						MessageToast.show(that._t("v.deleted", [v.name]));
						that.current = ""; that.o.reset(); that._base(); that._reload();
					}).catch(function () { MessageToast.show(that._t("v.failed")); });
				}
				return;
			} else if (k === "__std") { this.current = ""; this.o.reset(); }
			else if (k.indexOf("p:") === 0) {
				var p = this._presets().filter(function (x) { return x.key === k.slice(2); })[0];
				if (p) { this.current = p.key; this.o.reset(); if (p.state) { this.o.apply(copy(p.state)); } }
			} else {
				var s = this.saved.filter(function (x) { return x.name === k.slice(2); })[0];
				if (s) { this.current = s.name; this.o.reset(); this.o.apply(copy(s.state)); }
			}
			this._base();
			this._menu();
		},
		/* A preset chosen by the page itself (a KPI tile, a link from Home): the menu shows it. */
		show: function (key) { this.current = key || ""; this._base(); this._menu(); },

		_save: function () {
			var that = this, isSaved = this.saved.some(function (x) { return x.name === that.current; }),
				inp = new Input({ width: "100%", maxLength: 60, value: isSaved ? this.current : "" }),
				dlg = new Dialog({ title: this._t("v.saveTitle"), contentWidth: "22rem",
					content: [new VBox({ renderType: "Bare", items: [new Label({ text: this._t("v.name"), required: true, labelFor: inp.getId() }), inp,
						new Text({ text: this._t("v.hint") }).addStyleClass("sapUiTinyMarginTop repoioUmMuted")] }).addStyleClass("sapUiSmallMargin")],
					beginButton: new Button({ text: this._t("common.save"), type: "Emphasized", press: function () {
						var name = inp.getValue().trim();
						if (!name) { inp.setValueState("Error"); return; }
						var btn = this;
						btn.setEnabled(false);
						api.post("api/v1/ui-views", { page: that.o.page, name: name, state: that._capture() }).then(function () {
							that.current = name; that._base(); dlg.close();
							MessageToast.show(that._t("v.saved", [name]));
							that._reload();
						}).catch(function (err) {
							btn.setEnabled(true);
							inp.setValueState("Error");
							inp.setValueStateText(err && err.status === 409 ? that._t("v.tooMany") : that._t("v.failed"));
						});
					} }),
					endButton: new Button({ text: this._t("common.cancel"), press: function () { dlg.close(); } }),
					afterClose: function () { dlg.destroy(); } });
			this.c.getView().addDependent(dlg);
			dlg.open();
		}
	};

	return { create: function (ctrl, o) { return new Views(ctrl, o); } };
});
