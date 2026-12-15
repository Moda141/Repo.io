sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/Dialog", "sap/m/Button", "sap/m/Label",
	"sap/m/VBox", "sap/m/HBox", "sap/m/Text", "sap/m/Link", "sap/m/ObjectStatus", "sap/m/MessageStrip", "sap/ui/core/Icon",
	"sap/m/Table", "sap/m/Column", "sap/m/ColumnListItem", "sap/ui/unified/FileUploader", "repoio/console/util/tabular", "repoio/console/util/refdata", "repoio/console/util/refSources",
	"repoio/console/util/views"
], function (BaseController, JSONModel, MessageToast, MessageBox, Dialog, Button, Label,
	VBox, HBox, Text, Link, ObjectStatus, MessageStrip, Icon, Table, Column, ColumnListItem, FileUploader, tabular, RU, RS, Views) {
	"use strict";

	var waits = function (v) { return v.status === "proposed" || !!v.pending; };
	var ST = { approved: ["Success", "sap-icon://sys-enter-2"], proposed: ["Warning", "sap-icon://pending"], retired: ["None", "sap-icon://past"] };

	/* One reference list (ADR-0017). Values shown as a tree: under the parent list's values (a cascade), or by the list's own
	   levels. Values enter only through the list's origin (§1a): a sync from the source system, or an Excel upload whose
	   template also carries the hierarchy and system codes. Proposals and changes are approved by a second steward;
	   nothing is deleted, values are retired. In the product every
	   action is a refdata API call that validates on the server (cycles, parents, levels) and audits; the prototype applies it
	   to the page's model and, on approval, to the lists the template studio reads. */
	return BaseController.extend("repoio.console.controller.RefList", {
		onInit: function () {
			this._m = new JSONModel({ show: "active", q: "", can: {}, tab: "values" });
			this.getView().setModel(this._m, "rl");
			this.router().getRoute("refList").attachPatternMatched(this._onMatched, this);
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "refList", routes: ["refList"], model: "rl", paths: ["/q", "/show", "/tab"], after: function () { this._tree(); } });
		},
		_R: function () { return this.getOwnerComponent().getModel("refdata").getData(); },
		_list: function (code) { return this._R().lists.filter(function (x) { return x.code === code; })[0]; },
		_onMatched: function (oEvent) {
			this._vw.enter();
			var that = this, id = oEvent.getParameter("arguments").id;
			Promise.all([this.getOwnerComponent().getModel("refdata").dataLoaded(), this.getOwnerComponent().getModel("templates").dataLoaded(),
				this.data().dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				var l = that._list(id);
				if (!l) { that.router().navTo("refdata", {}, true); return; }
				that._l = l;
				that._m.setProperty("/show", l.values.some(waits) ? "all" : "active");
				that._m.setProperty("/q", "");
				that._m.setProperty("/tab", "values");
				that._render();
				// An action started from the Reference data table (template download, upload)
				var act = that.getOwnerComponent()._refAction;
				if (act && act.code === l.code) {
					that.getOwnerComponent()._refAction = null;
					if (act.action === "download") { that.onDownload(); } else if (act.action === "upload") { that.onUpload(); }
				}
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
			var l = this._l, R = this._R(), m = this._m, that = this, w = l.values.filter(waits).length,
				seeds = Object.keys(l.seed || {});
			m.setProperty("/origin", l.origin);
			m.setProperty("/originText", l.origin === "source" ? this.text("rd.origin.source") : this.text("rd.origin.upload"));
			m.setProperty("/lastText", l.origin === "source" ? this.text("rd.lastSync", [l.lastSync || "–"])
				: l.lastUpload ? this.text("rd.lastUpload", [l.lastUpload.file, l.lastUpload.at, this.personLabel(l.lastUpload.by)]) : this.text("rd.noUpload"));
			m.setProperty("/code", l.code);
			m.setProperty("/name", this._nm(l));
			m.setProperty("/version", l.version);
			m.setProperty("/waiting", w);
			m.setProperty("/waitingText", this.text("rd.waitingN", [w]));
			m.setProperty("/domainText", l.domains.map(function (d) { return that._domainText(d); }).join("، ") || "–");
			m.setProperty("/systemText", l.systems.map(function (s) { return R.systemNames[s]; }).join(" · "));
			m.setProperty("/owner", l.owner);
			m.setProperty("/backup", l.backup || "");
			// Who approves (ADR-0017 §4): the list's owner; the backup approves what the owner proposed
			var me = R.me;
			m.setProperty("/approver", me === l.owner || me === l.backup);
			m.setProperty("/approverHint", me === l.owner || me === l.backup ? "" : this.text("rd.own.notYou", [this.personLabel(l.owner), this.personLabel(l.backup || "")]));
			m.setProperty("/seedText", seeds.map(function (s) { return (R.systemNames[s] || s) + ": " + l.seed[s].column; }).join("\n"));
			m.setProperty("/sys", { c4c: l.systems.indexOf("c4c") > -1, erp: l.systems.indexOf("erp") > -1, org: l.systems.indexOf("org") > -1, sf: l.systems.indexOf("sf") > -1 });
			var kind = this._kind(l);
			m.setProperty("/treeHint", kind === "levels" ? this.text("rd.hint.levels", [l.levels.map(this._nm.bind(this)).join(" → ")]) + (l.leafOnly ? " " + this.text("rd.hint.leafOnly") : "")
				: l.parent ? this.text("rd.hint.parent", [this._nm(this._list(l.parent))]) : (l.children || []).length ? this.text("rd.hint.hasChildren", [l.children.map(function (c) { return that._nm(that._list(c)); }).join("، ")])
				: this.text("rd.hint.flat"));
			this._chain();
			this._tree();
			var used = l.usedBy.map(function (u) { return { title: that._ar() ? u.ar : u.en, desc: (that._ar() ? u.fieldAr : u.field) + (u.custom ? " · " + that.text("ts.cf.tag") : ""), info: u.template, icon: "sap-icon://form", template: u.template }; });
			m.setProperty("/usedBy", used);
			m.setProperty("/usedCount", used.length);
			m.setProperty("/history", l.history.map(function (h) { return { at: h.at, who: h.who, text: that._ar() ? h.ar : h.en }; }));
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
				fmt = function (n) { return n.toLocaleString("en-US"); },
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
				c4c: code("c4c"), erp: code("erp"), org: code("org"), sf: code("sf"),
				statusText: ctxList ? this.text("rd.fromList", [this._nm(l)]) : v.pending ? this.text("rd.st.change") : this.text("rd.st." + v.status),
				statusState: ctxList ? "None" : v.pending ? "Warning" : st[0], statusIcon: ctxList ? "" : v.pending ? "sap-icon://edit" : st[1],
				found: found ? fmt(found) : "–", childText: kids.join(" · "),
				note: v.pending ? [this._diffText(v), this.personLabel(v.pending.by), v.pending.file ? this.text("rd.fileRow", [v.pending.file, v.pending.row]) : ""].filter(Boolean).join(" · ")
					: v.status === "proposed" ? [this.text("rd.src." + (v.source || "seed")), v.by ? this.personLabel(v.by) : "", v.file ? this.text("rd.fileRow", [v.file, v.row]) : "", v.note || ""].filter(Boolean).join(" · ") : (v.note || ""),
				nodes: []
			};
			void R;
		},
		/* The values as a tree (ADR-0017 §2) */
		_tree: function () {
			var l = this._l, that = this, show = this._m.getProperty("/show"), q = (this._m.getProperty("/q") || "").trim().toLowerCase(),
				vis = function (v) { return (show === "all" || (show === "active" ? v.status === "approved" : waits(v))) && (!q || (v.en + " " + v.ar + " " + v.code).toLowerCase().indexOf(q) > -1); },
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
			this._m.setProperty("/can", { approve: !!this._m.getProperty("/approver") && s.some(function (r) { return waits(r.value); }), retire: s.some(function (r) { return r.value.status === "approved" && !r.value.pending; }) });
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
		/* "name, parent" — what a proposed change alters */
		_diffText: function (v) {
			var that = this;
			var t = this.text("rd.changes", [(v.pending.diff || []).map(function (d) { return that.text("rd.diff." + d); }).join("، ")]);
			return (v.pending.diff || []).indexOf("name") > -1 ? t + " → " + this._nm(v.pending.value) : t;
		},
		/* Approve: a second steward, never the proposer; the parent must already be approved */
		onApprove: function () {
			var that = this, me = this._R().me, l = this._l, P = l.parent && this._list(l.parent), done = [], skipped = [];
			this._selected().filter(function (r) { return waits(r.value); }).forEach(function (r) {
				var v = r.value, nv = v.pending ? v.pending.value : v;
				var by = v.pending ? v.pending.by : v.by;
				if (by === me) { skipped.push(that.text("rd.skip.own", [that._nm(v)])); return; }
				// The owner approves; the backup approves only what the owner proposed
				if (me !== l.owner && !(me === l.backup && by === l.owner)) { skipped.push(that.text("rd.skip.owner", [that._nm(v), that.personLabel(l.owner)])); return; }
				var badParent = (nv.parents || []).filter(function (p) { var pv = P && P.values.filter(function (x) { return x.code === p; })[0]; return !pv || pv.status !== "approved"; });
				var badUp = nv.up && !l.values.some(function (x) { return x.code === nv.up && x.status === "approved"; });
				if (badParent.length || badUp) { skipped.push(that.text("rd.skip.parent", [that._nm(v)])); return; }
				if (v.pending) {
					["en", "ar", "systems", "parents", "up", "codes"].forEach(function (k) { if (nv[k] !== undefined) { v[k] = nv[k]; } else if (k !== "en" && k !== "ar" && k !== "systems") { delete v[k]; } });
					delete v.pending;
				} else { v.status = "approved"; }
				v.approvedBy = me;
				done.push(that._nm(v));
			});
			if (done.length) { l.version++; this._log("Approved: " + done.join(", "), "اعتُمد: " + done.join("، ")); this._syncTemplates(); }
			this._render();
			if (skipped.length) { MessageBox.warning(this.text("rd.approvedSome", [done.length]), { details: skipped.join("<br/>") }); }
			else { MessageToast.show(this.text("rd.approved", [done.length])); }
		},
		/* Reject: a proposed value is dropped, a proposed change is discarded and the value stays as it was */
		onReject: function () {
			var that = this, l = this._l, rej = this._selected().filter(function (r) { return waits(r.value); }).map(function (r) { return r.value; });
			MessageBox.confirm(this.text("rd.rejectQ", [rej.length]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				rej.forEach(function (v) { delete v.pending; });
				l.values = l.values.filter(function (v) { return rej.indexOf(v) < 0 || v.status !== "proposed"; });
				that._log("Rejected: " + rej.map(function (v) { return v.en; }).join(", "), "رُفض: " + rej.map(function (v) { return v.ar; }).join("، "));
				that._render();
			} });
		},
		/* Retire: never a delete; blocked while active children depend on the value */
		onRetire: function () {
			var that = this, l = this._l, blocked = [], ok = [];
			this._selected().filter(function (r) { return r.value.status === "approved" && !r.value.pending; }).forEach(function (r) {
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
		/* Sync from source (ADR-0017 §1a): profile the source column; new codes become proposals with their row counts.
		   Codes that disappeared from the source are reported, never retired. */
		onSync: function () {
			var l = this._l, R = this._R(), fresh = (l.syncNew || []).filter(function (n) { return !l.values.some(function (v) { return v.code === n.code; }); });
			fresh.forEach(function (n) { l.values.push(Object.assign({ status: "proposed", source: "seed", by: "", note: "" }, n)); });
			l.lastSync = this._now();
			this._log("Synced from source: " + fresh.length + " new codes", "مزامنة من المصدر: " + fresh.length + " رمز جديد");
			if (fresh.length) { this._m.setProperty("/show", "all"); }
			this._render();
			MessageToast.show(this.text("rd.synced", [fresh.length, Object.keys(l.seed).map(function (s) { return R.systemNames[s]; }).join("، ")]));
		},
		/* Add a source: another system that holds the same list (one column per system). Its codes are matched to the
		   master codes through the template's code_<system> column; new codes come as proposals on the next sync. */
		onAddSource: function () {
			var that = this, l = this._l, R = this._R(), T = this.text.bind(this);
			this.getOwnerComponent().getModel("sync").dataLoaded().then(function () {
				var C = RS.catalog(that), m = new JSONModel({ sources: [RS.blank()], hint: "", ok: false }), box = new VBox();
				var chk = function () { var p = RS.problem(C, m.getProperty("/sources"), T, Object.keys(l.seed || {})); m.setProperty("/hint", p.trim()); m.setProperty("/ok", !p); };
				RS.render(that, C, m, "/sources", box, chk, T);
				var dlg = new Dialog({ title: T("rd.src.addTitle", [that._nm(l)]), contentWidth: "32rem", content: [new VBox({ items: [box,
					new MessageStrip({ text: "{s>/hint}", type: "Warning", showIcon: true, visible: "{= !!${s>/hint} }" }),
					new MessageStrip({ text: T("rd.src.addNote"), type: "Information", showIcon: true })] }).addStyleClass("sapUiSmallMargin repoioRlForm")],
					beginButton: new Button({ text: T("rd.src.addBtn"), type: "Emphasized", enabled: "{s>/ok}", press: function () {
						var s = m.getProperty("/sources/0"), c = C.conn(s.conn);
						if (!R.systemNames[c.sys]) { R.systemNames[c.sys] = c.text; }
						l.seed[c.sys] = { column: s.table + "." + s.column, distinct: 0, approved: 0, connection: s.conn };
						if (l.systems.indexOf(c.sys) < 0) { l.systems.push(c.sys); }
						that._log("Source added: " + c.text + " " + s.table + "." + s.column, "أُضيف مصدر: " + c.text + " " + s.table + "." + s.column);
						dlg.close(); that._render();
						MessageToast.show(T("rd.src.added", [c.text]));
					} }),
					endButton: new Button({ text: T("common.cancel"), press: function () { dlg.close(); } }),
					afterClose: function () { dlg.destroy(); } });
				dlg.setModel(m, "s");
				that.getView().addDependent(dlg);
				dlg.open();
			});
		},
		/* The list's Excel template: its current values with the hierarchy (level, parent_code) and system codes */
		onDownload: function () {
			var l = this._l, R = this._R(), that = this, cols = RU.columns(l);
			var guide = [[this.text("rd.x.column"), this.text("rd.x.meaning")]].concat(cols.map(function (c) {
				var k = /^code_/.test(c) ? "rd.x.codeSys" : "rd.x." + c;
				return [c, that.text(k, [R.systemNames[c.slice(5)] || "", l.parent ? that._nm(that._list(l.parent)) : (l.levels || []).map(that._nm.bind(that)).join(" → "), l.systems.join(";")])];
			})).concat([[""], [this.text(l.origin === "source" ? "rd.x.ruleSource" : "rd.x.ruleUpload")]]);
			var sheets = [{ name: l.code, rows: RU.templateRows(l), widths: cols.map(function (c) { return /name/.test(c) ? 28 : 14; }), rtl: this._ar() },
				{ name: this.text("rd.x.guide"), rows: guide, widths: [16, 90], rtl: this._ar() }];
			if (l.parent) {
				var P = this._list(l.parent);
				sheets.push({ name: P.code, rows: [["code", "name_ar", "name_en"]].concat(P.values.filter(function (v) { return v.status === "approved"; }).map(function (v) { return [v.code, v.ar, v.en]; })), widths: [12, 28, 28], rtl: this._ar() });
			}
			var a = document.createElement("a");
			a.href = URL.createObjectURL(tabular.writeXlsx(sheets));
			a.download = l.code.toLowerCase().replace(/_/g, "-") + "-template.xlsx";
			document.body.appendChild(a); a.click(); a.remove();
			MessageToast.show(this.text("rd.downloaded", [a.download]));
		},
		/* Upload Excel: check every row (the server does this in the product), show the result, then submit the accepted
		   rows as one batch of proposals for a second steward */
		onUpload: function () {
			var that = this, l = this._l, R = this._R(), find = this._list.bind(this), T = this.text.bind(this),
				m = new JSONModel({ file: "", rows: [], count: null, error: "", busy: false });
			var show = function (matrix, file) {
				var res = RU.check(l, matrix, find);
				m.setProperty("/file", file);
				if (res.error) { m.setProperty("/error", T("rd.err.headers", [res.error.join(", ")])); m.setProperty("/rows", []); m.setProperty("/count", null); return; }
				m.setProperty("/error", "");
				that._upload = res;
				m.setProperty("/count", res.count);
				m.setProperty("/summary", T("rd.up.summary", [res.count["new"], res.count.changed, res.count.unchanged, res.count.rejected]));
				m.setProperty("/rows", res.rows.filter(function (r) { return r.result !== "unchanged"; }).map(function (r) {
					return { row: r.row, code: r.code, name: (that._ar() ? r.ar : r.en) || r.en || r.ar, parent: r.parentText,
						result: T("rd.up." + r.result), state: { "new": "Success", changed: "Information", rejected: "Error" }[r.result],
						reason: r.reason ? T(r.reason.key, r.reason.args) : r.diff ? T("rd.changes", [r.diff.map(function (d) { return T("rd.diff." + d); }).join("، ")]) : "" };
				}));
			};
			var read = function (f) {
				m.setProperty("/busy", true);
				f.arrayBuffer().then(function (b) {
					if (/\.xlsx$/i.test(f.name)) {
						return tabular.openXlsx(b).then(function (x) { return x.read(x.sheets.filter(function (s) { return s === l.code; })[0] || x.sheets[0]); });
					}
					var t = tabular.decode(b, "utf-8"); return tabular.parseCsv(t, tabular.DELIMS[tabular.detectDelimiter(t)] || ",");
				}).then(function (matrix) { show(matrix, f.name); }).catch(function () { m.setProperty("/error", T("rd.err.file")); }).then(function () { m.setProperty("/busy", false); });
			};
			var up = new FileUploader({ width: "22rem", fileType: ["xlsx", "csv"], sameFilenameAllowed: true, buttonText: T("imp.choose"), placeholder: T("rd.up.pick"),
				change: function (e) { var f = (e.getParameter("files") || [])[0]; if (f) { read(f); } } });
			var table = new Table({ items: { path: "u>/rows", template: new ColumnListItem({ cells: [
				new Text({ text: "{u>row}" }), new Text({ text: "{u>code}", textDirection: "LTR" }), new Text({ text: "{u>name}" }), new Text({ text: "{u>parent}", textDirection: "LTR" }),
				new ObjectStatus({ text: "{u>result}", state: "{u>state}" }), new Text({ text: "{u>reason}" })] }) },
				columns: [new Column({ width: "4rem", header: new Text({ text: T("rd.up.row") }) }), new Column({ width: "7rem", header: new Text({ text: T("rd.c.master") }) }),
					new Column({ header: new Text({ text: T("rd.c.value") }) }), new Column({ width: "8rem", header: new Text({ text: "parent_code" }) }),
					new Column({ width: "7rem", header: new Text({ text: T("tl.c.status") }) }), new Column({ header: new Text({ text: T("rd.c.note") }) })],
				noDataText: T("rd.up.noRows"), visible: "{= !!${u>/count} }" }).addStyleClass("repoioDenseTable");
			var dlg = new Dialog({ title: T("rd.up.title", [this._nm(l)]), contentWidth: "60rem", busy: "{u>/busy}", busyIndicatorDelay: 0, resizable: true,
				content: [new VBox({ items: [
					new MessageStrip({ text: T(l.origin === "source" ? "rd.up.hintSource" : "rd.up.hintUpload", [RU.columns(l).join(", ")]), type: "Information", showIcon: true }),
					new HBox({ alignItems: "Center", wrap: "Wrap", items: [up, new Link({ text: T("rd.x.download"), press: this.onDownload.bind(this) }).addStyleClass("sapUiSmallMarginBegin"),
						new Link({ text: T("rd.up.sample"), press: function () { show(RU.sample(l, find), l.code.toLowerCase().replace(/_/g, "-") + "-sample.xlsx"); } }).addStyleClass("sapUiSmallMarginBegin")] }).addStyleClass("sapUiSmallMarginTopBottom"),
					new MessageStrip({ text: "{u>/error}", type: "Error", showIcon: true, visible: "{= !!${u>/error} }" }),
					new Text({ text: "{u>/summary}", visible: "{= !!${u>/count} }" }).addStyleClass("repoioRlUpSum"),
					table
				] }).addStyleClass("sapUiSmallMargin")],
				beginButton: new Button({ text: T("rd.up.submit"), type: "Emphasized", enabled: "{= !!${u>/count} && (${u>/count/new} + ${u>/count/changed}) > 0 }", press: function () {
					var res = that._upload, me = R.me, file = m.getProperty("/file"), n = 0;
					res.rows.forEach(function (r) {
						if (r.result === "new") { l.values.push(Object.assign({ status: "proposed", source: "upload", by: me, found: {}, file: file, row: r.row, note: "" }, r.value)); n++; }
						if (r.result === "changed") {
							var v = l.values.filter(function (x) { return x.code === r.code; })[0];
							v.pending = { value: r.value, diff: r.diff, by: me, file: file, row: r.row }; n++;
						}
					});
					l.lastUpload = { file: file, at: that._now(), by: me, rows: res.rows.length, accepted: n, rejected: res.count.rejected };
					that._log("Uploaded " + file + ": " + n + " rows proposed, " + res.count.rejected + " rejected", "رُفع " + file + ": اقتُرح " + n + " صف، ورُفض " + res.count.rejected);
					dlg.close();
					that._m.setProperty("/show", "all");
					that._render();
					MessageToast.show(T("rd.up.done", [n]));
				} }),
				endButton: new Button({ text: T("common.cancel"), press: function () { dlg.close(); } }),
				afterClose: function () { dlg.destroy(); } });
			dlg.setModel(m, "u");
			this.getView().addDependent(dlg);
			dlg.open();
		},
		onUsedOpen: function (oEvent) { this.router().navTo("template", { id: oEvent.getSource().getBindingContext("rl").getProperty("template") }); },
		onBack: function () { this.router().navTo("refdata"); }
	});
});
