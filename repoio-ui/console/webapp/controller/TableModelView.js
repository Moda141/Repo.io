/* Source table page: its data model view (openspec/changes/source-table-model-view) — the links to other source tables,
   the suggestions and the pop-up that edits a link. Mixed into Table.controller.js, so `this` is the page's controller. */
sap.ui.define([
	"sap/ui/core/Fragment",
	"sap/m/MessageBox",
	"sap/m/MessageToast",
	"sap/m/SelectDialog",
	"sap/m/StandardListItem",
	"sap/ui/model/json/JSONModel",
	"sap/ui/model/Filter",
	"repoio/console/util/api"
], function (Fragment, MessageBox, MessageToast, SelectDialog, StandardListItem, JSONModel, Filter, api) {
	"use strict";

	var PATH = "api/v1/source-associations";

	function idOf(t) { return t.source + "." + t.domain; }

	return {
		/* The page opened on a table: its saved links (the control plane only; suggestions are read when asked) */
		_mvOpen: function () {
			var that = this, a = this._a, key = this._key;
			this._mv = { me: { domain: a.table, source: a.source }, links: [], hints: [], added: [] };
			this._mvShow();
			if (a.schema !== "raw") { return; }
			api.get(PATH, this._mv.me).then(function (r) {
				if (key !== that._key) { return; }
				that._mv.links = r || [];
				that._mvShow();
			}, function (e) { that._mvFail(e); });
		},
		_mvFail: function (e) { MessageBox.error(api.message(e, this.lang() === "ar")); },

		/* A source table as ingest named it, from the tables the console already knows */
		_mvTable: function (t) {
			var x = this.getOwnerComponent().getModel("tables").getProperty("/tables/" + t.source + ".raw." + t.domain),
				s = this.data().getProperty("/sources/" + t.source);
			return { id: idOf(t), domain: t.domain, source: t.source, name: (s && s.name) || t.source, sub: "raw." + t.domain,
				columns: ((x && x.columns) || []).map(function (c) { return { name: c.name, key: c.key }; }) };
		},
		_mvOthers: function () {
			var that = this, me = idOf(this._mv.me), all = this.getOwnerComponent().getModel("tables").getProperty("/tables") || {};
			return Object.keys(all).filter(function (k) { return k.indexOf(".raw.") > 0 && k.replace(".raw.", ".") !== me; }).map(function (k) {
				var p = k.split(".raw.");
				return that._mvTable({ source: p[0], domain: p[1] });
			});
		},

		_mvShow: function () {
			var that = this, mv = this._mv, T = this.text.bind(this), ids = {}, tables = [],
				add = function (t) { if (!ids[idOf(t)]) { ids[idOf(t)] = true; tables.push(that._mvTable(t)); } };
			add(mv.me);
			tables[0].main = true;
			mv.links.forEach(function (l) { add(l.from); add(l.to); });
			mv.hints.forEach(function (h) { add(h.to); });
			mv.added.forEach(add);
			var links = mv.links.map(function (l) {
				return { id: l.id, from: idOf(l.from), to: idOf(l.to), saved: true, pairs: l.pairs, label: l.pairs.map(function (p) {
					return p.from + (p.compare === "fuzzy" ? " ~" + p.minSimilarity + "% " : " = ") + p.to; }).join(", ") };
			}).concat(mv.hints.map(function (h, i) {
				return { id: "hint-" + i, from: idOf(mv.me), to: idOf(h.to), saved: false, pairs: [{ from: h.fromColumn, to: h.toColumn }],
					label: h.fromColumn + " = " + h.toColumn + " · " + T("mv.confidence", [Math.round(h.confidence * 100)]) };
			}));
			this.viewModel().setProperty("/tb/assocTab", T("tb.tab.assoc", [mv.links.length]));
			this.viewModel().setProperty("/mv", { tables: tables, links: links, any: tables.length > 1, hints: mv.hints.length, busy: !!mv.busy,
				texts: { search: T("mv.search"), open: T("mv.open"), saved: T("mv.saved"), suggested: T("mv.suggested") } });
		},

		/* ---------- the toolbar ---------- */
		onMvAdd: function () {
			var that = this, shown = {}, rows;
			this.viewModel().getProperty("/mv/tables").forEach(function (t) { shown[t.id] = true; });
			rows = this._mvOthers().filter(function (t) { return !shown[t.id]; });
			var d = new SelectDialog({ title: this.text("mv.addTitle"), noDataText: this.text("mv.addNone"), rememberSelections: false,
				items: { path: "/", template: new StandardListItem({ title: "{name}", description: "{sub}", icon: "sap-icon://table-view" }) },
				liveChange: function (e) {
					var q = e.getParameter("value");
					e.getSource().getBinding("items").filter(q ? [new Filter({ and: false, filters: [new Filter("name", "Contains", q), new Filter("sub", "Contains", q)] })] : []);
				},
				confirm: function (e) {
					var t = e.getParameter("selectedItem").getBindingContext().getObject();
					that._mv.added.push({ domain: t.domain, source: t.source });
					that._mvShow();
					d.destroy();
				},
				cancel: function () { d.destroy(); } });
			d.setModel(new JSONModel(rows));
			this.getView().addDependent(d);
			d.open();
		},
		onMvSuggest: function () {
			var that = this, mv = this._mv;
			mv.busy = true;
			this._mvShow();
			api.get(PATH + "/suggestions", mv.me).then(function (r) {
				var linked = {};
				mv.links.forEach(function (l) { linked[idOf(l.from)] = true; linked[idOf(l.to)] = true; });
				mv.busy = false;
				mv.hints = (r || []).filter(function (h) { return !linked[idOf(h.to)]; });
				if (that._mv !== mv) { return; }
				that._mvShow();
				MessageToast.show(mv.hints.length ? that.text("mv.t.found", [mv.hints.length]) : that.text("mv.t.none"));
			}, function (e) { mv.busy = false; if (that._mv === mv) { that._mvShow(); that._mvFail(e); } });
		},
		onMvClear: function () { this._mv.hints = []; this._mvShow(); },

		/* ---------- the canvas ---------- */
		_mvLinkOf: function (id) {
			var me = idOf(this._mv.me);
			return this._mv.links.filter(function (l) { return idOf(l.from) === id && idOf(l.to) === me || idOf(l.to) === id && idOf(l.from) === me; })[0];
		},
		_mvNamed: function (id) { return this.viewModel().getProperty("/mv/tables").filter(function (t) { return t.id === id; })[0]; },
		onMvConnect: function (e) {
			var a = e.getParameter("from"), b = e.getParameter("to"), me = idOf(this._mv.me);
			if (b.table === me) { var x = a; a = b; b = x; }  // drawn from either side, the link starts at this table
			if (a.table !== me) { MessageToast.show(this.text("mv.t.onlyMine")); return; }
			this._slOpen(this._mvLinkOf(b.table), b.table, [{ from: a.column, to: b.column }]);
		},
		onMvLink: function (e) {
			var id = e.getParameter("id"), saved = this._mv.links.filter(function (l) { return l.id === id; })[0], h = this._mv.hints[+id.replace("hint-", "")];
			if (saved) { this._slOpen(saved); } else if (h) { this._slOpen(null, idOf(h.to), [{ from: h.fromColumn, to: h.toColumn }]); }
		},
		onMvTable: function (e) {
			var id = e.getParameter("id"), hints = this._mv.hints.filter(function (h) { return idOf(h.to) === id; });
			this._slOpen(this._mvLinkOf(id), id, hints.slice(0, 1).map(function (h) { return { from: h.fromColumn, to: h.toColumn }; }));
		},

		/* ---------- the link pop-up ---------- */
		/* A saved link (with the pairs just drawn added to it), or a new one from this table to another */
		_slOpen: function (saved, otherId, drawn) {
			var that = this, T = this.text.bind(this), me = this._mv.me, from = saved ? saved.from : me, other = !saved && this._mvNamed(otherId),
				to = saved ? saved.to : { domain: other.domain, source: other.source }, turned = idOf(from) !== idOf(me),
				pairs = saved ? saved.pairs.map(function (p) { return { from: p.from, to: p.to, compare: p.compare, minSimilarity: p.minSimilarity || 90 }; }) : [];
			(drawn || []).forEach(function (d) {
				var p = turned ? { from: d.to, to: d.from } : d;
				if (pairs.length < 5 && !pairs.some(function (x) { return x.from === p.from && x.to === p.to; })) {
					pairs.push({ from: p.from, to: p.to, compare: "exact", minSimilarity: 90 });
				}
			});
			if (!pairs.length) { pairs.push({ from: "", to: "", compare: "exact", minSimilarity: 90 }); }
			var tf = this._mvTable(from), tt = this._mvTable(to), byName = function (a, b) { return a.name.localeCompare(b.name); };
			this.viewModel().setProperty("/sl", { id: saved ? saved.id : "", title: T(saved ? "sl.edit" : "sl.new"), from: { domain: from.domain, source: from.source },
				to: { domain: to.domain, source: to.source }, fromName: tf.name + " · " + tf.sub, toName: tt.name + " · " + tt.sub,
				fromCols: tf.columns.sort(byName), toCols: tt.columns.sort(byName), relation: saved ? saved.relation : "many_to_one", pairs: pairs,
				check: null, checking: false, saving: false, error: "" });
			this._slFrag = this._slFrag || Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.SourceLink", controller: this }).then(function (d) {
				that.getView().addDependent(d);
				return d;
			});
			this._slFrag.then(function (d) { d.open(); });
		},
		onSlClose: function () { this.byId("slDialog").close(); },
		onSlChanged: function () { this.viewModel().setProperty("/sl/check", null); this.viewModel().setProperty("/sl/error", ""); },
		onSlAddPair: function () {
			var p = this.viewModel().getProperty("/sl/pairs");
			this.viewModel().setProperty("/sl/pairs", p.concat([{ from: "", to: "", compare: "exact", minSimilarity: 90 }]));
			this.onSlChanged();
		},
		onSlRemovePair: function (e) {
			var i = +e.getSource().getBindingContext("view").getPath().split("/").pop();
			this.viewModel().setProperty("/sl/pairs", this.viewModel().getProperty("/sl/pairs").filter(function (_p, k) { return k !== i; }));
			this.onSlChanged();
		},
		/* What the API gets; null, with the message shown, while a column is not chosen */
		_slDraft: function () {
			var s = this.viewModel().getProperty("/sl");
			if (s.pairs.some(function (p) { return !p.from || !p.to; })) { this.viewModel().setProperty("/sl/error", this.text("sl.choose")); return null; }
			this.viewModel().setProperty("/sl/error", "");
			return { from: s.from, to: s.to, relation: s.relation, pairs: s.pairs.map(function (p) {
				return { from: p.from, to: p.to, compare: p.compare, minSimilarity: p.compare === "fuzzy" ? p.minSimilarity : null };
			}) };
		},
		_slError: function (e) { this.viewModel().setProperty("/sl/error", api.message(e, this.lang() === "ar")); },
		onSlCheck: function () {
			var that = this, vm = this.viewModel(), d = this._slDraft(), T = this.text.bind(this);
			if (!d) { return; }
			vm.setProperty("/sl/check", null);
			vm.setProperty("/sl/checking", true);
			api.post(PATH + "/check", d).then(function (r) {
				var c = r.body || r, pct = function (n) { return c.sampled ? Math.round(n * 1000 / c.sampled) / 10 + "%" : "—"; };
				vm.setProperty("/sl/checking", false);
				vm.setProperty("/sl/check", { linked: pct(c.linked), unmatched: pct(c.unmatched), several: pct(c.several), empty: pct(c.empty),
					severalState: c.several && d.relation !== "one_to_many" ? "Warning" : "None", note: T("sl.note", [c.sampled]) });
			}, function (e) { vm.setProperty("/sl/checking", false); that._slError(e); });
		},
		_slDone: function (msg) {
			this.onSlClose();
			MessageToast.show(this.text(msg));
			var that = this, mv = this._mv;
			return api.get(PATH, mv.me).then(function (r) { mv.links = r || []; if (that._mv === mv) { that._mvShow(); } }, function (e) { that._mvFail(e); });
		},
		onSlSave: function () {
			var that = this, vm = this.viewModel(), d = this._slDraft(), id = vm.getProperty("/sl/id");
			if (!d) { return; }
			vm.setProperty("/sl/saving", true);
			(id ? api.put(PATH + "/" + id, d) : api.post(PATH, d)).then(function () {
				vm.setProperty("/sl/saving", false);
				// the table is linked now: its other suggestions go
				that._mv.hints = that._mv.hints.filter(function (h) { return idOf(h.to) !== idOf(d.to); });
				that._slDone("mv.t.savedLink");
			}, function (e) { vm.setProperty("/sl/saving", false); that._slError(e); });
		},
		onSlRemove: function () {
			var that = this, id = this.viewModel().getProperty("/sl/id"), T = this.text.bind(this), yes = T("sl.remove");
			MessageBox.confirm(T("sl.removeAsk"), { title: T("sl.remove"), actions: [yes, MessageBox.Action.CANCEL], emphasizedAction: yes, onClose: function (a) {
				if (a === yes) { api.del(PATH + "/" + id).then(function () { that._slDone("mv.t.removed"); }, function (e) { that._slError(e); }); }
			} });
		}
	};
});
