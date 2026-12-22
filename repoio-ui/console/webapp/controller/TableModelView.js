/* Source table page (openspec/changes/source-table-model-view): its associations as a table, and the data model window that
   draws every linked source table, suggests links and previews a table's latest records. Mixed into Table.controller.js,
   so `this` is the page's controller; the link pop-up is SourceLinkEditor's. */
sap.ui.define([
	"sap/ui/core/Fragment",
	"sap/m/MessageBox",
	"sap/m/MessageToast",
	"sap/m/SelectDialog",
	"sap/m/StandardListItem",
	"sap/ui/model/json/JSONModel",
	"sap/ui/model/Filter",
	"repoio/console/util/api",
	"repoio/console/util/gridTable",
	"repoio/console/util/live"
], function (Fragment, MessageBox, MessageToast, SelectDialog, StandardListItem, JSONModel, Filter, api, Grid, Live) {
	"use strict";

	var PATH = "api/v1/source-associations";

	function idOf(t) { return t.source + "." + t.domain; }
	function refOf(id) { var i = id.lastIndexOf("."); return { source: id.slice(0, i), domain: id.slice(i + 1) }; }
	function pairsText(l) { return l.pairs.map(function (p) { return p.from + (p.compare === "fuzzy" ? " \u2248 " : " = ") + p.to + (p.compare === "fuzzy" ? " (" + p.minSimilarity + "%)" : ""); }); }

	return {
		/* The page opened on a table: the saved links (the control plane only; suggestions are read when asked) */
		_mvOpen: function () {
			var a = this._a, me = { domain: a.table, source: a.source };
			this._mv = { me: me, links: [], hints: [], added: [], sel: idOf(me), q: "" };
			this._mvShow();
			if (a.schema === "raw") { this._mvLoad(); }
		},
		_mvLoad: function () {
			var that = this, mv = this._mv;
			return api.get(PATH).then(function (r) {
				if (that._mv !== mv) { return; }
				mv.links = r || [];
				mv.hints = mv.hints.filter(function (h) { return !that._mvLinkOf(h.a, h.b); });  // linked now: no longer a suggestion
				that._mvShow();
				that._lcLoad();
			}, function (e) { if (that._mv === mv) { that._mvFail(e); } });
		},
		_mvFail: function (e) { MessageBox.error(api.message(e, this.lang() === "ar")); },

		/* ---------- the source tables the console knows ---------- */
		_mvEntry: function (t) { return this.getOwnerComponent().getModel("tables").getProperty("/tables/" + t.source + ".raw." + t.domain); },
		_mvTable: function (t) {
			var x = this._mvEntry(t), s = this.data().getProperty("/sources/" + t.source), n = this.fmt.num,
				cat = ((s && s.tables) || []).filter(function (c) { return c.id === t.domain && c.schema === "raw"; })[0],
				cols = ((x && x.columns) || []).map(function (c) { return { name: c.name, key: c.key, digits: c.digits }; });
			return { id: idOf(t), domain: t.domain, source: t.source, name: (s && s.name) || t.source, sub: "raw." + t.domain, columns: cols,
				rowsText: this.text("mv.rows", [cat ? n(cat.rows) : "\u2014"]), colsText: this.text("mv.cols", [cols.length]) };
		},
		_mvAll: function () {
			var that = this, all = this.getOwnerComponent().getModel("tables").getProperty("/tables") || {};
			return Object.keys(all).filter(function (k) { return k.indexOf(".raw.") > 0; }).map(function (k) { var p = k.split(".raw."); return that._mvTable({ source: p[0], domain: p[1] }); });
		},
		_mvLinkOf: function (a, b) {
			return this._mv.links.filter(function (l) { var x = idOf(l.from), y = idOf(l.to); return x === a && y === b || x === b && y === a; })[0];
		},

		/* ---------- what the page and the window show ---------- */
		_mvShow: function () {
			var that = this, mv = this._mv, T = this.text.bind(this), me = idOf(mv.me), ids = {}, tables = [], vm = this.viewModel(),
				add = function (t) { if (!ids[idOf(t)]) { ids[idOf(t)] = true; tables.push(that._mvTable(t)); } };
			add(mv.me);
			mv.links.forEach(function (l) { add(l.from); add(l.to); });
			mv.hints.forEach(function (h) { add(refOf(h.b)); });
			mv.added.forEach(add);
			var rows = mv.links.filter(function (l) { return idOf(l.from) === me || idOf(l.to) === me; }).map(function (l) {
				var turned = idOf(l.from) !== me, other = that._mvTable(turned ? l.from : l.to);
				return { id: l.id, brings: turned || !(l.bring || []).length ? "\u2014" : l.bring.slice(0, 6).join(", ") + (l.bring.length > 6 ? " " + T("lc.more", [l.bring.length - 6]) : ""), other: other.id, target: other.name + " \u00b7 " + other.sub, on: pairsText(turned ? { pairs: l.pairs.map(function (p) {
					return { from: p.to, to: p.from, compare: p.compare, minSimilarity: p.minSimilarity }; }) } : l).join("\n"),
					relation: T("sl.rel." + (turned ? { many_to_one: "one_to_many", one_to_many: "many_to_one", one_to_one: "one_to_one" }[l.relation] : l.relation)),
					by: l.updatedBy, at: String(l.updatedAt || "").slice(0, 10) };
			});
			vm.setProperty("/tb/assocTab", T("tb.tab.assoc", [rows.length]));
			vm.setProperty("/tb/associations", rows);
			vm.setProperty("/mv", { title: T("mv.title", [this._mvTable(mv.me).name + " \u00b7 raw." + mv.me.domain]), root: me, sel: mv.sel, q: mv.q, tables: tables,
				tree: this._mvTree(tables), hints: mv.hints.length, busy: !!mv.busy,
				links: mv.links.map(function (l) {
					return { id: l.id, from: idOf(l.from), to: idOf(l.to), saved: true, fuzzy: l.pairs.some(function (p) { return p.compare === "fuzzy"; }), label: pairsText(l).join(", ") };
				}).concat(mv.hints.map(function (h, i) {
					return { id: "hint-" + i, from: h.a, to: h.b, saved: false, fuzzy: false, label: h.from + " = " + h.to + " \u00b7 " + T("mv.confidence", [h.confidence]) };
				})),
				texts: { link: T("mv.dot"), saved: T("mv.saved"), suggested: T("mv.suggested"), zoomIn: T("lin.zoomIn"), zoomOut: T("lin.zoomOut"), fit: T("lin.fit") } });
		},
		_mvTree: function (tables) {
			var that = this, q = (this._mv.q || "").trim().toLowerCase();
			return tables.map(function (t) {
				// a table's own columns, then those its links bring from the others
				var cols = t.columns.concat([].concat.apply([], that._lcBrings(t).map(function (l) {
					return l.bring.map(function (c) { return { name: c + " \u2190 " + that._lcSource(l.to) }; });
				})));
				return { id: t.id, text: t.name + " \u00b7 " + t.sub, mark: "", nodes: cols.filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) > -1; }).map(function (c) {
					return { id: t.id, text: c.name, mark: c.digits ? "09" : "AZ", nodes: [] }; }) };
			}).filter(function (t) { return !q || t.nodes.length; });
		},

		/* ---------- the associations table ---------- */
		onAssoc: function (e) {
			var t = refOf(e.getSource().getBindingContext("view").getProperty("other"));
			this.router().navTo("table", { source: t.source, schema: "raw", table: t.domain });
		},
		onAssocEdit: function (e) {
			var id = e.getSource().getBindingContext("view").getProperty("id");
			this._slOpen(this._mv.links.filter(function (l) { return l.id === id; })[0]);
		},

		/* ---------- the data model window ---------- */
		onDmOpen: function () {
			var that = this;
			this._mv.sel = idOf(this._mv.me);
			this._mvShow();
			this._dmFrag = this._dmFrag || Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.DataModel", controller: this }).then(function (d) {
				that.getView().addDependent(d);
				return d;
			});
			this._dmFrag.then(function (d) { that.byId("dmCanvas").reset(); d.open(); });
		},
		onDmOpened: function () { this.byId("dmCanvas").reset(); this._dmExpand(); this._dmPreview(); },
		onDmClose: function () { this.byId("dmDialog").close(); },
		onDmFind: function (e) {
			this._mv.q = e.getParameter("newValue") || "";
			this._mvShow();
			if (this._mv.q) { this.byId("dmTree").expandToLevel(1); } else { this._dmExpand(); }
		},
		/* the tree opens on the selected table */
		_dmExpand: function () {
			var tree = this.byId("dmTree"), id = this._mv.sel;
			tree.collapseAll();
			tree.getItems().forEach(function (it, i) { if (it.getBindingContext("view").getProperty("id") === id) { tree.expand(i); } });
		},
		onDmTree: function (e) { this._dmPick(e.getSource().getBindingContext("view").getProperty("id")); },
		onDmSelect: function (e) { this._dmPick(e.getParameter("id")); this._dmExpand(); },
		_dmPick: function (id) {
			if (id === this._mv.sel) { return; }
			this._mv.sel = id;
			this.viewModel().setProperty("/mv/sel", id);
			this._dmPreview();
		},
		/* The selected table's latest records, as its own page shows them (restricted values masked by the service) */
		_dmPreview: function () {
			var that = this, box = this.byId("dmData"), id = this._mv.sel, t = refOf(id), x = this._mvEntry(t),
				show = function (linked) {
					var X = that._lcWith(that._mvEntry(t) || { columns: [], sample: [] }, linked), name = that._mvTable(t);
					if (that._mv.sel !== id) { return; }
					box.setBusy(false);
					box.destroyItems();
					box.addItem(Grid.create({ title: that.text("mv.preview", [name.name + " \u00b7 " + name.sub, X.sample.length]), noData: that.text("mv.noRows"),
						columns: X.columns.map(function (c) { return { key: c.name, label: c.from ? c.tech + " \u00b7 " + c.from.split(" \u00b7 ")[0] : c.name, width: "10rem" }; }), rows: X.sample }));
				};
			box.setBusyIndicatorDelay(0).setBusy(true);
			Promise.all([this._lcRead(t).catch(function () { return null; }), x && x.sample.length ? null : Live.profileTable(t.source, t.domain)]).then(function (r) { show(r[0]); });
		},

		/* ---------- the window's toolbar and canvas ---------- */
		/* Another source table, chosen from a list: done(table) */
		_mvChoose: function (title, rows, done) {
			var d = new SelectDialog({ title: title, noDataText: this.text("mv.addNone"),
				items: { path: "/", template: new StandardListItem({ title: "{name}", description: "{sub}", icon: "sap-icon://table-view" }) },
				liveChange: function (e) {
					var q = e.getParameter("value");
					e.getSource().getBinding("items").filter(q ? [new Filter({ and: false, filters: [new Filter("name", "Contains", q), new Filter("sub", "Contains", q)] })] : []);
				},
				confirm: function (e) { var t = e.getParameter("selectedItem").getBindingContext().getObject(); d.destroy(); done(t); },
				cancel: function () { d.destroy(); } });
			d.setModel(new JSONModel(rows));
			this.getView().addDependent(d);
			d.open();
		},
		onMvAdd: function () {
			var that = this, shown = {};
			this.viewModel().getProperty("/mv/tables").forEach(function (t) { shown[t.id] = true; });
			this._mvChoose(this.text("mv.addTitle"), this._mvAll().filter(function (t) { return !shown[t.id]; }), function (t) {
				that._mv.added.push({ domain: t.domain, source: t.source });
				that._mvShow();
			});
		},
		/* A link from the selected table (on the page: its own), the other one chosen from the list */
		onMvAddLink: function () {
			var that = this, from = this._mv.sel;
			this._mvChoose(this.text("mv.linkTitle"), this._mvAll().filter(function (t) { return t.id !== from; }), function (t) { that._mvLink(from, t.id); });
		},
		onAssocAdd: function () { this._mv.sel = idOf(this._mv.me); this.onMvAddLink(); },
		/* The link of two tables: the saved one, a suggestion to check, or a new one */
		_mvLink: function (a, b) {
			var h = this._mv.hints.filter(function (x) { return x.a === a && x.b === b || x.a === b && x.b === a; })[0], saved = this._mvLinkOf(a, b);
			if (saved) { this._slOpen(saved); } else if (h) { this._slOpen(null, refOf(h.a), refOf(h.b), [h]); } else { this._slOpen(null, refOf(a), refOf(b), []); }
		},
		onMvConnect: function (e) { this._mvLink(e.getParameter("from"), e.getParameter("to")); },
		onMvLink: function (e) {
			var id = e.getParameter("id"), l = this._mv.links.filter(function (x) { return x.id === id; })[0], h = this._mv.hints[+id.replace("hint-", "")];
			if (l) { this._slOpen(l); } else if (h) { this._slOpen(null, refOf(h.a), refOf(h.b), [h]); }
		},
		/* Suggestions for the selected table: its best pair with each table it is not linked to */
		onMvSuggest: function () {
			var that = this, mv = this._mv, a = mv.sel;
			mv.busy = true;
			this._mvShow();
			api.get(PATH + "/suggestions", refOf(a)).then(function (r) {
				var seen = {};
				mv.busy = false;
				if (that._mv !== mv) { return; }
				mv.hints = mv.hints.filter(function (h) { return h.a !== a; }).concat((r || []).map(function (h) {
					return { a: a, b: idOf(h.to), from: h.fromColumn, to: h.toColumn, confidence: Math.round(h.confidence * 100) };
				}).filter(function (h) { var first = !seen[h.b] && !that._mvLinkOf(h.a, h.b); seen[h.b] = true; return first; }));
				that._mvShow();
				var n = mv.hints.filter(function (h) { return h.a === a; }).length;
				MessageToast.show(n ? that.text("mv.t.found", [n]) : that.text("mv.t.none"));
			}, function (e) { mv.busy = false; if (that._mv === mv) { that._mvShow(); that._mvFail(e); } });
		},
		onMvClear: function () { this._mv.hints = []; this._mvShow(); }
	};
});
