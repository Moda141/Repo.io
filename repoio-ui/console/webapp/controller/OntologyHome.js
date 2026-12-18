/* Ontology: the home view ("Overview", openspec/changes/ontology-workspaces) — Repo.io as one network: the ontology,
   the domains around it, their repositories and the source systems feeding them; the figures over it, a card on
   hover and the picked node in a drawer. Every
   figure is the platform's own (util/live: sources, repositories, golden records; the ontology's concepts and
   relationship types). Mixed into Ontology.controller.js (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define([], function () {
	"use strict";

	var compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
		whole = new Intl.NumberFormat("en-US"),
		SOURCE_ICON = { c4c: "sap-icon://cloud", excel: "sap-icon://excel-attachment", steward: "sap-icon://request", erp: "sap-icon://factory", s4: "sap-icon://factory" };

	return {
		_homeInit: function () {
			var that = this, m = this.viewModel(), ar = this.lang() === "ar", D = this.data(),
				reposById = D.getProperty("/repos") || {}, srcAll = D.getProperty("/sources") || {},
				doms = (D.getProperty("/domains") || []).map(function (d) {
					return { key: d.key, name: ar ? d.name : d.en, nameEn: d.en, color: d.color, icon: d.icon, golden: d.golden || 0,
						live: (d.statusCounts || {}).deployed > 0, count: that.text("onto.home.golden", [compact.format(d.golden || 0)]),
						quality: d.quality, qualityState: d.qualityState || "None", repoIds: (d.repoNames || []).map(function (r) { return r.id; }) };
				}),
				repos = [], used = {};
			doms.forEach(function (d) {
				d.repoIds.forEach(function (id) {
					var r = reposById[id] || {};
					(r.sourceIds || []).forEach(function (s) { used[s] = true; });
					repos.push({ key: id, name: r.name || id, golden: r.golden || 0, count: that.text("onto.home.golden", [compact.format(r.golden || 0)]),
						domain: d.key, live: r.healthKey !== "draft", healthKey: r.healthKey, healthState: r.healthState || "None", sources: (r.sourceIds || []).slice() });
				});
			});
			var sources = Object.keys(used).map(function (k) {
					var s = srcAll[k] || {};
					return { key: k, name: s.name || k, type: s.type || "", icon: SOURCE_ICON[k] || "sap-icon://database", sync: s.sync || "", state: s.state || "None" };
				}),
				total = doms.reduce(function (a, d) { return a + d.golden; }, 0),
				o = this._o || { concepts: [], relations: [], versions: [] },
				ver = (o.versions[0] || {}).key,
				core = { title: this.text("onto.home.core"), sub: ver && ver !== "—" ? "v" + ver : this.text("onto.home.noVersion") };
			// the hover card's rows, in the page's words
			doms.forEach(function (d) {
				d.card = [{ label: that.text("onto.home.fGolden"), value: whole.format(d.golden) },
					{ label: that.text("onto.home.hRepos"), value: String(d.repoIds.length) },
					{ label: that.text("onto.home.quality"), value: d.quality === null || d.quality === undefined ? "—" : d.quality + "%" }];
			});
			repos.forEach(function (r) {
				r.card = [{ label: that.text("onto.home.fGolden"), value: whole.format(r.golden) },
					{ label: that.text("onto.home.fHealth"), value: r.healthKey ? that.text("onto.home.h." + r.healthKey) : "—" },
					{ label: that.text("onto.home.hSources"), value: String(r.sources.length) }];
			});
			sources.forEach(function (s) {
				s.card = [{ label: that.text("onto.home.fSync"), value: s.sync || "—" },
					{ label: that.text("onto.home.fFeeds"), value: String(repos.filter(function (r) { return r.sources.indexOf(s.key) > -1; }).length) }];
			});
			this._home = { sources: sources, repos: repos, domains: doms };
			m.setProperty("/onto/home", {
				query: "", sel: "", detail: null, core: core,
				kinds: { s: this.text("onto.home.hSource"), r: this.text("onto.home.hRepo"), d: this.text("onto.home.hDomain"), c: this.text("onto.home.core") },
				legend: doms.map(function (d) { return { name: d.name, color: d.color }; }),
				river: { sources: sources, repos: repos, domains: doms, core: core },
				kpi: {
					sources: sources.length, repos: repos.length, live: doms.filter(function (d) { return d.live; }).length, all: doms.length,
					goldenLbl: this.text("onto.home.hReposSub", [compact.format(total)]),
					concepts: o.concepts.length, conceptsLbl: this.text("onto.home.kConcepts", [o.relations.length])
				},
				queue: o.versions.filter(function (v) { return v.state === "review"; }).map(function (v) {
					return { title: that.text("onto.home.queueVersion", [v.key]), by: v.by || "", date: v.date || "" };
				})
			});
		},

		/* the drawer: what the picked node is, its figures, and what it connects to */
		_homeDetail: function (id) {
			var H = this._home, T = this.text.bind(this), kind = id.charAt(0), key = id.slice(2),
				find = function (list) { return list.filter(function (x) { return x.key === key; })[0]; },
				dom = function (k) { return H.domains.filter(function (d) { return d.key === k; })[0] || {}; },
				src = function (k) { return H.sources.filter(function (s) { return s.key === k; })[0] || { name: k, icon: "sap-icon://database" }; };
			if (kind === "d") {
				var d = find(H.domains), rs = H.repos.filter(function (r) { return r.domain === key; });
				return d && { id: id, kind: T("onto.home.hDomain"), title: d.name, icon: d.icon, color: d.color, action: T("onto.home.toGraph"), actionIcon: "sap-icon://tree",
					facts: [{ label: T("onto.home.fGolden"), value: whole.format(d.golden), state: "None" },
						{ label: T("onto.home.quality"), value: d.quality === null || d.quality === undefined ? "—" : d.quality + "%", state: d.qualityState },
						{ label: T("onto.home.fModel"), value: T(d.live ? "onto.home.legLive" : "onto.home.legDraft"), state: d.live ? "Success" : "None" }],
					listTitle: T("onto.home.hRepos"), items: rs.map(function (r) { return { id: "r:" + r.key, title: r.name, info: compact.format(r.golden), icon: "sap-icon://database" }; }) };
			}
			if (kind === "r") {
				var r = find(H.repos);
				return r && { id: id, kind: T("onto.home.hRepo") + " · " + dom(r.domain).name, title: r.name, icon: "sap-icon://database", color: dom(r.domain).color,
					action: T("onto.home.toRecords"), actionIcon: "sap-icon://table-view",
					facts: [{ label: T("onto.home.fGolden"), value: whole.format(r.golden), state: "None" },
						{ label: T("onto.home.fHealth"), value: r.healthKey ? T("onto.home.h." + r.healthKey) : "—", state: r.healthState }],
					listTitle: T("onto.home.hSources"), items: r.sources.map(function (k) { var s = src(k); return { id: "s:" + k, title: s.name, info: s.sync || "—", icon: s.icon }; }) };
			}
			var s = find(H.sources), fed = H.repos.filter(function (x) { return x.sources.indexOf(key) > -1; });
			return s && { id: id, kind: T("onto.home.hSource") + (s.type ? " · " + s.type : ""), title: s.name, icon: s.icon, color: "", action: "", actionIcon: "",
				facts: [{ label: T("onto.home.fSync"), value: s.sync || "—", state: s.state }, { label: T("onto.home.fFeeds"), value: String(fed.length), state: "None" }],
				listTitle: T("onto.home.hRepos"), items: fed.map(function (x) { return { id: "r:" + x.key, title: x.name, info: dom(x.domain).name, icon: "sap-icon://database" }; }) };
		},

		onHomeSelect: function (e) {
			var id = typeof e === "string" ? e : e.getParameter("key"), m = this.viewModel(),
				same = m.getProperty("/onto/home/sel") === id, det = id && !same ? this._homeDetail(id) : null;
			m.setProperty("/onto/home/sel", det ? id : "");
			m.setProperty("/onto/home/detail", det);
		},
		onHomeClear: function () { this.onHomeSelect(""); },
		onHomeItem: function (e) {
			var id = e.getSource().getBindingContext("view").getProperty("id");
			this.viewModel().setProperty("/onto/home/sel", "");
			this.onHomeSelect(id);
		},
		onHomeZoomIn: function () { this.byId("river").zoom(1.2); },
		onHomeZoomOut: function () { this.byId("river").zoom(1 / 1.2); },
		onHomeFit: function () { this.byId("river").fit(); },
		onHomeFilter: function (e) { this.viewModel().setProperty("/onto/home/query", e.getParameter("newValue") || ""); },
		onHomeQueue: function (e) { this.byId("homeQueue").openBy(e.getSource()); },
		onHomeAdmin: function (e) { this.byId("homeAdmin").openBy(e.getSource()); },
		// a domain → its concept on the graph; a repository → its golden records
		onHomeAction: function () {
			var det = this.viewModel().getProperty("/onto/home/detail") || {}, key = (det.id || "").slice(2);
			if (det.id && det.id.charAt(0) === "r") { this.router().navTo("goldenRecords", { repo: key }); return; }
			var d = this._home.domains.filter(function (x) { return x.key === key; })[0], g = this.byId("graph");
			this._setMode("schema");
			if (d) { setTimeout(function () { if (g.selectElement) { g.selectElement(d.nameEn); } }, 300); }
		}
	};
});
