/* Models & rules: the training and the re-match of a model (openspec/changes/match-training, rematch-with-model):
   start, follow (polled every 10 s, updated in place), cancel, apply, and their results in dialogs. Split out of
   ModelsRules.controller.js (CLAUDE.md rule 18); mixed into that controller, so `this` is the page's controller. */
sap.ui.define([
	"sap/m/MessageToast",
	"sap/m/MessageBox"
], function (MessageToast, MessageBox) {
	"use strict";

	return {
		_rmLoad: function (m, poll) {
			var that = this;
			clearTimeout(this._rmTimer);
			// a poll updates the run in place; only another model starts from nothing (no flicker while a run progresses)
			if (!poll) { this._rmShow(null); }
			if (!m || !m.apiId) { return; }
			var key = m.key;
			this._live().then(function (Live) { return Live.rematch(m.apiId); }).then(function (run) {
				if (that._sel === key) { that._rmShow(run); }
			}, function () { /* no run to show */ });
		},
		_rmShow: function (run) {
			var st0 = run ? run.status : "";
			// a preview that finished while the page watched it opens its results
			if (st0 === "done" && this._rmWatched && this._rmWatched !== "done") { setTimeout(this.onRmResults.bind(this), 0); }
			this._rmWatched = st0;
			var that = this, vm = this.viewModel(), m = this._model() || {}, st = run ? run.status : "",
				busy = ["queued", "running", "cancel_requested", "apply_requested", "applying"].indexOf(st) > -1,
				hasRoles = Object.keys((m.match || {}).roles || {}).length > 0, sm = (run && run.summary) || {},
				row = function (x, label) {
					return { label: label, records: that._int(x.records), before: that._int(x.before), after: that._int(x.after),
						join: that._int(x.join), leave: that._int(x.leave), retire: x.retire === undefined ? "" : that._int(x.retire),
						review: x.review === undefined ? "" : that._int(x.review), moveState: x.move ? "Warning" : "None" };
				};
			vm.setProperty("/mr/rm", {
				has: !!run, busy: busy, status: st,
				statusText: run ? this.text("mr.rm.st." + st, [run.modelName + " v" + run.modelVersion]) : this.text("mr.rm.none"),
				statusType: st === "failed" ? "Error" : st === "done" ? (run.canApply ? "Success" : "Warning") : st === "applied" ? "Success" : "Information",
				percent: run && run.totalRecords ? Math.round(100 * run.doneRecords / run.totalRecords) : 0,
				progressText: run && run.totalRecords ? Math.round(100 * run.doneRecords / run.totalRecords) + "% · " + this._int(run.doneRecords) + " / " + this._int(run.totalRecords) : "",
				showProgress: st === "running" || st === "queued",
				error: (run && run.error) || "",
				canStart: !!m.apiId && hasRoles && !busy, canCancel: st === "queued" || st === "running",
				canApply: !!(run && run.canApply), applyNote: st === "done" && !run.canApply ? this.text("mr.rm.publishFirst") : "",
				rows: sm.total ? [row(sm.total, this.text("mr.rm.total"))].concat((sm.segments || []).map(function (x) { return row(x, x.segment || that.text("mr.rm.noSeg")); })) : [],
				moves: ((sm.samples || {}).move || []).map(function (x) {
					return { key: x.sourceKey, from: x.from || that.text("mr.rm.unlinked"), to: x.to || that.text("mr.rm.newGolden"), fromId: x.from || "", toId: x.to || "" };
				}),
				retireText: ((sm.samples || {}).retire || []).length ? this.text("mr.rm.retired", [sm.samples.retire.join(", ")]) : "",
				when: run && run.finishedAt ? this.text("mr.rm.when", [this._int(sm.seconds || 0), run.requestedBy]) : "",
				runId: run ? run.id : null, domain: run ? run.domain : "", summary: sm
			});
			clearTimeout(this._rmTimer);
			if (busy) { this._rmTimer = setTimeout(function () { that._rmLoad(that._model(), true); }, 10000); }
		},
		onRmStart: function () {
			var that = this;
			this._rrSaved().then(function (m) {
				return that._live().then(function (Live) { return Live.rematchStart(m.apiId); });
			}).then(function (run) { that._rmShow(run); MessageToast.show(that.text("mr.rm.started")); },
				function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		onRmRefresh: function () { this._rmLoad(this._model()); },
		/* the training's and the re-match's results open as dialogs over the page */
		onTrResults: function () { this.byId("trDialog").open(); },
		onRmResults: function () { this.byId("rmDialog").open(); },
		onResultsClose: function (e) { e.getSource().getParent().close(); },
		/* one moving record: its golden records side by side and what will be merged, on its own page
		   (openspec/changes/rematch-move-compare); Back returns here */
		onRmView: function (e) {
			var x = e.getSource().getBindingContext("view").getObject(), vm = this.viewModel(), m = this._model() || {};
			this.byId("rmDialog").close();
			this.router().navTo("rematchMove", { "?query": { run: vm.getProperty("/mr/rm/runId"), key: x.key, from: x.fromId, to: x.toId,
				repo: m.repo || "", d: (vm.getProperty("/mr/rm/domain") || ""), model: this._sel || "" } });
		},
		onRmCancel: function () {
			var that = this, id = this.viewModel().getProperty("/mr/rm/runId");
			this._live().then(function (Live) { return Live.rematchCancel(id); }).then(function (run) { that._rmShow(run); },
				function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		onRmApply: function () {
			var that = this, rm = this.viewModel().getProperty("/mr/rm"), t = (rm.summary || {}).total || {};
			MessageBox.confirm(this.text("mr.rm.applyConfirm", [this._int(t.move || 0), this._int(t.retire || 0), this._int(t.after || 0)]), {
				title: this.text("mr.rm.apply"), emphasizedAction: MessageBox.Action.OK, onClose: function (x) {
					if (x !== MessageBox.Action.OK) { return; }
					that._live().then(function (Live) { return Live.rematchApply(rm.runId); }).then(function (run) { that._rmShow(run); },
						function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
				} });
		},
		/* ---------- training (openspec/changes/match-training) ----------
		   The stream learns the draft's weights from its data and measures them on the stewards' decisions. */
		_trLoad: function (m) {
			var that = this;
			clearTimeout(this._trTimer);
			this._trShow(null);
			if (!m || !m.apiId) { return; }
			var key = m.key;
			this._live().then(function (Live) { return Live.training(m.apiId); }).then(function (t) {
				if (that._sel === key) { that._trShow(t); }
			}, function () { /* no training to show */ });
		},
		_trLevel: function (label) {
			var l = String(label || "");
			if (/^Exact match/i.test(l)) { return this.text("mr.tr.lv.exact"); }
			if (/share a value/i.test(l)) { return this.text("mr.tr.lv.share"); }
			if (/contains the other/i.test(l)) { return this.text("mr.tr.lv.contains"); }
			var jw = /Jaro-Winkler.*>=\s*([0-9.]+)/i.exec(l);
			if (jw) { return this.text("mr.tr.lv.similar", [jw[1]]); }
			if (/All other/i.test(l)) { return this.text("mr.tr.lv.else"); }
			return l;
		},
		_trShow: function (t) {
			var st0 = t ? t.status : "";
			// a training that finished while the page watched it opens its results
			if (st0 === "done" && this._trWatched && this._trWatched !== "done") { setTimeout(this.onTrResults.bind(this), 0); }
			this._trWatched = st0;
			var that = this, vm = this.viewModel(), m = this._model() || {}, st = t ? t.status : "", busy = st === "queued" || st === "running",
				res = (t && t.result) || {}, w = res.weights || {}, q = res.quality || {}, labels = {},
				num = function (x, d) { return x === null || x === undefined ? "—" : Number(x).toFixed(d); },
				pct = function (x) { return x === null || x === undefined ? that.text("mr.tr.na") : (100 * x).toFixed(1) + "%"; };
			(m.attributes || []).forEach(function (a) { labels[a.name] = that._attrLabel(a); });
			var attrOf = function (col) {
				if (col === "blk_phones") { return that.text("mr.rr.phones"); }
				var a = col.replace(/^(nm_|ov_)/, "");
				return labels[a] || a;
			};
			this._trWeights = st === "done" && res.saved !== false ? w : null; // the Splink settings preview shows them
			var levels = [];
			Object.keys(w.comparisons || {}).forEach(function (col) {
				(w.comparisons[col] || []).forEach(function (lv, i) {
					levels.push({ attr: i === 0 ? attrOf(col) : "", label: that._trLevel(lv.label), weight: num(lv.weight, 2),
						state: lv.weight > 0 ? "Success" : lv.weight < 0 ? "Error" : "None", m: num(lv.m, 4), u: num(lv.u, 5) });
				});
			});
			vm.setProperty("/mr/tr", {
				has: !!t, busy: busy,
				canStart: !!m.apiId && !busy && Object.keys((m.match || {}).roles || {}).length > 0 && (m.apiStatus === "draft" || !!m.dirty),
				statusText: !t ? this.text(m.apiStatus === "draft" || m.dirty ? "mr.tr.none" : "mr.tr.needDraft")
					: this.text("mr.tr.st." + st, [this._int(t.records || 0), this._int(res.seconds || 0), t.requestedBy]),
				statusType: st === "failed" ? "Error" : st === "done" ? "Success" : "Information",
				error: (t && t.error) || "",
				quality: q.pairs ? [
					{ label: this.text("mr.tr.atAuto", [q.autoMerge.threshold]), p: pct(q.autoMerge.precision), r: pct(q.autoMerge.recall) },
					{ label: this.text("mr.tr.atReview", [q.review.threshold]), p: pct(q.review.precision), r: pct(q.review.recall) }] : [],
				qualityNote: q.pairs ? this.text("mr.tr.measured", [this._int(q.pairs), this._int(q.confirmed)]) : "",
				// what the stream learned and why: the prior, the obvious-duplicate check, and the notes (kept or skipped parts)
				priorText: st === "done" && w.prior ? this.text("mr.tr.prior", [Number(w.prior).toExponential(2),
					res.typicalMatch === null || res.typicalMatch === undefined ? "\u2014" : (100 * res.typicalMatch).toFixed(1) + "%"]) : "",
				notSaved: st === "done" && res.saved === false ? (res.notes || []).filter(function (n) { return /^not saved/.test(n); }).join(" ") || this.text("mr.tr.notSaved") : "",
				notesText: st === "done" && (res.notes || []).some(function (n) { return !/^not saved/.test(n); })
					? this.text("mr.tr.notes", [(res.notes || []).filter(function (n) { return !/^not saved/.test(n); }).join(" · ")]) : "",
				levels: levels
			});
			if (st === "done" && res.saved === false) { vm.setProperty("/mr/tr/statusText", this.text("mr.tr.st.notSaved", [this._int(t.records || 0), this._int(res.seconds || 0), t.requestedBy])); vm.setProperty("/mr/tr/statusType", "Warning"); }
			if (st === "done" && !q.pairs) { vm.setProperty("/mr/tr/statusText", vm.getProperty("/mr/tr/statusText") + " " + this.text("mr.tr.noDecisions")); }
			clearTimeout(this._trTimer);
			if (busy) { this._trTimer = setTimeout(function () { that._trLoad(that._model()); }, 10000); }
		},
		onTrStart: function () {
			var that = this;
			this._rrSaved().then(function (m) {
				return that._live().then(function (Live) { return Live.trainingStart(m.apiId); });
			}).then(function (t) { that._trShow(t); MessageToast.show(that.text("mr.tr.started")); },
				function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		onTrRefresh: function () { this._trLoad(this._model()); }
	};
});
