sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/lineage",
	"sap/m/MessageToast",
	"repoio/console/util/sensitive",
	"repoio/console/util/live",
	"repoio/console/util/journey",
	"repoio/console/util/journeyPlay",
	"repoio/console/util/lineageLinks"
], function (BaseController, Lin, MessageToast, Sens, Live, Journey, JP, Links) {
	"use strict";

	/* J2: full-screen column lineage of one golden record. "?col=node.column" opens with that column traced. Its journey
	   plays on it (openspec/changes/customer-journey-lineage §Play): a step at a time from the first source record in to
	   now, by the play button or the slider. */
	return BaseController.extend("repoio.console.controller.GoldenLineage", {
		onInit: function () {
			this.viewModel().setProperty("/gl", {});
			this.getView().addEventDelegate({ onBeforeHide: this._stop.bind(this) });
			this.router().getRoute("goldenLineage").attachPatternMatched(this._onMatched, this);
		},
		_onMatched: function (oEvent) {
			var that = this, a = oEvent.getParameter("arguments"), q = a["?query"] || {}, oG = this.getOwnerComponent().getModel("golden"), oR = this.getOwnerComponent().getModel("rules");
			this._repo = a.repo; this._id = a.id;
			Promise.all([oG.dataLoaded(), oR.dataLoaded(), this.data().dataLoaded ? this.data().dataLoaded() : null, that.getOwnerComponent().getModel("users").dataLoaded()]).then(function () {
				// opened directly (a link): the record's details are read first (openspec/changes/customer-journey-lineage)
				var rd0 = oG.getProperty("/repos/" + a.repo);
				return Promise.all([Links.read(), rd0 && rd0.details[a.id] ? null : Live.record(Live.domainOfRepo(a.repo), a.id).catch(function () { return null; })]);
			}).then(function (got) {
				var rd = oG.getProperty("/repos/" + a.repo), rec = rd && rd.rows.filter(function (r) { return r.id === a.id; })[0], vm = that.viewModel();
				if (!rd || !rec || !rd.details[rec.id] || !rd.details[rec.id].sourceRows.length) { vm.setProperty("/gl", { title: rec ? that.text("gl.title", [rec.name, rec.id]) : that.text("go.notFound"), cols: [] }); return; }
				// Values as the reader may see them (ADR-0022): masked without access to the repository
				var C = that.getOwnerComponent(), acc = Sens.hasAccess(C.getModel("users").getData(), a.repo, C.getModel("templates").getProperty("/me")),
					mv = function (k, v) { return Sens.view(k, v, acc).text; },
					d0 = rd.details[rec.id], d = { prov: d0.prov.map(function (p) { return Object.assign({}, p, { value: mv(p.col, p.value) }); }),
						sourceRows: d0.sourceRows.map(function (s) { var o = {}; Object.keys(s.values || {}).forEach(function (k) { o[k] = mv(k, s.values[k]); }); return Object.assign({}, s, { values: o }); }),
						history: (d0.history || []).map(function (h) { return Object.assign({}, h, { old: mv(h.col, h.old), new: mv(h.col, h.new) }); }),
						requests: d0.requests || [], masterId: rec.id },
					order = (oR.getProperty("/repoColumns/" + a.repo) || []).map(function (c) { return c.col; }),
					srcName = function (s) { var x = (that.data().getProperty("/sources") || {})[s]; return x ? x.name : s; },
					L = Links.add(Journey.lineage(Live.domainOfRepo(a.repo), d, that.data().getProperty("/repos/" + a.repo + "/flows"), order.length ? order : d.prov.map(function (p) { return p.col; }),
						srcName, rec.ruleVersion), got[0], srcName),
					lin = that.byId("glLineage"), vals = Journey.values(d),
					home = L.nodes.filter(function (n) { return n.home; })[0], sel = (q.col || "").split("."),
					cols = (oR.getProperty("/repoColumns/" + a.repo) || []).reduce(function (m, c) { m[c.col] = that.lang() === "ar" ? c.ar : c.en; return m; }, {});
				vm.setProperty("/gl", { name: rec.name, title: that.text("gl.title", [rec.name, rec.id]),
					col: sel.length === 2 && sel[0] === home.key ? sel[1] : L.first,
					cols: home.cols.map(function (c) { return { key: c[0], text: (cols[c[0]] || c[0]) + " · " + c[0], value: (vals[home.key] || {})[c[0]] || "" }; }) });
				lin.setNodes(L.nodes); lin.setEdges(L.edges); lin.setTexts(Lin.texts(that)); lin.setValues(vals);
				lin.setUpLevels(3); lin.setDownLevels(0);
				that._journey(rec, d, L, vals[home.key] || {}, cols);
				lin.setSelected(sel.length === 2 ? { node: sel[0], col: sel[1] } : { node: home.key, col: vm.getProperty("/gl/col") });
				lin.resetView();
			});
		},
		/* the journey's steps; the page opens on today (no step picked) */
		_journey: function (rec, d, L, now, cols) {
			var that = this, made = rec._api && rec._api.createdAt ? String(rec._api.createdAt).replace("T", " ").slice(0, 16) : (rec.since || "");
			this._stop();
			this._steps = JP.steps(d, L, { text: this.text.bind(this), created: made, col: function (c) { return cols[c] || c; },
				srcName: function (s) { var x = (that.data().getProperty("/sources") || {})[s]; return x ? x.name : s; },
				crStatus: function (st) { return that.label("go.crs.", String(st || "").replace(/\s+/g, "").toLowerCase()); } });
			this._steps.forEach(function (s) { s.shown = Links.shown(s.shown, L); });
			this._now = now; this._hist = d.history;
			this.byId("glLineage").setPlay(null);
			this.viewModel().setProperty("/gl/jp", { n: this._steps.length, max: Math.max(0, this._steps.length - 1), i: this._steps.length - 1, on: false, playing: false });
		},
		_go: function (i) {
			var s = (this._steps || [])[i], vm = this.viewModel();
			if (!s) { return; }
			vm.setProperty("/gl/jp/i", i); vm.setProperty("/gl/jp/on", true);
			vm.setProperty("/gl/jp/step", { at: s.at, title: s.title, desc: s.desc, icon: s.icon, state: s.state, pos: this.text("jp.pos", [i + 1, this._steps.length]) });
			this.byId("glLineage").setPlay({ shown: s.shown, lit: s.lit, flow: s.flow, values: JP.valuesAt(this._now, this._hist, s.at), changed: s.changed || null });
		},
		_stop: function () { clearInterval(this._timer); this._timer = null; this.viewModel().setProperty("/gl/jp/playing", false); },
		onJpPlay: function () {
			var that = this, vm = this.viewModel();
			if (this._timer) { this._stop(); return; }
			var i = vm.getProperty("/gl/jp/on") && vm.getProperty("/gl/jp/i") < this._steps.length - 1 ? vm.getProperty("/gl/jp/i") + 1 : 0;
			this._go(i);
			vm.setProperty("/gl/jp/playing", true);
			this._timer = setInterval(function () {
				var k = vm.getProperty("/gl/jp/i") + 1;
				if (k >= that._steps.length) { that._stop(); return; }
				that._go(k);
			}, 2400);
		},
		onJpPrev: function () { this._stop(); this._go(Math.max(0, (this.viewModel().getProperty("/gl/jp/on") ? this.viewModel().getProperty("/gl/jp/i") : this._steps.length) - 1)); },
		onJpNext: function () { this._stop(); var vm = this.viewModel(); this._go(vm.getProperty("/gl/jp/on") ? Math.min(this._steps.length - 1, vm.getProperty("/gl/jp/i") + 1) : 0); },
		onJpSlide: function (e) { this._stop(); this._go(e.getParameter("value")); },
		onJpNow: function () {
			this._stop();
			var vm = this.viewModel();
			vm.setProperty("/gl/jp/on", false); vm.setProperty("/gl/jp/i", Math.max(0, (this._steps || []).length - 1));
			this.byId("glLineage").setPlay(null);
		},
		onCol: function () {
			var lin = this.byId("glLineage"), home = lin.getNodes().filter(function (n) { return n.home; })[0];
			lin.setSelected({ node: home.key, col: this.viewModel().getProperty("/gl/col") });
		},
		onSelect: function (oEvent) {
			var n = oEvent.getParameter("node"), home = this.byId("glLineage").getNodes().filter(function (x) { return x.home; })[0];
			if (n === home.key) { this.viewModel().setProperty("/gl/col", oEvent.getParameter("col")); }
		},
		onNode: function (oEvent) {
			// a golden record merged into this one opens; any other card says what it is
			var n = this.byId("glLineage").getNodes().filter(function (x) { return x.key === oEvent.getParameter("node"); })[0];
			if (n && n.gone) { this.router().navTo("goldenRecord", { repo: this._repo, id: n.gone }); return; }
			MessageToast.show(this.text("go.t.node", [oEvent.getParameter("node")]));
		},
		onList: function () { this.router().navTo("goldenRecords", { repo: this._repo }); },
		onRecord: function () { this.router().navTo("goldenRecord", { repo: this._repo, id: this._id }); }
	});
});
