sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast", "sap/m/MessageBox", "sap/m/Dialog", "sap/m/Button", "sap/m/TextArea",
	"sap/m/VBox", "sap/m/Text", "sap/m/Link", "sap/m/Label", "sap/m/ObjectStatus", "sap/ui/core/Icon", "sap/ui/table/Column",
	"repoio/console/util/refApi",
	"repoio/console/util/refUpload",
	"repoio/console/util/directory",
	"repoio/console/util/views"
], function (BaseController, JSONModel, MessageToast, MessageBox, Dialog, Button, TextArea, VBox, Text, Link, Label, ObjectStatus, Icon, Column, Ref, Upload, Directory, Views) {
	"use strict";

	var ST = { approved: ["Success", "sap-icon://accept"], proposed: ["Warning", "sap-icon://pending"], change: ["Warning", "sap-icon://edit"], retire: ["Warning", "sap-icon://past"], retired: ["None", "sap-icon://past"] };

	/* One reference list (ADR-0017, openspec/changes/reference-data): its values as a tree, codes per system, the changes
	   that wait and what was decided. A batch is decided as a whole by the list's owner, or by the backup when the owner
	   proposed it; the server says who and checks everything again. */
	return BaseController.extend("repoio.console.controller.RefList", {
		onInit: function () {
			this._m = new JSONModel({ show: "active", q: "", can: {}, tab: "values" });
			this.getView().setModel(this._m, "rl");
			this.router().getRoute("refList").attachPatternMatched(this._onMatched, this);
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "refList", routes: ["refList"], model: "rl", paths: ["/q", "/show", "/tab"], after: function () { if (this._l) { this._tree(); } } });
		},
		_onMatched: function (oEvent) {
			this._vw.enter();
			var that = this, id = oEvent.getParameter("arguments").id;
			this._l = null;
			Promise.all([this.getOwnerComponent().getModel("templates").dataLoaded(), this.data().dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				that._names = that.getOwnerComponent().getModel("templates").getProperty("/systemNames") || {};
				return that._read(id, true);
			});
		},
		_read: function (id, first) {
			var that = this;
			return Promise.all([Ref.detail(id), Ref.lists(), Directory.me()]).then(function (r) {
				that._l = r[0].list; that._d = r[0]; that._me = r[2]; that._all = r[1];
				// a list under a parent shows its values under the parent's
				return that._l.parent ? Ref.detail(that._l.parent) : null;
			}).then(function (p) {
				that._parent = p;
				if (first) { that._m.setProperty("/show", that._l.open ? "all" : "active"); that._m.setProperty("/q", ""); that._m.setProperty("/tab", "values"); }
				that._render();
			}).catch(function (e) {
				if (e && e.status === 404) { that.router().navTo("refdata", {}, true); return; }
				that._fail(e);
			});
		},
		_fail: function (e) { MessageBox.error((e && e.detail) || this.text("p.rf.failed")); },
		/* After an action: read again and say what happened; a refusal says why */
		_after: function (oCall, toast) {
			var that = this;
			return oCall.then(function () { MessageToast.show(toast); return that._read(that._l.code); }, function (e) { that._fail(e); return that._read(that._l.code); });
		},
		_list: function (code) { return (this._all || []).filter(function (x) { return x.code === code; })[0] || { code: code, en: code, ar: code, approved: 0, children: [] }; },
		_ar: function () { return this.lang() === "ar"; },
		_nm: function (o) { return this._ar() ? o.ar : o.en; },
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return this.domainName(d) || id;
		},
		_render: function () {
			var l = this._l, m = this._m, that = this, last = this._d.history.filter(function (b) { return b.source === "upload"; })[0], b = l.open,
				who = b ? (b.proposedBy === l.owner ? l.backup : l.owner) : "";
			m.setProperty("/origin", l.origin);
			m.setProperty("/originText", this.text("rd.origin." + l.origin));
			m.setProperty("/lastText", last ? this.text("rd.lastUpload", [last.fileName || "–", Ref.when(last.proposedAt), this.personLabel(last.proposedBy)]) : this.text("rd.noUpload"));
			m.setProperty("/code", l.code);
			m.setProperty("/name", this._nm(l));
			m.setProperty("/version", l.version);
			m.setProperty("/waiting", l.waiting);
			m.setProperty("/waitingText", this.text("rd.waitingN", [l.waiting]));
			m.setProperty("/domainText", l.domains.map(function (d) { return that._domainText(d); }).join("، ") || "–");
			m.setProperty("/systemText", l.systems.map(function (s) { return that._names[s] || s; }).join(" · "));
			m.setProperty("/owner", l.owner);
			m.setProperty("/backup", l.backup);
			m.setProperty("/can", { decide: !!b && who === this._me, retire: false });
			m.setProperty("/approverHint", b && who !== this._me ? this.text("rd.own.decides", [this.personLabel(who)]) : "");
			m.setProperty("/treeHint", l.kind === "levels" ? this.text("rd.hint.levels", [l.levels.map(this._nm.bind(this)).join(" → ")]) + (l.leafOnly ? " " + this.text("rd.hint.leafOnly") : "")
				: l.parent ? this.text("rd.hint.parent", [this._nm(this._list(l.parent))]) : l.children.length ? this.text("rd.hint.hasChildren", [l.children.map(function (c) { return that._nm(that._list(c)); }).join("، ")])
				: this.text("rd.hint.flat"));
			this._chain();
			this._columns();
			this._tree();
			this._used();
			m.setProperty("/history", this._d.history.map(function (h) {
				return { at: Ref.when(h.decidedAt || h.proposedAt), who: h.decidedBy || h.proposedBy, text: that.text("rd.h." + h.status, [h.changes, h.fileName || that.text("rd.h.retire")]) + (h.note ? " · " + h.note : "") };
			}));
		},
		/* One code column per system of the list */
		_columns: function () {
			var that = this, t = this.byId("rlTree"), sig = this._l.systems.join();
			if (this._colSig === sig) { return; }
			this._colSig = sig;
			t.getColumns().filter(function (c) { return c.data("sys"); }).forEach(function (c) { t.removeColumn(c); c.destroy(); });
			this._l.systems.forEach(function (s, i) {
				var c = new Column({ width: "8rem", label: new Label({ text: that._names[s] || s }), template: new Text({ text: "{rl>c_" + s + "}", textDirection: "LTR", wrapping: false }).addStyleClass("repoioMono") });
				c.data("sys", s);
				t.insertColumn(c, 2 + i);
			});
		},
		/* The templates whose fields read this list */
		_used: function () {
			var that = this, code = this._l.code, T = this.getOwnerComponent().getModel("templates").getProperty("/templates") || [], used = [];
			T.forEach(function (t) {
				var w = t.draft || t, custom = {};
				(w.customFields || []).forEach(function (c) { custom["c:" + c.key] = c; });
				(w.sections || []).forEach(function (s) { (s.fields || []).forEach(function (f) {
					var c = custom[f.path];
					if ((f.list || (c && c.list)) === code) { used.push({ title: that._nm(t), desc: c ? that._nm(c) : f.path, info: t.id, icon: "sap-icon://form", template: t.id }); }
				}); });
			});
			this._m.setProperty("/usedBy", used);
			this._m.setProperty("/usedCount", used.length);
		},
		/* The hierarchy strip: parent list → this list → child lists, or the list's own levels */
		_chain: function () {
			var l = this._l, box = this.byId("rlChain"), that = this, arrow = function () { return new Icon({ src: "sap-icon://navigation-right-arrow" }).addStyleClass("repoioRlArrow"); }.bind(this),
				card = function (code, cur) {
					var x = that._list(code), n = x.approved;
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
		_row: function (v, status, isParent) {
			var l = this._l, st = ST[status] || ST.approved, r = { key: (isParent ? "p:" : "") + v.code, code: v.code, name: this._nm(v), ctx: !!isParent, status: status, icon: isParent ? "sap-icon://folder-blank" : "sap-icon://tag",
				statusText: isParent ? this.text("rd.fromList", [this._nm(this._list(l.parent))]) : this.text("rd.st." + status), statusState: isParent ? "None" : st[0], statusIcon: isParent ? "" : st[1], note: v.was || "", nodes: [] };
			l.systems.forEach(function (s) { r["c_" + s] = isParent ? "" : v.systems.length && v.systems.indexOf(s) < 0 ? "—" : v.codes[s] || v.code; });
			return r;
		},
		/* The values as a tree (ADR-0017 §2), each proposed change shown as the value will be */
		_tree: function () {
			var that = this, l = this._l, show = this._m.getProperty("/show"), q = (this._m.getProperty("/q") || "").trim().toLowerCase(), by = {}, all = [],
				DIFF = { name: ["en", "ar"], parent: ["parents", "level"], systems: ["systems"], codes: ["codes"] };
			this._d.values.forEach(function (v) { by[v.code] = { v: v, status: v.retired ? "retired" : "approved" }; });
			this._d.proposed.forEach(function (c) {
				var old = (by[c.value.code] || {}).v, diff = old && c.action === "changed" ? Object.keys(DIFF).filter(function (k) { return DIFF[k].some(function (p) { return JSON.stringify(old[p]) !== JSON.stringify(c.value[p]); }); }) : [];
				by[c.value.code] = { v: Object.assign({}, c.value, { was: diff.length ? that.text("rd.changes", [diff.map(function (d) { return that.text("rd.diff." + d); }).join("، ")]) : "" }), status: { "new": "proposed", changed: "change", retire: "retire" }[c.action] };
			});
			Object.keys(by).sort().forEach(function (k) { all.push(by[k]); });
			var vis = function (x) {
				var waits = ["proposed", "change", "retire"].indexOf(x.status) > -1;
				return (show === "all" || (show === "active" ? x.status !== "proposed" && x.status !== "retired" : waits)) && (!q || (x.v.en + " " + x.v.ar + " " + x.v.code).toLowerCase().indexOf(q) > -1);
			};
			var shown = all.filter(vis), tree = [];
			if (l.kind === "levels") {
				// a value found by the search or the status brings the values above it
				var under = function (code, level) {
					return all.filter(function (x) { return x.v.level === level && (level === 1 || x.v.parents.indexOf(code) > -1); }).map(function (x) {
						var r = that._row(x.v, x.status);
						r.nodes = level < l.levels.length ? under(x.v.code, level + 1) : [];
						if (r.nodes.length) { r.icon = "sap-icon://folder"; }
						return vis(x) || r.nodes.length ? r : null;
					}).filter(Boolean);
				};
				tree = under("", 1);
			} else if (l.parent && this._parent) {
				this._parent.values.forEach(function (p) {
					var r = that._row(p, "approved", true);
					r.nodes = shown.filter(function (x) { return x.v.parents.indexOf(p.code) > -1; }).map(function (x) { return that._row(x.v, x.status); });
					if (r.nodes.length) { tree.push(r); }
				});
			} else { tree = shown.map(function (x) { return that._row(x.v, x.status); }); }
			this._m.setSizeLimit(20000);
			this._m.setProperty("/valueCount", l.approved);
			this._m.setProperty("/treeTitle", this.text("rd.valuesTitle", [shown.length]));
			this._m.setProperty("/tree", tree);
			var t = this.byId("rlTree");
			if (t) { t.clearSelection(); setTimeout(function () { if (!t.bIsDestroyed) { t.expandToLevel(q || l.kind !== "levels" ? 4 : 2); } }, 0); }
		},
		onShow: function () { this._tree(); },
		onSearch: function () { this._tree(); },
		_selected: function () {
			var t = this.byId("rlTree");
			return t.getSelectedIndices().map(function (i) { var c = t.getContextByIndex(i); return c && c.getObject(); }).filter(function (r) { return r && !r.ctx; });
		},
		onRowSelect: function () {
			var s = this._selected();
			this._m.setProperty("/can/retire", !this._l.open && s.length === 1 && s[0].status === "approved");
		},
		onApprove: function () {
			var that = this, b = this._l.open;
			MessageBox.confirm(this.text("rd.approveQ", [b.changes, this.personLabel(b.proposedBy)]), { onClose: function (a) {
				if (a === MessageBox.Action.OK) { that._after(Ref.decide(that._l.code, b.id, true), that.text("rd.approved", [b.changes])); }
			} });
		},
		onReject: function () {
			var that = this, b = this._l.open, oTa = new TextArea({ width: "100%", rows: 3, maxLength: 500, placeholder: this.text("rd.rejectWhy"), liveChange: function () { oOk.setEnabled(!!oTa.getValue().trim()); } }),
				oOk = new Button({ text: this.text("rd.reject"), type: "Reject", enabled: false, press: function () {
					oDlg.close();
					that._after(Ref.decide(that._l.code, b.id, false, oTa.getValue().trim()), that.text("rd.rejected", [b.changes]));
				} }),
				oDlg = new Dialog({ title: this.text("rd.rejectQ", [b.changes]), contentWidth: "28rem", content: [new VBox({ items: [oTa] }).addStyleClass("sapUiSmallMargin")], beginButton: oOk,
					endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }), afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		onRetire: function () {
			var that = this, r = this._selected()[0];
			MessageBox.confirm(this.text("rd.retireQ", [r.name]), { onClose: function (a) {
				if (a === MessageBox.Action.OK) { that._after(Ref.retire(that._l.code, r.code), that.text("rd.retireSent")); }
			} });
		},
		onDownload: function () { Ref.download(this._l.code).then(null, this._fail.bind(this)); },
		onUpload: function () {
			var that = this;
			Upload.open(this, this._l, function () { that._m.setProperty("/show", "all"); that._read(that._l.code); });
		},
		onUsedOpen: function (oEvent) { this.router().navTo("template", { id: oEvent.getSource().getBindingContext("rl").getProperty("template") }); },
		onBack: function () { this.router().navTo("refdata"); }
	});
});
