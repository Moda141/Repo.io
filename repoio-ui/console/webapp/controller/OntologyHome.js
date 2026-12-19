/* Ontology: the one screen (openspec/changes/ontology-workspaces) — one network, each domain a cluster in its colour:
   its repositories and the sources feeding them; a repository opened brings its golden records (one page from the
   server, rule 17), a record opened its source records. A path at the bottom walks back; the side panel shows what
   was opened. Every
   figure is the platform's own (util/live: sources, repositories, golden records; the ontology's concepts and
   relationship types). Mixed into Ontology.controller.js (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define(["repoio/console/util/live"], function (Live) {
	"use strict";

	var compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
		whole = new Intl.NumberFormat("en-US"),
		PAGE = 12,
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
			var srcOf = function (dk) {
					var seen = {};
					repos.forEach(function (r) { if (r.domain === dk) { r.sources.forEach(function (k) { seen[k] = true; }); } });
					return Object.keys(seen).length;
				},
				total = doms.reduce(function (a, d) { return a + d.golden; }, 0),
				sources = Object.keys(used).map(function (k) {
					var s = srcAll[k] || {};
					return { key: k, name: s.name || k, type: s.type || "", icon: SOURCE_ICON[k] || "sap-icon://database", sync: s.sync || "", state: s.state || "None" };
				}),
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
			this._home = { sources: sources, repos: repos, domains: doms, records: [], sourceRecords: [] };
			m.setProperty("/onto/home", {
				query: "", sel: "", focus: "", open: {}, detail: null, core: core, busy: false, tab: "details", path: [], here: this.text("onto.home.hDomains"), up: "",
				legend: doms.map(function (d) { return { name: d.name, color: d.color }; }),
				kpi: {
					golden: compact.format(total), goldenFull: whole.format(total), live: doms.filter(function (d) { return d.live; }).length, all: doms.length,
					repos: repos.length, reposLbl: this.text("onto.home.kRepos", [sources.length]),
					concepts: o.concepts.length, conceptsLbl: this.text("onto.home.kConcepts", [o.relations.length])
				},
				ranked: doms.slice().sort(function (a, b) { return b.golden - a.golden; }).map(function (d) {
					return { id: "d:" + d.key, name: d.name, icon: d.icon, count: compact.format(d.golden),
						sub: that.text("onto.home.sub", [d.repoIds.length, srcOf(d.key)]) };
				}),
				kinds: { s: this.text("onto.home.hSource"), r: this.text("onto.home.hRepo"), d: this.text("onto.home.hDomain"), c: this.text("onto.home.core"),
					g: this.text("onto.home.hRecord"), x: this.text("onto.home.hSourceRecord"),
					dCol: this.text("onto.home.hDomains"), rCol: this.text("onto.home.hRepos"), gCol: this.text("onto.home.fGolden"), xCol: this.text("onto.home.hSourceRecords") },
				river: { sources: sources, repos: repos, domains: doms, core: core, records: [], sourceRecords: [] },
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
				return d && { id: id, kind: T("onto.home.hDomain"), title: d.name, icon: d.icon, color: d.color, action: "", actionIcon: "",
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
					listTitle: this._openRepo === key && H.records.length ? T("onto.home.recordsShown", [H.records.length, whole.format(H.recordsTotal || 0)]) : T("onto.home.hSources"),
					items: this._openRepo === key && H.records.length
						? H.records.map(function (g) { return { id: "g:" + g.key, title: g.name, info: g.key, icon: "sap-icon://customer" }; })
						: r.sources.map(function (k) { var s = src(k); return { id: "s:" + k, title: s.name, info: s.sync || "—", icon: s.icon }; }) };
			}
			if (kind === "g") {
				var g = find(H.records), xs = H.sourceRecords.filter(function (x) { return x.record === key; });
				return g && { id: id, kind: T("onto.home.hRecord") + " · " + dom(g.domain).name, title: g.name + " · " + g.key, icon: "sap-icon://customer", color: dom(g.domain).color,
					action: T("onto.home.toRecord"), actionIcon: "sap-icon://detail-view",
					facts: [{ label: T("onto.home.quality"), value: g.quality === null || g.quality === undefined ? "—" : g.quality + "%", state: "None" },
						{ label: T("onto.home.fStatus"), value: g.status || "—", state: "None" }, { label: T("onto.home.fChanged"), value: g.changed || "—", state: "None" }],
					listTitle: T("onto.home.hSourceRecords"), items: xs.map(function (x) { return { id: "x:" + x.key, title: x.name, info: src(x.source).name, icon: src(x.source).icon }; }) };
			}
			if (kind === "x") {
				var x = find(H.sourceRecords);
				return x && { id: id, kind: T("onto.home.hSourceRecord"), title: x.name, icon: src(x.source).icon, color: "", action: "", actionIcon: "",
					facts: [{ label: T("onto.home.hSource"), value: src(x.source).name, state: "None" }, { label: T("onto.home.hRecord"), value: x.record, state: "None" }],
					listTitle: "", items: [] };
			}
			var s = find(H.sources), fed = H.repos.filter(function (x) { return x.sources.indexOf(key) > -1; });
			return s && { id: id, kind: T("onto.home.hSource") + (s.type ? " · " + s.type : ""), title: s.name, icon: s.icon, color: "", action: "", actionIcon: "",
				facts: [{ label: T("onto.home.fSync"), value: s.sync || "—", state: s.state }, { label: T("onto.home.fFeeds"), value: String(fed.length), state: "None" }],
				listTitle: T("onto.home.hRepos"), items: fed.map(function (x) { return { id: "r:" + x.key, title: x.name, info: dom(x.domain).name, icon: "sap-icon://database" }; }) };
		},

		/* the walk: opening a node opens its column (a domain's repositories, a repository's golden records, a record's
		   source records); the side panel shows what was opened */
		onHomeSelect: function (e) {
			var id = typeof e === "string" ? e : e.getParameter("key"), m = this.viewModel(), H = this._home, kind = id ? id.charAt(0) : "", key = id ? id.slice(2) : "",
				open = Object.assign({}, m.getProperty("/onto/home/open") || {});
			if (!id || kind === "c") {
				this._homeTrim(null, null); this._homeOpen({}); m.setProperty("/onto/home/sel", ""); m.setProperty("/onto/home/detail", null);
				m.setProperty("/onto/home/focus", ""); this.byId("river").fit();
				return;
			}
			if (kind === "m") { if (open.r) { this.router().navTo("goldenRecords", { repo: open.r }); } return; }
			if (kind === "d") { if (open.d !== key) { this._homeTrim(null, null); } open = { d: key }; }
			if (kind === "s") { this._homeTrim(null, null); open = {}; }
			if (kind === "r") {
				var r = H.repos.filter(function (x) { return x.key === key; })[0];
				open = { d: r && r.domain, r: key };
				if (this._openRepo !== key) { this._homeRecords(key); } else { this._homeTrim(key, null); }
			}
			if (kind === "g") { open.g = key; if (this._openRecord !== key) { this._homeSourceRecords(key); } }
			this._homeOpen(open);
			m.setProperty("/onto/home/sel", id);
			m.setProperty("/onto/home/focus", id);
			m.setProperty("/onto/home/detail", this._homeDetail(id));
			m.setProperty("/onto/home/tab", "details");
		},
		_homeOpen: function (open) { this.viewModel().setProperty("/onto/home/open", open); this._homePath(open); },
		/* the path at the bottom: Domains › domain › repository › record; each step opens that level again */
		_homePath: function (open) {
			var H = this._home, T = this.text.bind(this), path = [{ id: "c:core", text: T("onto.home.hDomains") }],
				name = function (list, k) { var x = list.filter(function (y) { return y.key === k; })[0]; return x ? x.name : k; };
			if (open.d) { path.push({ id: "d:" + open.d, text: name(H.domains, open.d) }); }
			if (open.r) { path.push({ id: "r:" + open.r, text: name(H.repos, open.r) }); }
			if (open.g) { path.push({ id: "g:" + open.g, text: name(H.records, open.g) }); }
			var here = path.pop();
			this.viewModel().setProperty("/onto/home/path", path);
			this.viewModel().setProperty("/onto/home/here", here.text);
			this.viewModel().setProperty("/onto/home/up", path.length ? path[path.length - 1].id : "");
		},
		onHomeCrumb: function (e) { this.onHomeSelect(e.getSource().getBindingContext("view").getProperty("id")); },
		onHomeUp: function () { this.onHomeSelect(this.viewModel().getProperty("/onto/home/up") || ""); },
		onHomeZoomIn: function () { this.byId("river").zoom(1.2); },
		onHomeZoomOut: function () { this.byId("river").zoom(1 / 1.2); },
		onHomeFit: function () { this.byId("river").fit(); },
		onHomeClear: function () { this.onHomeSelect(""); },
		onHomeItem: function (e) { this.onHomeSelect(e.getSource().getBindingContext("view").getProperty("id")); },
		/* drop what is open below a repository or a record (one opened repository and record at a time) */
		_homeTrim: function (repo, record) {
			var H = this._home;
			if (!repo) { H.records = []; H.recordsTotal = 0; this._openRepo = null; }
			if (!record) { H.sourceRecords = []; this._openRecord = null; }
			this._homeRiver();
		},
		_homeRiver: function () {
			var m = this.viewModel(), r = m.getProperty("/onto/home/river"), H = this._home, more = (H.recordsTotal || 0) - H.records.length;
			m.setProperty("/onto/home/river", Object.assign({}, r, { records: H.records.slice(), sourceRecords: H.sourceRecords.slice(),
				more: { count: more, text: this.text("onto.home.more", [whole.format(Math.max(more, 0))]) } }));
		},
		/* one page of the repository's golden records from the server (rule 17: never the whole table) */
		_homeRecords: function (repo) {
			var that = this, m = this.viewModel(), H = this._home, r = H.repos.filter(function (x) { return x.key === repo; })[0];
			if (!r) { return; }
			this._openRepo = repo; this._openRecord = null;
			H.records = []; H.sourceRecords = [];
			this._homeRiver();
			m.setProperty("/onto/home/busy", true);
			var seq = this._recSeq = (this._recSeq || 0) + 1;
			Live.goldenPage(r.domain, { offset: 0, limit: PAGE, tab: "all" }).then(function (res) {
				if (seq !== that._recSeq) { return; }
				H.records = (res.rows || []).map(function (g) {
					return { key: g.id, name: g.name, repo: repo, domain: r.domain, quality: g.quality, status: g.lifecycle, changed: g.changed, sourceKeys: g.sourceKeys || [],
						card: [{ label: that.text("onto.home.fId"), value: g.id }, { label: that.text("onto.home.quality"), value: g.quality === null || g.quality === undefined ? "—" : g.quality + "%" },
							{ label: that.text("onto.home.hSourceRecords"), value: String((g.sourceKeys || []).length) }] };
				});
				H.recordsTotal = res.total || 0;
				that._homeRiver();
				var sel = m.getProperty("/onto/home/sel");
				if (sel === "r:" + repo) { m.setProperty("/onto/home/detail", that._homeDetail(sel)); }
			}, function () { if (seq === that._recSeq) { that.toastError ? that.toastError() : null; } }).then(function () {
				if (seq === that._recSeq) { m.setProperty("/onto/home/busy", false); }
			});
		},
		/* a record's source records: already in its row (sourceKeys), no extra read */
		_homeSourceRecords: function (id) {
			var T = this.text.bind(this), H = this._home, g = H.records.filter(function (x) { return x.key === id; })[0];
			if (!g) { return; }
			this._openRecord = id;
			H.sourceRecords = g.sourceKeys.map(function (k) {
				var i = k.indexOf(":"), src = i > 0 ? k.slice(0, i) : k, sid = i > 0 ? k.slice(i + 1) : k;
				var sys = (H.sources.filter(function (x) { return x.key === src; })[0] || {}).name || src;
				return { key: k, name: sid, record: id, source: src, system: sys, icon: SOURCE_ICON[src] || "sap-icon://database",
					card: [{ label: "ID", value: sid }, { label: T("onto.home.hSource"), value: sys }] };
			});
			this._homeRiver();
		},
		onHomeFilter: function (e) { this.viewModel().setProperty("/onto/home/query", e.getParameter("newValue") || ""); },
		// a repository → its golden records list; a record → its page
		onHomeAction: function () {
			var det = this.viewModel().getProperty("/onto/home/detail") || {}, key = (det.id || "").slice(2), kind = (det.id || "").charAt(0);
			if (kind === "r") { this.router().navTo("goldenRecords", { repo: key }); return; }
			if (kind === "g") {
				var g = this._home.records.filter(function (x) { return x.key === key; })[0];
				if (g) { this.router().navTo("goldenRecord", { repo: g.repo, id: g.key }); }
			}
		}
	};
});
