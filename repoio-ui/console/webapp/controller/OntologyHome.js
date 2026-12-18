/* Ontology: the home view ("Domains", openspec/changes/ontology-workspaces) — the governed domains around the
   ontology core, and the summary panel (figures, details per domain, the review queue, admin). Every figure is the
   platform's own (util/live: golden records, repositories, sources; the ontology's concepts and relationship types).
   Mixed into Ontology.controller.js (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define([], function () {
	"use strict";

	var compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
		whole = new Intl.NumberFormat("en-US");

	return {
		_homeInit: function () {
			var that = this, m = this.viewModel(), ar = this.lang() === "ar",
				ds = (this.data().getProperty("/domains") || []).map(function (d) {
					var live = (d.statusCounts || {}).deployed > 0, repos = d.repoNames || [];
					return { key: d.key, name: ar ? d.name : d.en, nameEn: d.en, color: d.color, icon: d.icon, golden: d.golden || 0, live: live,
						count: that.text("onto.home.golden", [compact.format(d.golden || 0)]),
						sub: that.text("onto.home.sub", [repos.length, d.sourceCount || 0]),
						quality: d.quality, qualityText: d.quality === null || d.quality === undefined ? "—" : d.quality + "%", qualityState: d.qualityState || "None",
						moons: repos.map(function (r) { return { name: r.name, live: r.healthKey !== "draft" }; }),
						repos: repos.map(function (r) { return { id: r.id, name: r.name, golden: whole.format(r.golden || 0), state: r.healthState || "None", health: r.healthKey ? that.text("onto.home.h." + r.healthKey) : "" }; }) };
				}),
				total = ds.reduce(function (a, d) { return a + d.golden; }, 0),
				repos = ds.reduce(function (a, d) { return a + d.repos.length; }, 0),
				sources = Object.keys(this.data().getProperty("/sources") || {}).length,
				o = this._o || { concepts: [], relations: [], versions: [] },
				ver = (o.versions[0] || {}).key;
			m.setProperty("/onto/home", {
				query: "", sel: "", tab: "details",
				core: { title: this.text("onto.home.core"), sub: ver && ver !== "—" ? "v" + ver : this.text("onto.home.noVersion") },
				domains: ds.slice().sort(function (a, b) { return b.golden - a.golden; }),
				orbit: ds,
				kpi: {
					golden: compact.format(total), goldenFull: whole.format(total),
					live: ds.filter(function (d) { return d.live; }).length, all: ds.length,
					repos: repos, sources: sources,
					concepts: o.concepts.length, relations: o.relations.length,
					reposLbl: this.text("onto.home.kRepos", [sources]), conceptsLbl: this.text("onto.home.kConcepts", [o.relations.length])
				},
				queue: o.versions.filter(function (v) { return v.state === "review"; }).map(function (v) {
					return { title: that.text("onto.home.queueVersion", [v.key]), by: v.by || "", date: v.date || "" };
				}),
				domain: null
			});
		},

		onHomeSelect: function (e) {
			var key = e.getParameter ? (e.getParameter("key") || (e.getParameter("listItem") && e.getParameter("listItem").data("key"))) : e;
			var m = this.viewModel(), d = (m.getProperty("/onto/home/orbit") || []).filter(function (x) { return x.key === key; })[0] || null;
			m.setProperty("/onto/home/sel", d ? key : "");
			m.setProperty("/onto/home/domain", d);
			m.setProperty("/onto/home/tab", "details");
		},
		onHomeClear: function () { this.onHomeSelect(""); },
		onHomeFilter: function (e) { this.viewModel().setProperty("/onto/home/query", e.getParameter("newValue") || ""); },
		onHomeZoomIn: function () { this.byId("orbit").zoom(1.2); },
		onHomeZoomOut: function () { this.byId("orbit").zoom(1 / 1.2); },
		onHomeFit: function () { this.byId("orbit").fit(); },
		// from a domain to its concept on the graph
		onHomeGraph: function () {
			var d = this.viewModel().getProperty("/onto/home/domain");
			this._setMode("schema");
			if (d) {
				var id = d.nameEn, g = this.byId("graph");
				setTimeout(function () { if (g.selectElement) { g.selectElement(id); } }, 300);
			}
		},
		onHomeRepo: function (e) {
			var id = e.getSource().getBindingContext("view").getProperty("id");
			this.router().navTo("goldenRecords", { repo: id });
		}
	};
});
