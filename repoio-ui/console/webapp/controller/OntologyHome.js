/* Ontology: the one screen (openspec/changes/ontology-helicopter-view) — a domain from above, one dot per golden record,
   governorate then city, coloured by quality, pins on shared mobiles. The places and their counts come from the
   domain summary (no record read); opening a city reads its records (one page), the search finds a record and flies
   to it. The side panel: the domain's figures and places, or what was picked. Mixed into Ontology.controller.js
   (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define(["repoio/console/util/goldenMap"], function (GM) {
	"use strict";

	var compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
		whole = new Intl.NumberFormat("en-US"), SEP = "\u001f";

	function pct(v) { return v === null || v === undefined ? "—" : Math.round(v) + "%"; }

	return {
		_homeInit: function () {
			var that = this, m = this.viewModel(), ar = this.lang() === "ar",
				doms = (this.data().getProperty("/domains") || []).filter(function (d) { return (d.repoNames || []).length; }),
				o = this._o || { concepts: [], relations: [], versions: [] }, ver = (o.versions[0] || {}).key;
			m.setProperty("/onto/home", {
				domain: (doms[0] || {}).key || "customer",
				domains: doms.map(function (d) { return { key: d.key, text: ar ? d.name : d.en, repo: (d.repoNames[0] || {}).id }; }),
				core: { sub: ver && ver !== "—" ? "v" + ver : this.text("onto.home.noVersion") },
				busy: false, sel: "", opened: null, detail: null, tab: "details", results: [],
				map: {}, kpi: {}, ranked: [], queue: o.versions.filter(function (v) { return v.state === "review"; }).map(function (v) {
					return { title: that.text("onto.home.queueVersion", [v.key]), by: v.by || "", date: v.date || "" };
				})
			});
			var T = this.text.bind(this);
			this.byId("river").setTexts({ gov: T("heli.gov"), city: T("heli.city"), record: T("onto.home.hRecord"), records: T("onto.home.fGolden"),
				avg: T("onto.home.quality"), low: T("heli.low"), shared: T("heli.shared"), sharedWith: T("heli.sharedWith"), id: T("onto.home.fId"),
				quality: T("heli.quality") });
			this._heliLoad();
		},

		/* the domain's places from its summary */
		_heliLoad: function () {
			var that = this, m = this.viewModel(), d = m.getProperty("/onto/home/domain"), seq = this._mapSeq = (this._mapSeq || 0) + 1;
			m.setProperty("/onto/home/busy", true);
			GM.map(d).then(function (r) {
				if (seq !== that._mapSeq) { return; }
				that._map = r;
				var top = (r.places || []).filter(function (p) { return p.level === 1; }),
					sum = function (k) { return top.reduce(function (a, p) { return a + (p[k] || 0); }, 0); },
					groups = {};
				Object.keys(r.shared || {}).forEach(function (id) { groups[r.shared[id][0]] = true; });
				m.setProperty("/onto/home/map", { places: r.places || [], labels: {} });
				m.setProperty("/onto/home/kpi", { records: compact.format(sum("records")), recordsFull: whole.format(sum("records")),
					low: compact.format(sum("low")), places: top.length, shared: compact.format(sum("shared")),
					sharedLbl: that.text("heli.kShared", [whole.format(Object.keys(groups).length)]),
					placesLbl: that.text(r.levels && r.levels.length ? "heli.kPlaces" : "heli.kNoPlaces") });
				m.setProperty("/onto/home/ranked", top.slice().sort(function (a, b) { return b.records - a.records; }).map(function (p) {
					return { id: "g:" + p.key, title: p.key || "—", info: compact.format(p.records), icon: "sap-icon://map-2",
						desc: that.text("heli.rankDesc", [pct(p.avgQuality), whole.format(p.low), whole.format(p.shared)]) };
				}));
			}, function () {
				if (seq === that._mapSeq) { m.setProperty("/onto/home/map", { places: [], labels: {} }); }
			}).then(function () { if (seq === that._mapSeq) { m.setProperty("/onto/home/busy", false); } });
		},
		onHomeDomain: function () {
			var m = this.viewModel();
			m.setProperty("/onto/home/opened", null); m.setProperty("/onto/home/sel", ""); m.setProperty("/onto/home/detail", null);
			m.setProperty("/onto/home/results", []);
			this._heliLoad();
		},

		/* a place or record picked on the map, the ranked list or the search results */
		onHomeSelect: function (e) {
			var id = typeof e === "string" ? e : e.getParameter("key"), m = this.viewModel(), heli = this.byId("river");
			if (!id) { m.setProperty("/onto/home/sel", ""); m.setProperty("/onto/home/detail", null); return; }
			var kind = id.charAt(0), key = id.slice(2);
			m.setProperty("/onto/home/sel", id);
			m.setProperty("/onto/home/tab", "details");
			if (kind === "g") { heli.flyToPlace(key); m.setProperty("/onto/home/detail", this._placeDetail(1, key)); return; }
			if (kind === "p") {
				var i = key.indexOf(SEP), gov = key.slice(0, i), city = key.slice(i + 1), two = ((this._map || {}).levels || []).length > 1;
				heli.flyToPlace(gov, two ? city : null);
				m.setProperty("/onto/home/detail", this._placeDetail(two ? 2 : 1, two ? gov + SEP + city : gov));
				this._heliOpen(gov, two ? city : null);
				return;
			}
			if (kind === "r") { heli.flyToRecord(key); m.setProperty("/onto/home/detail", this._recordDetail(key)); }
		},
		onHomeItem: function (e) { this.onHomeSelect(e.getSource().getBindingContext("view").getProperty("id")); },
		onHomeClear: function () { this.onHomeSelect(""); },

		/* a city's records: one page from the list filtered on the place (a read the user starts, rule 17) */
		_heliOpen: function (gov, city) {
			var that = this, m = this.viewModel(), d = m.getProperty("/onto/home/domain"), levels = (this._map || {}).levels || [],
				O = m.getProperty("/onto/home/opened");
			if (O && O.gov === gov && O.city === city) { return Promise.resolve(O); }
			if (!levels.length) { return Promise.resolve(null); }
			var seq = this._openSeq = (this._openSeq || 0) + 1, shared = (this._map || {}).shared || {};
			m.setProperty("/onto/home/busy", true);
			return GM.records(d, levels, city === null ? [gov] : [gov, city]).then(function (res) {
				if (seq !== that._openSeq) { return null; }
				var o = { gov: gov, city: city, total: res.total, records: (res.rows || []).map(function (r) {
					return { id: r.id, name: r.name, quality: r.quality, shared: shared[r.id] || null };
				}) };
				that._rows = {};
				(res.rows || []).forEach(function (r) { that._rows[r.id] = r; });
				m.setProperty("/onto/home/opened", o);
				var det = m.getProperty("/onto/home/detail");
				if (det && det.level) {
					m.setProperty("/onto/home/detail/listTitle", that.text("heli.shownOf", [whole.format(o.records.length), whole.format(res.total)]));
					m.setProperty("/onto/home/detail/items", o.records.slice(0, 50).map(function (r) {
						return { id: "r:" + r.id, title: r.name, info: r.id, icon: r.shared ? "sap-icon://map" : "sap-icon://customer" };
					}));
				}
				return o;
			}, function () { return null; }).then(function (o) { if (seq === that._openSeq) { m.setProperty("/onto/home/busy", false); } return o; });
		},

		_placeDetail: function (level, key) {
			var p = ((this._map || {}).places || []).filter(function (x) { return x.level === level && (level === 1 ? x.key : x.parent + SEP + x.key) === key; })[0];
			if (!p) { return null; }
			var T = this.text.bind(this);
			return { level: level, kind: T(level === 1 ? "heli.gov" : "heli.city") + (p.parent ? " · " + p.parent : ""), title: p.key || "—", icon: "sap-icon://map-2",
				facts: [{ label: T("onto.home.fGolden"), value: whole.format(p.records), state: "None" }, { label: T("onto.home.quality"), value: pct(p.avgQuality), state: "None" },
					{ label: T("heli.low"), value: whole.format(p.low), state: p.low ? "Error" : "None" }, { label: T("heli.shared"), value: whole.format(p.shared), state: p.shared ? "Warning" : "None" }],
				action: "", listTitle: "", items: [] };
		},
		_recordDetail: function (id) {
			var r = (this._rows || {})[id] || (this._found || {})[id], s = ((this._map || {}).shared || {})[id], T = this.text.bind(this);
			if (!r) { return null; }
			return { kind: T("onto.home.hRecord"), title: r.name + " · " + r.id, icon: "sap-icon://customer", recId: r.id,
				facts: [{ label: T("onto.home.quality"), value: r.quality === null || r.quality === undefined ? "—" : r.quality + "%", state: "None" },
					{ label: T("onto.home.fStatus"), value: r.lifecycle || "—", state: "None" },
					{ label: T("heli.sharedWith"), value: s ? String(s[1] - 1) : "0", state: s ? "Warning" : "None" }],
				action: T("onto.home.toRecord"), listTitle: "", items: [] };
		},
		onHomeAction: function () {
			var m = this.viewModel(), det = m.getProperty("/onto/home/detail") || {}, d = m.getProperty("/onto/home/domain"),
				repo = ((m.getProperty("/onto/home/domains") || []).filter(function (x) { return x.key === d; })[0] || {}).repo;
			if (det.recId && repo) { this.router().navTo("goldenRecord", { repo: repo, id: det.recId }); }
		},

		/* the search: the list's search; a result opens its place and flies to it */
		onHomeSearch: function (e) {
			var that = this, m = this.viewModel(), q = (e.getParameter("query") || "").trim(), d = m.getProperty("/onto/home/domain");
			if (!q) { m.setProperty("/onto/home/results", []); return; }
			m.setProperty("/onto/home/busy", true);
			GM.search(d, q).then(function (res) {
				var levels = (that._map || {}).levels || [];
				that._found = {};
				m.setProperty("/onto/home/results", (res.rows || []).map(function (r) {
					that._found[r.id] = r;
					var place = levels.map(function (l) { return r[l.field]; }).filter(function (v) { return v !== undefined && v !== null && v !== ""; });
					return { id: r.id, title: r.name, info: r.id, desc: place.join(" · "), icon: "sap-icon://customer" };
				}));
				m.setProperty("/onto/home/tab", "details");
			}, function () { m.setProperty("/onto/home/results", []); }).then(function () { m.setProperty("/onto/home/busy", false); });
		},
		onHomeFound: function (e) {
			var that = this, id = e.getSource().getBindingContext("view").getProperty("id"), r = (this._found || {})[id], levels = (this._map || {}).levels || [],
				m = this.viewModel(), heli = this.byId("river");
			if (!r) { return; }
			var val = function (l) { var v = l ? r[l.field] : null; return v === undefined || v === null ? "" : String(v); },
				gov = val(levels[0]), city = levels[1] ? val(levels[1]) : null;
			m.setProperty("/onto/home/results", []);
			this._heliOpen(gov, city).then(function () {
				m.setProperty("/onto/home/sel", "r:" + id);
				m.setProperty("/onto/home/detail", that._recordDetail(id));
				heli.flyToPlace(gov, city);
				setTimeout(function () { heli.flyToRecord(id); }, 650);
			});
		},
		onHomeZoomIn: function () { this.byId("river").zoom(1.3); },
		onHomeZoomOut: function () { this.byId("river").zoom(1 / 1.3); },
		onHomeFit: function () { this.byId("river").fit(); }
	};
});
