sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/rematchMove",
	"repoio/console/util/modelAttrs"
], function (BaseController, Move, MA) {
	"use strict";

	// an ID inside a sentence keeps its own direction (source keys and master IDs in an Arabic sentence)
	var iso = function (s) { return "\u2068" + s + "\u2069"; };

	/* Re-match: one record the preview moves, checked before applying (openspec/changes/rematch-move-compare).
	   ?query: run (the preview), key (the source record), from / to (master IDs; to empty for a new golden record), repo
	   (the repository, for its model's attribute labels). The screen only shows: the data and its shapes are
	   util/rematchMove's. */
	return BaseController.extend("repoio.console.controller.RematchMove", {
		onInit: function () {
			this.viewModel().setProperty("/rmv", {});
			this.router().getRoute("rematchMove").attachPatternMatched(this._onMatched, this);
		},
		_onMatched: function (oEvent) {
			var that = this, q = oEvent.getParameter("arguments")["?query"] || {}, vm = this.viewModel(), C = this.getOwnerComponent(),
				repo = (this.data().getProperty("/repos") || {})[q.repo] || {}, d = q.d || String(repo.domainId || "customers").replace(/s$/, "");
			this._q = q;
			vm.setProperty("/rmv", { key: q.key, subtitle: this.text("rmv.sub", [iso(q.key), q.from ? iso(q.from) : this.text("mr.rm.unlinked"), q.to ? iso(q.to) : this.text("mr.rm.newGolden")]) });
			this.loading(Promise.all([C.getModel("rules").dataLoaded(), Move.load(d, q.run, q.key, q.from, q.to)]).then(function (r) {
				that._show(r[1], MA.of(C.getModel("rules").getProperty("/models"), q.repo, that.lang() === "ar", []));
			}, function (e) {
				vm.setProperty("/rmv/error", (e && e.detail) || that.text("p.rf.failed"));
			}));
		},
		_show: function (x, attrs) {
			var that = this, q = this._q, m = x.move, t = m.together, n = function (v) { return that.fmt.num(v || 0); },
				rows = Move.rows(attrs.map(function (a) { return Object.assign({}, a, { ltr: MA.ltr(a) }); }), x.from, x.to, x.source),
				best = (m.scores || []).filter(function (s) { return s.other === "joined"; })[0] || (m.scores || [])[0],
				fromLeft = m.from ? m.from.now - m.from.withRecord : 0;
			this.viewModel().setProperty("/rmv", Object.assign(this.viewModel().getProperty("/rmv"), {
				ok: true, error: "", fromId: q.from || "", toId: q.to || "",
				from: q.from || this.text("mr.rm.unlinked"), to: q.to || this.text("mr.rm.newGolden"),
				note: !x.source ? this.text("rmv.noSource") : "",
				together: n(t.total),
				togetherText: this.text("rmv.s.togetherText", [n(t.fromTo), n(t.fromFrom), n(t.fromOther), n(t.unlinked)]),
				toLabel: this.text("rmv.s.to", [q.to ? iso(q.to) : this.text("mr.rm.newGolden")]),
				toNow: m.to ? n(m.to.now) : "—", toUnit: m.to ? this.text("rmv.records") : "",
				toText: m.to ? this.text("rmv.s.toText", [n(m.to.withRecord), n(m.to.now)]) : this.text("rmv.s.toNew"),
				fromLabel: this.text("rmv.s.from", [q.from ? iso(q.from) : this.text("mr.rm.unlinked")]),
				fromNow: m.from ? n(m.from.now) : "—", fromUnit: m.from ? this.text("rmv.records") : "",
				fromText: !m.from ? this.text("rmv.s.fromNone") : fromLeft > 0 ? this.text("rmv.s.fromStays", [n(m.from.withRecord), n(fromLeft)]) : this.text("rmv.s.fromRetires"),
				fromState: m.from && fromLeft === 0 ? "Warning" : "None",
				score: best ? (100 * best.probability).toFixed(1) : "—",
				decision: best ? this.text("rmv.dec." + (best.decision || "none")) : this.text("rmv.noScores"),
				decisionState: best && best.decision === "auto_merge" ? "Success" : best && best.decision === "review" ? "Warning" : "None",
				rows: rows,
				diffText: this.text("rmv.diff", [rows.filter(function (r) { return r.differ; }).length, rows.length]),
				scores: (m.scores || []).map(function (s) {
					return { other: s.other === "joined" ? that.text("rmv.sc.joined") : (s.kind === "cluster" ? that.text("rmv.sc.cluster", [iso(s.other)]) : s.other),
						prob: (100 * s.probability).toFixed(1), decision: that.text("rmv.dec." + (s.decision || "none")),
						state: s.decision === "auto_merge" ? "Success" : s.decision === "review" ? "Warning" : "None" };
				}),
				membersTitle: this.text("rmv.members", [n(t.total)]) + (t.total > t.members.length ? " · " + this.text("rmv.membersFirst", [n(t.members.length)]) : ""),
				members: t.members.map(function (x) {
					return { sourceKey: x.sourceKey, self: x.sourceKey === q.key, nowText: x.now || that.text("rmv.m.unlinked"),
						state: !x.now ? "None" : x.now === q.to ? "Success" : x.now === q.from ? "Warning" : "Information" };
				})
			}));
		},
		_openGolden: function (id) {
			var repo = (this.data().getProperty("/repos") || {})[this._q.repo] || {};
			this.router().navTo("goldenEntity", { domain: repo.domainId || "customers", "?query": { repo: this._q.repo, record: id } });
		},
		onOpenFrom: function () { this._openGolden(this._q.from); },
		onOpenTo: function () { this._openGolden(this._q.to); },
		onBack: function () { this.router().navTo("models", { model: this._q.model }); }
	});
});
