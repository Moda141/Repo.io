/* The pop-up that edits a link between two source tables (openspec/changes/source-table-model-view): its columns, how they
   compare, its relation and what it does on the latest records. Mixed into Table.controller.js beside TableModelView,
   which gives it the tables (_mvTable) and reads the links again (_mvLoad). */
sap.ui.define([
	"sap/ui/core/Fragment",
	"sap/m/MessageBox",
	"sap/m/MessageToast",
	"repoio/console/util/api"
], function (Fragment, MessageBox, MessageToast, api) {
	"use strict";

	var PATH = "api/v1/source-associations";

	return {
		/* ---------- the link pop-up ---------- */
		/* A saved link, or a new one between two tables with the column pairs already known (a suggestion) */
		_slOpen: function (saved, fromT, toT, drawn) {
			var that = this, T = this.text.bind(this), from = saved ? saved.from : fromT, to = saved ? saved.to : toT,
				pairs = saved ? saved.pairs.map(function (p) { return { from: p.from, to: p.to, compare: p.compare, minSimilarity: p.minSimilarity || 90 }; }) : [];
			if (!saved) { (drawn || []).forEach(function (p) { pairs.push({ from: p.from, to: p.to, compare: "exact", minSimilarity: 90 }); }); }
			if (!pairs.length) { pairs.push({ from: "", to: "", compare: "exact", minSimilarity: 90 }); }
			var tf = this._mvTable(from), tt = this._mvTable(to), byName = function (a, b) { return a.name.localeCompare(b.name); };
			// what the link brings to its first table: the saved choice, or the other table's columns no pair names
			var toCols = tt.columns.sort(byName), chosen = saved && saved.bring;
			this.viewModel().setProperty("/sl", { bring: chosen ? saved.bring.slice() : this._slBring(toCols, pairs), bringAuto: !chosen, bringLabel: T("lc.choose", [tt.name, tf.name]), id: saved ? saved.id : "", title: T(saved ? "sl.edit" : "sl.new"), from: { domain: from.domain, source: from.source },
				to: { domain: to.domain, source: to.source }, fromName: tf.name + " · " + tf.sub, toName: tt.name + " · " + tt.sub,
				fromCols: tf.columns.sort(byName), toCols: toCols, relation: saved ? saved.relation : "many_to_one", pairs: pairs,
				check: null, checking: false, saving: false, error: "" });
			this._slFrag = this._slFrag || Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.SourceLink", controller: this }).then(function (d) {
				that.getView().addDependent(d);
				return d;
			});
			this._slFrag.then(function (d) { d.open(); });
		},
		onSlClose: function () { this.byId("slDialog").close(); },
		_slBring: function (cols, pairs) {
			return cols.map(function (c) { return c.name; }).filter(function (c) { return !pairs.some(function (p) { return p.to === c; }); }).slice(0, 30);
		},
		onSlBring: function () { this.viewModel().setProperty("/sl/bringAuto", false); },
		onSlChanged: function () {
			// until the user picks the columns himself, a column used for the link is not brought as well
			var s = this.viewModel().getProperty("/sl");
			if (s.bringAuto) { this.viewModel().setProperty("/sl/bring", this._slBring(s.toCols, s.pairs)); }
			this.viewModel().setProperty("/sl/check", null); this.viewModel().setProperty("/sl/error", ""); },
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
			return { from: s.from, to: s.to, relation: s.relation, bring: s.bring, pairs: s.pairs.map(function (p) {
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
			return this._mvLoad();
		},
		onSlSave: function () {
			var that = this, vm = this.viewModel(), d = this._slDraft(), id = vm.getProperty("/sl/id");
			if (!d) { return; }
			vm.setProperty("/sl/saving", true);
			(id ? api.put(PATH + "/" + id, d) : api.post(PATH, d)).then(function () {
				vm.setProperty("/sl/saving", false);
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
