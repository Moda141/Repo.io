sap.ui.define([
	"repoio/proto/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/Dialog", "sap/m/Button", "sap/m/Input", "sap/m/Label", "sap/m/Select", "sap/m/MultiComboBox", "sap/m/CheckBox",
	"sap/m/VBox", "sap/m/HBox", "sap/m/Text", "sap/m/Link", "sap/m/ObjectStatus", "sap/m/MessageStrip", "sap/ui/core/Item", "sap/ui/core/Icon"
], function (BaseController, JSONModel, MessageToast, MessageBox, Dialog, Button, Input, Label, Select, MultiComboBox, CheckBox,
	VBox, HBox, Text, Link, ObjectStatus, MessageStrip, Item, Icon) {
	"use strict";

	var ST = { approved: ["Success", "sap-icon://sys-enter-2"], proposed: ["Warning", "sap-icon://pending"], retired: ["None", "sap-icon://past"] };

	/* One reference list (ADR-0017). Values shown as a tree: under the parent list's values (a cascade), or by the list's own
	   levels. Proposed values are approved by a second steward; nothing is deleted, values are retired. In the product every
	   action is a refdata API call that validates on the server (cycles, parents, levels) and audits; the prototype applies it
	   to the page's model and, on approval, to the lists the template studio reads. */
	return BaseController.extend("repoio.proto.controller.RefList", {
		onInit: function () {
			this._m = new JSONModel({ show: "active", q: "", can: {}, tab: "values" });
			this.getView().setModel(this._m, "rl");
			this.router().getRoute("refList").attachPatternMatched(this._onMatched, this);
		},
		_R: function () { return this.getOwnerComponent().getModel("refdata").getData(); },
		_list: function (code) { return this._R().lists.filter(function (x) { return x.code === code; })[0]; },
		_onMatched: function (oEvent) {
			var that = this, id = oEvent.getParameter("arguments").id;
			Promise.all([this.getOwnerComponent().getModel("refdata").dataLoaded(), this.getOwnerComponent().getModel("templates").dataLoaded(),
				this.data().dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				var l = that._list(id);
				if (!l) { that.router().navTo("refdata", {}, true); return; }
				that._l = l;
				that._m.setProperty("/show", l.values.some(function (v) { return v.status === "proposed"; }) ? "all" : "active");
				that._m.setProperty("/q", "");
				that._m.setProperty("/tab", "values");
				that._render();
			});
		},
		_ar: function () { return this.lang() === "ar"; },
		_nm: function (o) { return this._ar() ? o.ar : o.en; },
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return this.domainName(d) || id;
		},
		_kind: function (l) { return l.levels && l.levels.length ? "levels" : l.parent || (l.children || []).length ? "parent" : "flat"; },

		_render: function () {
			var l = this._l, R = this._R(), m = this._m, that = this, w = l.values.filter(function (v) { return v.status === "proposed"; }).length,
				seeds = Object.keys(l.seed || {});
			m.setProperty("/code", l.code);
			m.setProperty("/name", this._nm(l));
			m.setProperty("/version", l.version);
			m.setProperty("/waiting", w);
			m.setProperty("/waitingText", this.text("rd.waitingN", [w]));
			m.setProperty("/domainText", l.domains.map(function (d) { return that._domainText(d); }).join("، ") || "–");
			m.setProperty("/systemText", l.systems.map(function (s) { return R.systemNames[s]; }).join(" · "));
			m.setProperty("/owner", this.personLabel(l.owner));
			m.setProperty("/seedText", seeds.map(function (s) { return l.seed[s].column; }).join(" · "));
			m.setProperty("/sys", { c4c: l.systems.indexOf("c4c") > -1, erp: l.systems.indexOf("erp") > -1, sf: l.systems.indexOf("sf") > -1 });
			var kind = this._kind(l);
			m.setProperty("/treeHint", kind === "levels" ? this.text("rd.hint.levels", [l.levels.map(this._nm.bind(this)).join(" → ")]) + (l.leafOnly ? " " + this.text("rd.hint.leafOnly") : "")
				: l.parent ? this.text("rd.hint.parent", [this._nm(this._list(l.parent))]) : (l.children || []).length ? this.text("rd.hint.hasChildren", [l.children.map(function (c) { return that._nm(that._list(c)); }).join("، ")])
				: this.text("rd.hint.flat"));
			this._chain();
			this._tree();
			var used = l.usedBy.map(function (u) { return { title: that._ar() ? u.ar : u.en, desc: (that._ar() ? u.fieldAr : u.field) + (u.custom ? " · " + that.text("ts.cf.tag") : ""), info: u.template, icon: "sap-icon://form", template: u.template }; });
			m.setProperty("/usedBy", used);
			m.setProperty("/usedCount", used.length);
			m.setProperty("/history", l.history.map(function (h) { return { at: h.at, who: that.personLabel(h.who), text: that._ar() ? h.ar : h.en }; }));
		},
		/* The hierarchy strip: parent list → this list → child lists, or the list's own levels */
		_chain: function () {
			var l = this._l, box = this.byId("rlChain"), that = this, arrow = function () { return new Icon({ src: "sap-icon://navigation-right-arrow" }).addStyleClass("repoioRlArrow"); }.bind(this),
				card = function (code, cur) {
					var x = that._list(code), n = x.values.filter(function (v) { return v.status === "approved" && !v.node; }).length;
					var c = new VBox({ renderType: "Bare", items: [
						cur ? new Text({ text: that._nm(x) }).addStyleClass("repoioRlCardName") : new Link({ text: that._nm(x), press: function () { that.router().navTo("refList", { id: code }); } }),
						new Text({ text: code + " · " + that.text("rd.approvedN", [n]) }).addStyleClass("repoioUmMuted repoioDqTh")
					] }).addStyleClass("repoioRlCard" + (cur ? " repoioRlCardCur" : ""));
					return c;
				};
			box.destroyItems();
			box.addItem(new Label({ text: this.text("rd.c.hier") + ":" }).addStyleClass("repoioRlChainLabel"));
			if (l.levels && l.levels.length) {
				l.levels.forEach(function (lv, i) {
					if (i) { box.addItem(arrow()); }
					box.addItem(new VBox({ renderType: "Bare", items: [new Text({ text: that._nm(lv) }).addStyleClass("repoioRlCardName"),
						new Text({ text: that.text("rd.level", [i + 1]) }).addStyleClass("repoioUmMuted repoioDqTh")] }).addStyleClass("repoioRlCard repoioRlCardCur"));
				});
				if (l.leafOnly) { box.addItem(new ObjectStatus({ text: this.text("rd.leafOnly"), icon: "sap-icon://tree", state: "Information" }).addStyleClass("repoioRlLeaf")); }
				return;
			}
			if (!l.parent && !(l.children || []).length) { box.addItem(new Text({ text: this.text("rd.flat") }).addStyleClass("repoioUmMuted")); return; }
			if (l.parent) {
				var gp = this._list(l.parent).parent;
				if (gp) { box.addItem(card(gp)); box.addItem(arrow()); }
				box.addItem(card(l.parent)); box.addItem(arrow());
			}
			box.addItem(card(l.code, true));
			if ((l.children || []).length) {
				box.addItem(arrow());
				var kids = new VBox({ renderType: "Bare" }).addStyleClass("repoioRlKids");
				l.children.forEach(function (c) { kids.addItem(card(c)); });
				box.addItem(kids);
			}
		},
		_row: function (v, ctxList) {
			var l = ctxList || this._l, R = this._R(), st = ST[v.status] || ST.approved, that = this,
				fmt = function (n) { return n.toLocaleString(that._ar() ? "ar-EG" : "en-US"); },
				found = Object.keys(v.found || {}).reduce(function (a, k) { return a + v.found[k]; }, 0),
				code = function (s) { return v.systems.indexOf(s) < 0 ? "—" : (v.codes && v.codes[s] !== undefined ? (v.codes[s] === "" ? that.text("rd.blank") : v.codes[s]) : v.code); };
			var kids = [];
			(this._l.children || []).forEach(function (c) {
				var x = that._list(c), n = x.values.filter(function (y) { return y.status === "approved" && (y.parents || []).indexOf(v.code) > -1; }).length;
				if (n && !ctxList) { kids.push(n + " " + that._nm(x)); }
			});
			return {
				key: (ctxList ? "p:" : "") + v.code, code: v.code, name: this._nm(v), ctx: !!ctxList, value: v, node: !!v.node,
				icon: ctxList ? "sap-icon://folder-blank" : v.node ? "sap-icon://folder" : "sap-icon://tag", iconColor: ctxList ? "Neutral" : "Default",
				c4c: code("c4c"), erp: code("erp"), sf: code("sf"),
				statusText: ctxList ? this.text("rd.fromList", [this._nm(l)]) : this.text("rd.st." + v.status), statusState: ctxList ? "None" : st[0], statusIcon: ctxList ? "" : st[1],
				found: found ? fmt(found) : "–", childText: kids.join(" · "),
				note: v.status === "proposed" ? [this.text("rd.src." + (v.source || "steward")), v.by ? this.personLabel(v.by) : "", v.note || ""].filter(Boolean).join(" · ") : (v.note || ""),
				nodes: []
			};
			void R;
		},
		/* The values as a tree (ADR-0017 §2) */
		_tree: function () {
			var l = this._l, that = this, show = this._m.getProperty("/show"), q = (this._m.getProperty("/q") || "").trim().toLowerCase(),
				vis = function (v) { return (show === "all" || (show === "active" ? v.status === "approved" : v.status === "proposed")) && (!q || (v.en + " " + v.ar + " " + v.code).toLowerCase().indexOf(q) > -1); },
				vals = l.values.filter(vis), tree = [], kind = this._kind(l);
			if (kind === "levels") {
				var nodes = l.values.filter(function (v) { return v.node && v.status !== "retired"; });
				nodes.forEach(function (n) {
					var r = that._row(n);
					r.nodes = vals.filter(function (v) { return v.up === n.code; }).map(function (v) { return that._row(v); });
					if (r.nodes.length || vis(n)) { tree.push(r); }
				});
				vals.filter(function (v) { return !v.node && !v.up; }).forEach(function (v) { tree.push(that._row(v)); });
			} else if (l.parent) {
				var P = this._list(l.parent);
				P.values.filter(function (p) { return p.status !== "retired"; }).forEach(function (p) {
					var r = that._row(p, P);
					r.nodes = vals.filter(function (v) { return (v.parents || []).indexOf(p.code) > -1; }).map(function (v) { return that._row(v); });
					if (r.nodes.length) { tree.push(r); }
				});
				var orphans = vals.filter(function (v) { return !(v.parents || []).length; });
				if (orphans.length) { tree.push({ key: "p:-", name: this.text("rd.noParent"), ctx: true, icon: "sap-icon://folder-blank", statusText: "", nodes: orphans.map(function (v) { return that._row(v); }) }); }
			} else {
				tree = vals.filter(function (v) { return !v.node; }).map(function (v) { return that._row(v); });
			}
			var n = l.values.filter(function (v) { return !v.node && v.status !== "retired"; }).length;
			this._m.setProperty("/valueCount", n);
			this._m.setProperty("/treeTitle", this.text("rd.valuesTitle", [vals.filter(function (v) { return !v.node; }).length]));
			this._m.setProperty("/tree", tree);
			var t = this.byId("rlTree");
			if (t) { t.clearSelection(); setTimeout(function () { t.expandToLevel(2); }, 0); }
			this.onRowSelect();
		},
		onShow: function () { this._tree(); },
		onSearch: function () { this._tree(); },
		_selected: function () {
			var t = this.byId("rlTree");
			return t.getSelectedIndices().map(function (i) { var c = t.getContextByIndex(i); return c && c.getObject(); }).filter(function (r) { return r && !r.ctx && r.value; });
		},
		onRowSelect: function () {
			var s = this._selected ? this._selected() : [];
			this._m.setProperty("/can", { approve: s.some(function (r) { return r.value.status === "proposed"; }), retire: s.some(function (r) { return r.value.status === "approved"; }) });
		},
		_now: function () { var n = this.getOwnerComponent().getModel("users").getProperty("/now") || "2026-11-23T16:00"; return n.replace("T", " ").slice(0, 16); },
		_log: function (en, ar) { this._l.history.unshift({ at: this._now(), who: this._R().me, en: en, ar: ar }); },
		/* The lists the template studio reads: approved values only */
		_syncTemplates: function () {
			var T = this.getOwnerComponent().getModel("templates").getData(), L = T.refLists[this._l.code];
			if (!L) { return; }
			L.values = this._l.values.filter(function (v) { return v.status === "approved"; }).map(function (v) {
				var o = { code: v.code, en: v.en, ar: v.ar, systems: v.systems };
				if (v.parents) { o.parents = v.parents; }
				if (v.up) { o.up = v.up; }
				if (v.node) { o.node = true; }
				return o;
			});
		},
		/* Approve: a second steward, never the proposer; the parent must already be approved */
		onApprove: function () {
			var that = this, me = this._R().me, l = this._l, P = l.parent && this._list(l.parent), done = [], skipped = [];
			this._selected().filter(function (r) { return r.value.status === "proposed"; }).forEach(function (r) {
				var v = r.value;
				if (v.by === me) { skipped.push(that.text("rd.skip.own", [that._nm(v)])); return; }
				var badParent = (v.parents || []).filter(function (p) { var pv = P && P.values.filter(function (x) { return x.code === p; })[0]; return !pv || pv.status !== "approved"; });
				var badUp = v.up && !l.values.some(function (x) { return x.code === v.up && x.status === "approved"; });
				if (badParent.length || badUp) { skipped.push(that.text("rd.skip.parent", [that._nm(v)])); return; }
				v.status = "approved";
				v.approvedBy = me;
				done.push(that._nm(v));
			});
			if (done.length) { l.version++; this._log("Approved: " + done.join(", "), "اعتُمد: " + done.join("، ")); this._syncTemplates(); }
			this._render();
			if (skipped.length) { MessageBox.warning(this.text("rd.approvedSome", [done.length]), { details: skipped.join("<br/>") }); }
			else { MessageToast.show(this.text("rd.approved", [done.length])); }
		},
		onReject: function () {
			var that = this, l = this._l, rej = this._selected().filter(function (r) { return r.value.status === "proposed"; }).map(function (r) { return r.value; });
			MessageBox.confirm(this.text("rd.rejectQ", [rej.length]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				l.values = l.values.filter(function (v) { return rej.indexOf(v) < 0; });
				that._log("Rejected: " + rej.map(function (v) { return v.en; }).join(", "), "رُفض: " + rej.map(function (v) { return v.ar; }).join("، "));
				that._render();
			} });
		},
		/* Retire: never a delete; blocked while active children depend on the value */
		onRetire: function () {
			var that = this, l = this._l, blocked = [], ok = [];
			this._selected().filter(function (r) { return r.value.status === "approved"; }).forEach(function (r) {
				var v = r.value, n = 0;
				(l.children || []).forEach(function (c) { n += that._list(c).values.filter(function (y) { return y.status === "approved" && (y.parents || []).length === 1 && y.parents[0] === v.code; }).length; });
				n += l.values.filter(function (y) { return y.status === "approved" && y.up === v.code; }).length;
				if (n) { blocked.push(that.text("rd.skip.children", [that._nm(v), n])); } else { ok.push(v); }
			});
			var go = function () {
				ok.forEach(function (v) { v.status = "retired"; });
				if (ok.length) { l.version++; that._log("Retired: " + ok.map(function (v) { return v.en; }).join(", "), "أُوقف: " + ok.map(function (v) { return v.ar; }).join("، ")); that._syncTemplates(); }
				that._render();
				if (blocked.length) { MessageBox.warning(that.text("rd.retiredSome", [ok.length]), { details: blocked.join("<br/>") }); }
			};
			if (!ok.length) { go(); return; }
			MessageBox.confirm(this.text("rd.retireQ", [ok.length]), { onClose: function (a) { if (a === MessageBox.Action.OK) { go(); } } });
		},
		/* Propose a value: names, master code, systems, parent(s) or level parent, codes per system */
		onAdd: function () {
			var that = this, l = this._l, R = this._R(), kind = this._kind(l), P = l.parent && this._list(l.parent);
			var m = new JSONModel({ ar: "", en: "", code: "", systems: l.systems.slice(), parents: [], up: "", node: false, codes: {}, ok: false });
			var items = [
				this._f(this.text("ts.cf.nameAr"), new Input({ value: "{nv>/ar}", textDirection: "RTL", valueLiveUpdate: true }), true),
				this._f(this.text("ts.cf.nameEn"), new Input({ value: "{nv>/en}", textDirection: "LTR", valueLiveUpdate: true }), true),
				this._f(this.text("rd.c.master"), new Input({ value: "{nv>/code}", textDirection: "LTR", valueLiveUpdate: true, maxLength: 12 }), true),
				this._f(this.text("tl.vf.system"), new MultiComboBox({ width: "100%", selectedKeys: "{nv>/systems}", items: l.systems.map(function (s) { return new Item({ key: s, text: R.systemNames[s] }); }) }), true)
			];
			if (P) {
				items.push(this._f(this.text("rd.parentIn", [this._nm(P)]), new MultiComboBox({ width: "100%", selectedKeys: "{nv>/parents}",
					items: P.values.filter(function (v) { return v.status !== "retired"; }).map(function (v) { return new Item({ key: v.code, text: that._nm(v) + (v.status === "proposed" ? " · " + that.text("rd.st.proposed") : "") }); }) }), true));
			}
			if (kind === "levels") {
				items.push(new CheckBox({ text: this.text("rd.isNode", [this._nm(l.levels[0])]), selected: "{nv>/node}" }));
				items.push(this._f(this.text("rd.upIn", [this._nm(l.levels[0])]), new Select({ width: "100%", forceSelection: false, selectedKey: "{nv>/up}", enabled: "{= !${nv>/node} }",
					items: [new Item({ key: "", text: "" })].concat(l.values.filter(function (v) { return v.node && v.status !== "retired"; }).map(function (v) { return new Item({ key: v.code, text: that._nm(v) }); })) }), false));
			}
			l.systems.forEach(function (s) {
				items.push(that._f(that.text("rd.codeIn", [R.systemNames[s]]), new Input({ value: "{nv>/codes/" + s + "}", textDirection: "LTR", placeholder: that.text("rd.codeSame") })));
			});
			items.push(new MessageStrip({ text: this.text("rd.addNote"), type: "Information", showIcon: true }));
			var dlg = new Dialog({ title: this.text("rd.addTitle", [this._nm(l)]), contentWidth: "32rem", content: [new VBox({ items: items }).addStyleClass("sapUiSmallMargin repoioRlForm")],
				beginButton: new Button({ text: this.text("rd.propose"), type: "Emphasized",
					enabled: "{nv>/ok}",
					press: function () {
						var d = m.getData();
						if (l.values.some(function (v) { return v.code.toLowerCase() === d.code.toLowerCase(); })) { MessageToast.show(that.text("rd.codeTaken", [d.code])); return; }
						var v = { code: d.code, en: d.en, ar: d.ar, systems: d.systems, status: "proposed", source: "steward", by: R.me, found: {}, note: "" };
						if (P) { v.parents = d.parents; }
						if (kind === "levels") { if (d.node) { v.node = true; } else if (d.up) { v.up = d.up; } }
						var codes = {};
						Object.keys(d.codes).forEach(function (k) { if (d.codes[k] && d.codes[k] !== d.code) { codes[k] = d.codes[k]; } });
						if (Object.keys(codes).length) { v.codes = codes; }
						l.values.push(v);
						that._log("Proposed: " + d.en, "اقتُرح: " + d.ar);
						dlg.close();
						that._m.setProperty("/show", "all");
						that._render();
						MessageToast.show(that.text("rd.proposed"));
					} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }),
				afterClose: function () { dlg.destroy(); } });
			// Required: both names, a code of letters, digits, _ or -, a system, and a parent when the list has a parent list
			m.attachPropertyChange(function () {
				var d = m.getData();
				m.setProperty("/ok", !!d.ar.trim() && !!d.en.trim() && /^[A-Za-z0-9_-]{1,12}$/.test(d.code) && d.systems.length > 0 && (!P || d.parents.length > 0));
			});
			dlg.setModel(m, "nv");
			this.getView().addDependent(dlg);
			dlg.open();
		},
		_f: function (label, ctl, req) { return new VBox({ items: [new Label({ text: label, required: !!req, labelFor: ctl }), ctl] }).addStyleClass("repoioRlField"); },
		onUsedOpen: function (oEvent) { this.router().navTo("template", { id: oEvent.getSource().getBindingContext("rl").getProperty("template") }); },
		onBack: function () { this.router().navTo("refdata"); }
	});
});
