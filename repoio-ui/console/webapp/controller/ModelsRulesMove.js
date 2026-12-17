/* Models & rules: one record a re-match preview moves, compared in a second popup over the results
   (openspec/changes/rematch-move-compare): only what the two golden records have in common, side by side with the
   record's own values, and what will be merged. Mixed into ModelsRules.controller.js (CLAUDE.md rule 18), so `this` is
   the page's controller; the reads and shapes are util/rematchMove's. */
sap.ui.define([
	"sap/ui/core/Fragment",
	"repoio/console/util/rematchMove",
	"repoio/console/util/modelAttrs"
], function (Fragment, Move, MA) {
	"use strict";

	// an ID inside a sentence keeps its own direction (source keys and master IDs in an Arabic sentence)
	var iso = function (s) { return "\u2068" + s + "\u2069"; };

	return {
		onRmView: function (e) {
			var that = this, x = e.getSource().getBindingContext("view").getObject(), vm = this.viewModel(), m = this._model() || {},
				T = function (k, a) { return that.text(k, a); };
			vm.setProperty("/mr/mv", { busy: true, key: x.key, from: x.fromId || T("mr.rm.unlinked"), to: x.toId || T("mr.rm.newGolden"),
				title: T("rmv.title"), subtitle: T("rmv.sub", [iso(x.key), x.fromId ? iso(x.fromId) : T("mr.rm.unlinked"), x.toId ? iso(x.toId) : T("mr.rm.newGolden")]) });
			this._rmvOpen().then(function (dlg) {
				dlg.open();
				return Move.load(vm.getProperty("/mr/rm/domain") || "customer", vm.getProperty("/mr/rm/runId"), x.key, x.fromId, x.toId).then(function (r) {
					that._rmvShow(r, x, MA.of(that.getOwnerComponent().getModel("rules").getProperty("/models"), m.repo, that.lang() === "ar", []));
				});
			}).catch(function (err) {
				vm.setProperty("/mr/mv/busy", false);
				vm.setProperty("/mr/mv/error", (err && err.detail) || that.text("p.rf.failed"));
			});
		},
		onRmvClose: function () { this.byId("rmvDialog").close(); },
		_rmvOpen: function () {
			if (!this._rmvDlg) {
				this._rmvDlg = Fragment.load({ id: this.getView().getId(), name: "repoio.console.view.RematchMoveDialog", controller: this })
					.then(function (d) { this.getView().addDependent(d); return d; }.bind(this));
			}
			return this._rmvDlg;
		},
		_rmvShow: function (r, x, attrs) {
			var that = this, vm = this.viewModel(), mv = r.move, t = mv.together, n = function (v) { return that.fmt.num(v || 0); },
				// only what the two golden records have in common (or, for a new golden record, the record and From)
				rows = Move.rows(attrs.map(function (a) { return Object.assign({}, a, { ltr: MA.ltr(a) }); }), r.from, r.to, r.source)
					.filter(function (w) { return r.to ? w.from && w.to : w.from && w.rec; }),
				best = (mv.scores || []).filter(function (s) { return s.other === "joined"; })[0] || (mv.scores || [])[0],
				left = mv.from ? mv.from.now - mv.from.withRecord : 0;
			vm.setProperty("/mr/mv", Object.assign(vm.getProperty("/mr/mv"), {
				busy: false, ok: true, error: "",
				note: !r.source ? this.text("rmv.noSource") : "",
				together: n(t.total),
				togetherText: this.text("rmv.s.togetherText", [n(t.fromTo), n(t.fromFrom), n(t.fromOther), n(t.unlinked)]),
				fromLabel: this.text("rmv.s.from", [x.fromId ? iso(x.fromId) : this.text("mr.rm.unlinked")]),
				fromText: !mv.from ? this.text("rmv.s.fromNone") : left > 0 ? this.text("rmv.s.fromStays", [n(mv.from.withRecord), n(left)]) : this.text("rmv.s.fromRetires"),
				fromState: mv.from && left === 0 ? "Warning" : "None",
				score: best ? (100 * best.probability).toFixed(1) : "—",
				decision: best ? this.text("rmv.dec." + (best.decision || "none")) : this.text("rmv.noScores"),
				decisionState: best && best.decision === "auto_merge" ? "Success" : best && best.decision === "review" ? "Warning" : "None",
				rows: rows,
				diffText: this.text("rmv.diff", [rows.filter(function (w) { return w.differ; }).length, rows.length])
			}));
		}
	};
});
