/* Ontology: the one screen (openspec/changes/ontology-helicopter-view) — every governed domain from above, one dot per
   golden record, grouped the way the user picks in the side panel (by default a customer's governorate then city),
   coloured by quality, pins on records sharing a value. The groups and counts come from each domain's summary (no
   record read); a regrouping the user asks for is counted on the server; opening a group reads its records (one page);
   the search finds a record in any domain and flies to it. Mixed into Ontology.controller.js (CLAUDE.md rule 18), so
   `this` is the page's controller. */
sap.ui.define(["repoio/console/util/goldenMap", "repoio/console/util/liveFormat", "sap/m/MessageToast"], function (GM, F, MessageToast) {
	"use strict";

	var compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
		whole = new Intl.NumberFormat("en-US"), SEP = "\u001f";

	function pct(v) { return v === null || v === undefined ? "—" : Math.round(v) + "%"; }

	return {
		_homeInit: function () {
			var that = this, m = this.viewModel(), ar = this.lang() === "ar",
				doms = (this.data().getProperty("/domains") || []).filter(function (d) { return (d.repoNames || []).length; }),
				o = this._o || { concepts: [], relations: [], versions: [] }, ver = (o.versions[0] || {}).key;
			this._doms = doms.map(function (d) {
				return { key: d.key, name: ar ? d.name : d.en, repo: (d.repoNames[0] || {}).id, color: F.COLOR[d.key] || "#5D36FF" };
			});
			this._maps = {};
			m.setProperty("/onto/home", {
				core: { sub: ver && ver !== "—" ? "v" + ver : this.text("onto.home.noVersion") },
				busy: false, sel: "", opened: null, detail: null, tab: "details", results: [], group: null,
				map: { domains: [] }, kpi: {}, ranked: [], queue: o.versions.filter(function (v) { return v.state === "review"; }).map(function (v) {
					return { title: that.text("onto.home.queueVersion", [v.key]), by: v.by || "", date: v.date || "" };
				})
			});
			var T = this.text.bind(this);
			this.byId("river").setTexts({ domain: T("heli.domain"), group: T("heli.group"), record: T("onto.home.hRecord"), records: T("onto.home.fGolden"),
				avg: T("onto.home.quality"), low: T("heli.low"), shared: T("heli.shared"), sharedWith: T("heli.sharedWith"), id: T("onto.home.fId"),
				quality: T("heli.quality") });
			this._heliLoad();
		},
		_D: function (key) { return this._doms.filter(function (d) { return d.key === key; })[0]; },
		_label: function (dom, field) {
			var f = ((this._maps[dom] || {}).fields || []).filter(function (x) { return x.field === field; })[0];
			return f ? (this.lang() === "ar" ? f.ar : f.en) : field;
		},

		/* every domain's groups from its summary, side by side (one read each, rule 17) */
		_heliLoad: function () {
			var that = this, m = this.viewModel();
			m.setProperty("/onto/home/busy", true);
			Promise.all(this._doms.map(function (d) {
				return GM.map(d.key).then(function (r) { that._maps[d.key] = r; }, function () { that._maps[d.key] = { places: [], levels: [], shared: {}, fields: [] }; });
			})).then(function () { that._heliDraw(); m.setProperty("/onto/home/busy", false); });
		},
		/* the control's picture and the overview figures from the maps read */
		_heliDraw: function () {
			var that = this, m = this.viewModel(),
				domains = this._doms.map(function (d) {
					var r = that._maps[d.key] || {};
					return { key: d.key, name: d.name, color: d.color, places: r.places || [],
						levels: (r.levels || []).map(function (l) { return { label: that._label(d.key, l.field) }; }) };
				}),
				tot = function (d) { return d.places.filter(function (p) { return p.level === 0; })[0] || { records: 0, low: 0, shared: 0 }; },
				sum = function (k) { return domains.reduce(function (a, d) { return a + (tot(d)[k] || 0); }, 0); };
			m.setProperty("/onto/home/map", { domains: domains });
			m.setProperty("/onto/home/kpi", { records: compact.format(sum("records")), recordsFull: whole.format(sum("records")),
				domains: domains.filter(function (d) { return d.places.length; }).length, low: compact.format(sum("low")), shared: compact.format(sum("shared")) });
			m.setProperty("/onto/home/ranked", domains.slice().sort(function (a, b) { return tot(b).records - tot(a).records; }).map(function (d) {
				var t = tot(d);
				return { id: "d:" + d.key, title: d.name, info: compact.format(t.records), icon: "sap-icon://database",
					desc: d.places.length ? that.text("heli.rankDesc", [pct(t.avgQuality), whole.format(t.low), whole.format(t.shared)]) : that.text("heli.noSummary") };
			}));
		},

		/* a domain, group, sub-group or record picked on the map, a list or the search results */
		onHomeSelect: function (e) {
			var id = typeof e === "string" ? e : e.getParameter("key"), m = this.viewModel(), heli = this.byId("river");
			if (!id) { m.setProperty("/onto/home/sel", ""); m.setProperty("/onto/home/detail", null); m.setProperty("/onto/home/group", null); return; }
			var kind = id.charAt(0), parts = id.slice(2).split(SEP), dom = parts[0], levels = (this._maps[dom] || {}).levels || [];
			m.setProperty("/onto/home/sel", id);
			m.setProperty("/onto/home/tab", "details");
			if (kind === "d") {
				heli.flyToPlace(dom);
				m.setProperty("/onto/home/detail", this._groupDetail(dom, 0, ""));
				this._groupForm(dom);
				if (!levels.length) { this._heliOpen(dom, null, null); }
				return;
			}
			m.setProperty("/onto/home/group", null);
			if (kind === "g") {
				heli.flyToPlace(dom, parts[1]);
				m.setProperty("/onto/home/detail", this._groupDetail(dom, 1, parts[1]));
				if (levels.length === 1) { this._heliOpen(dom, parts[1], null); }
				return;
			}
			if (kind === "p") {
				heli.flyToPlace(dom, parts[1], parts[2]);
				m.setProperty("/onto/home/detail", this._groupDetail(dom, 2, parts[1] + SEP + parts[2]));
				this._heliOpen(dom, parts[1], parts[2]);
				return;
			}
			if (kind === "r") { heli.flyToRecord(dom, parts[1]); m.setProperty("/onto/home/detail", this._recordDetail(dom, parts[1])); }
		},
		onHomeItem: function (e) { this.onHomeSelect(e.getSource().getBindingContext("view").getProperty("id")); },
		onHomeClear: function () { this.onHomeSelect(""); },

		/* a group's records: one page from the list filtered on the group (a read the user starts, rule 17) */
		_heliOpen: function (dom, gov, city) {
			var that = this, m = this.viewModel(), map = this._maps[dom] || {}, levels = map.levels || [], O = m.getProperty("/onto/home/opened");
			if (O && O.domain === dom && O.gov === gov && O.city === city) { return Promise.resolve(O); }
			var seq = this._openSeq = (this._openSeq || 0) + 1, shared = map.shared || {},
				values = gov === null ? [] : city === null ? [gov] : [gov, city];
			m.setProperty("/onto/home/busy", true);
			return GM.records(dom, levels, values).then(function (res) {
				if (seq !== that._openSeq) { return null; }
				var o = { domain: dom, gov: gov, city: city, total: res.total, records: (res.rows || []).map(function (r) {
					return { id: r.id, name: r.name, quality: r.quality, shared: shared[r.id] || null };
				}) };
				that._rows = {};
				(res.rows || []).forEach(function (r) { that._rows[dom + SEP + r.id] = r; });
				m.setProperty("/onto/home/opened", o);
				var det = m.getProperty("/onto/home/detail");
				if (det && det.level !== undefined) {
					m.setProperty("/onto/home/detail/listTitle", that.text("heli.shownOf", [whole.format(o.records.length), whole.format(res.total)]));
					m.setProperty("/onto/home/detail/items", o.records.slice(0, 50).map(function (r) {
						return { id: "r:" + dom + SEP + r.id, title: r.name, info: r.id, icon: r.shared ? "sap-icon://map" : "sap-icon://product" };
					}));
				}
				return o;
			}, function () { return null; }).then(function (o) { if (seq === that._openSeq) { m.setProperty("/onto/home/busy", false); } return o; });
		},

		/* a domain (level 0), group (1) or sub-group (2): its figures, and for a domain or a group the groups under it ranked */
		_groupDetail: function (dom, level, key) {
			var map = this._maps[dom] || {}, D = this._D(dom), T = this.text.bind(this), that = this, P = map.places || [],
				p = P.filter(function (x) { return x.level === level && (level === 2 ? x.parent + SEP + x.key : x.key) === key; })[0];
			if (!p) { return null; }
			var lv = (map.levels || [])[level - 1], kids = P.filter(function (x) { return x.level === level + 1 && (level === 0 || x.parent === key); });
			return { level: level, kind: level === 0 ? T("heli.domain") : (lv ? this._label(dom, lv.field) : T("heli.group")) + " · " + D.name,
				title: level === 0 ? D.name : p.key || "—", icon: level === 0 ? "sap-icon://database" : "sap-icon://group-2",
				facts: [{ label: T("onto.home.fGolden"), value: whole.format(p.records), state: "None" }, { label: T("onto.home.quality"), value: pct(p.avgQuality), state: "None" },
					{ label: T("heli.low"), value: whole.format(p.low), state: p.low ? "Error" : "None" },
					{ label: T("heli.shared"), value: whole.format(p.shared), state: p.shared ? "Warning" : "None" }],
				action: "", listTitle: kids.length ? T("heli.groupsIn", [this._label(dom, ((map.levels || [])[level] || {}).field)]) : "",
				items: kids.sort(function (a, b) { return b.records - a.records; }).slice(0, 100).map(function (c) {
					return { id: (level === 0 ? "g:" + dom + SEP : "p:" + dom + SEP + key + SEP) + c.key, title: c.key || "—", info: compact.format(c.records),
						icon: c.shared ? "sap-icon://map" : "sap-icon://group-2", desc: that.text("heli.rankDesc", [pct(c.avgQuality), whole.format(c.low), whole.format(c.shared)]) };
				}) };
		},
		_recordDetail: function (dom, id) {
			var r = (this._rows || {})[dom + SEP + id] || (this._found || {})[dom + SEP + id], s = ((this._maps[dom] || {}).shared || {})[id], T = this.text.bind(this);
			if (!r) { return null; }
			return { kind: T("onto.home.hRecord") + " · " + this._D(dom).name, title: r.name + " · " + r.id, icon: "sap-icon://product", recId: r.id, recDom: dom,
				facts: [{ label: T("onto.home.quality"), value: r.quality === null || r.quality === undefined ? "—" : r.quality + "%", state: "None" },
					{ label: T("onto.home.fStatus"), value: r.lifecycle || "—", state: "None" },
					{ label: T("heli.sharedWith"), value: s ? String(s[1] - 1) : "0", state: s ? "Warning" : "None" }],
				action: T("onto.home.toRecord"), listTitle: "", items: [] };
		},
		onHomeAction: function () {
			var det = this.viewModel().getProperty("/onto/home/detail") || {}, D = det.recDom && this._D(det.recDom);
			if (det.recId && D && D.repo) { this.router().navTo("goldenRecord", { repo: D.repo, id: det.recId }); }
		},

		/* the domain's grouping, as the user picks it: up to two attributes that are not sensitive, and one to find shared values on */
		_groupForm: function (dom) {
			var map = this._maps[dom] || {}, ar = this.lang() === "ar", none = { field: "", text: this.text("heli.none") },
				opt = function (f) { return { field: f.field, text: ar ? f.ar : f.en }; }, lv = map.levels || [];
			this.viewModel().setProperty("/onto/home/group", {
				domain: dom,
				groupFields: [none].concat((map.fields || []).filter(function (f) { return f.group; }).map(opt)),
				sharedFields: [none].concat((map.fields || []).map(opt)),
				by1: (lv[0] || {}).field || "", by2: (lv[1] || {}).field || "", shared: map.sharedField || ""
			});
		},
		onHomeGroupApply: function () {
			var that = this, m = this.viewModel(), g = m.getProperty("/onto/home/group");
			if (!g) { return; }
			var by = [g.by1, g.by2].filter(function (v, i, a) { return v && a.indexOf(v) === i; });
			m.setProperty("/onto/home/busy", true);
			m.setProperty("/onto/home/opened", null);
			GM.map(g.domain, { by: by, shared: g.shared }).then(function (r) {
				that._maps[g.domain] = r;
				that._heliDraw();
				m.setProperty("/onto/home/detail", that._groupDetail(g.domain, 0, ""));
				that._groupForm(g.domain);
				that.byId("river").flyToPlace(g.domain);
				if (!(r.levels || []).length) { that._heliOpen(g.domain, null, null); }
			}, function () { MessageToast.show(that.text("heli.groupFailed")); }).then(function () { m.setProperty("/onto/home/busy", false); });
		},

		/* the search: each domain's list search side by side; a result opens its group and flies to it */
		onHomeSearch: function (e) {
			var that = this, m = this.viewModel(), q = (e.getParameter("query") || "").trim();
			if (!q) { m.setProperty("/onto/home/results", []); return; }
			m.setProperty("/onto/home/busy", true);
			this._found = {};
			Promise.all(this._doms.map(function (d) {
				return GM.search(d.key, q).then(function (res) {
					var levels = (that._maps[d.key] || {}).levels || [];
					return (res.rows || []).map(function (r) {
						that._found[d.key + SEP + r.id] = r;
						var place = levels.map(function (l) { return r[l.field]; }).filter(function (v) { return v !== undefined && v !== null && v !== ""; });
						return { id: d.key + SEP + r.id, title: r.name, info: r.id, desc: [d.name].concat(place).join(" · "), icon: "sap-icon://product" };
					});
				}, function () { return []; });
			})).then(function (all) {
				m.setProperty("/onto/home/results", [].concat.apply([], all).slice(0, 40));
				m.setProperty("/onto/home/busy", false);
			});
		},
		onHomeFound: function (e) {
			var that = this, key = e.getSource().getBindingContext("view").getProperty("id"), r = (this._found || {})[key], dom = key.split(SEP)[0],
				levels = (this._maps[dom] || {}).levels || [], m = this.viewModel(), heli = this.byId("river");
			if (!r) { return; }
			var val = function (l) { var v = r[l.field]; return v === undefined || v === null ? "" : String(v); },
				gov = levels[0] ? val(levels[0]) : null, city = levels[1] ? val(levels[1]) : null;
			m.setProperty("/onto/home/results", []);
			m.setProperty("/onto/home/group", null);
			this._heliOpen(dom, gov, city).then(function (o) {
				// the record found may be past the page read: draw it first so the view can fly to it
				if (o && !o.records.some(function (x) { return x.id === r.id; })) {
					that._rows[dom + SEP + r.id] = r;
					m.setProperty("/onto/home/opened", Object.assign({}, o, { records: [{ id: r.id, name: r.name, quality: r.quality,
						shared: ((that._maps[dom] || {}).shared || {})[r.id] || null }].concat(o.records.slice(0, -1)) }));
				}
				m.setProperty("/onto/home/sel", "r:" + key);
				m.setProperty("/onto/home/detail", that._recordDetail(dom, r.id));
				heli.flyToPlace(dom, gov, city);
				setTimeout(function () { heli.flyToRecord(dom, r.id); }, 650);
			});
		},
		onHomeZoomIn: function () { this.byId("river").zoom(1.3); },
		onHomeZoomOut: function () { this.byId("river").zoom(1 / 1.3); },
		onHomeFit: function () { this.byId("river").fit(); }
	};
});
