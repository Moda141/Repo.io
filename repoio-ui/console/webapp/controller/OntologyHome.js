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
			this._saved = this._viewLoad();
			// links between records: governed relationships fill this when they exist (relationship builder, deferred)
			this._links = {};
			m.setProperty("/onto/home", {
				core: { sub: ver && ver !== "—" ? "v" + ver : this.text("onto.home.noVersion") },
				busy: false, sel: "", opened: null, detail: null, tab: "details", results: [], group: null,
				set: Object.assign({ color: "quality", size: "varied", focus: "all", source: "", pins: true, labels: true, web: true, circles: true, domains: {} }, this._saved.set || {}),
				saved: Object.keys(this._saved.groups || {}).length,
				map: { domains: [] }, kpi: {}, ranked: [], queue: o.versions.filter(function (v) { return v.state === "review"; }).map(function (v) {
					return { title: that.text("onto.home.queueVersion", [v.key]), by: v.by || "", date: v.date || "" };
				})
			});
			var T = this.text.bind(this);
			this.byId("river").setTexts({ domain: T("heli.domain"), group: T("heli.group"), record: T("onto.home.hRecord"), records: T("onto.home.fGolden"),
				avg: T("onto.home.quality"), low: T("heli.low"), shared: T("heli.shared"), sharedWith: T("heli.sharedWith"), linked: T("heli.linked"), none: T("heli.noValue"), inside: T("heli.linksInside"), id: T("onto.home.fId"),
				quality: T("heli.quality") });
			this._heliLoad();
			this._setApply();
			this._netInit();
		},

		/* ---- the viewer's settings (openspec/changes/ontology-helicopter-view §7), kept in this browser for this viewer ---- */
		_viewLoad: function () {
			try { return JSON.parse(window.localStorage.getItem("repoio.ontology.view") || "{}") || {}; } catch (e) { return {}; }
		},
		_viewSave: function () {
			var m = this.viewModel(), v = { set: m.getProperty("/onto/home/set"), groups: this._saved.groups || {}, net: this._saved.net || {} };
			this._saved = v;
			try { window.localStorage.setItem("repoio.ontology.view", JSON.stringify(v)); } catch (e) { /* no storage here: the settings last this visit */ }
		},
		/* the settings to the map, the legend and the domain switches */
		_setApply: function () {
			var m = this.viewModel(), set = m.getProperty("/onto/home/set"), T = this.text.bind(this), that = this;
			this.byId("river").setSettings(Object.assign({}, set, { domains: Object.assign({}, set.domains) }));
			m.setProperty("/onto/home/setDomains", this._doms.map(function (d) { return { key: d.key, name: d.name, on: set.domains[d.key] !== false }; }));
			var srcNames = this.data().getProperty("/sources") || {}, srcs = ["c4c", "erp", "excel"].concat(Object.keys(srcNames)).filter(function (x, i, a) { return a.indexOf(x) === i; });
			m.setProperty("/onto/home/setSources", srcs.map(function (k) { return { key: k, text: (srcNames[k] || {}).name || k.toUpperCase() }; }));
			m.setProperty("/onto/home/legend", set.color === "source"
				? srcs.slice(0, 4).map(function (k) { return { color: { c4c: "#8c7ae6", erp: "#6f9fd8", excel: "#69b3a8" }[k] || "#b8a99a", text: (srcNames[k] || {}).name || k.toUpperCase() }; })
					.concat([{ color: "#c9d1da", text: T("heli.legCounted") }])
				: ["High", "Mid", "Low", "None"].map(function (b) { return { color: { High: "#7fb89a", Mid: "#e6c07f", Low: "#d98a90", None: "#c9d1da" }[b], text: that.text("heli.leg" + b) }; }));
		},
		onHomeSet: function () { this._setApply(); this._viewSave(); },
		onHomeSetDomain: function (e) {
			var m = this.viewModel(), c = e.getSource().getBindingContext("view"), on = e.getParameter("state");
			m.setProperty("/onto/home/set/domains/" + c.getProperty("key"), on);
			this.onHomeSet();
		},
		onHomeSetReset: function () {
			this.viewModel().setProperty("/onto/home/set", { color: "quality", size: "varied", focus: "all", source: "", pins: true, labels: true, web: true, circles: true, domains: {} });
			this.onHomeSet();
		},
		/* the groupings saved last time: counted again only when the viewer asks (a read the user starts, rule 17) */
		onHomeSavedApply: function () {
			var that = this, m = this.viewModel(), G = this._saved.groups || {};
			m.setProperty("/onto/home/busy", true);
			Promise.all(Object.keys(G).filter(function (d) { return that._D(d); }).map(function (d) {
				return GM.map(d, G[d]).then(function (r) { that._maps[d] = r; }, function () { return null; });
			})).then(function () { that._heliDraw(); m.setProperty("/onto/home/busy", false); m.setProperty("/onto/home/saved", 0); });
		},
		_D: function (key) { return this._doms.filter(function (d) { return d.key === key; })[0]; },
		_label: function (dom, field) {
			var f = ((this._maps[dom] || {}).fields || []).filter(function (x) { return x.field === field; })[0];
			return f ? (this.lang() === "ar" ? f.ar : f.en) : field;
		},

		/* links per pair of domains, for the overview's lines */
		_pairs: function () {
			var by = {}, that = this;
			Object.keys(this._links).forEach(function (dom) {
				(that._links[dom].links || []).forEach(function (l) { var k = dom + SEP + l[1]; by[k] = (by[k] || 0) + 1; });
			});
			return Object.keys(by).map(function (k) { var p = k.split(SEP); return { from: p[0], to: p[1], n: by[k] }; });
		},
		/* a record's links both ways (it names another record, or another names it), as [{ dom, id }] */
		_linksOf: function (dom, id) {
			var idx = this._linkIdx;
			if (!idx) {
				idx = this._linkIdx = {};
				var that = this, put = function (k, v) { (idx[k] = idx[k] || []).push(v); };
				Object.keys(this._links).forEach(function (d) {
					(that._links[d].links || []).forEach(function (l) { put(d + SEP + l[0], { dom: l[1], id: l[2] }); put(l[1] + SEP + l[2], { dom: d, id: l[0] }); });
				});
			}
			return idx[dom + SEP + id] || [];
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
			m.setProperty("/onto/home/map", { domains: domains, links: this._pairs() });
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
			if (id && id.indexOf("n:") === 0) { this.onNetSelect(id.slice(2)); return; }
			if (!id && m.getProperty("/onto/home/mode") === "network") { this.onNetSelect(""); return; }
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
			if (kind === "l") { this._goTo(dom, parts[1]); }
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
					return { id: r.id, name: r.name, quality: r.quality, shared: shared[r.id] || null, links: that._linksOf(dom, r.id), source: (r.sources || [])[0] || "" };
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
					{ label: T("heli.shared"), value: whole.format(p.shared), state: p.shared ? "Warning" : "None", act: p.shared ? "shared" : "" }],
				dom: dom, key: key, action: "", listTitle: kids.length ? T("heli.groupsIn", [this._label(dom, ((map.levels || [])[level] || {}).field)]) : "",
				items: kids.sort(function (a, b) { return b.records - a.records; }).slice(0, 100).map(function (c) {
					return { id: (level === 0 ? "g:" + dom + SEP : "p:" + dom + SEP + key + SEP) + c.key, title: c.key || "—", info: compact.format(c.records),
						icon: c.shared ? "sap-icon://map" : "sap-icon://group-2", desc: that.text("heli.rankDesc", [pct(c.avgQuality), whole.format(c.low), whole.format(c.shared)]) };
				}) };
		},
		/* a figure pressed: "Records sharing a value" lists them, grouped by the value they share (never the value itself).
		   A domain lists its groups from the map; a group lists those among its records read (one page, rule 17). */
		onHomeFact: function (e) {
			var that = this, m = this.viewModel(), act = e.getSource().getBindingContext("view").getProperty("act"), det = m.getProperty("/onto/home/detail");
			if (act !== "shared" || !det) { return; }
			var dom = det.dom, map = this._maps[dom] || {}, shared = map.shared || {}, T = this.text.bind(this),
				field = map.sharedField ? this._label(dom, map.sharedField) : T("heli.value"),
				show = function (ids, partial) {
					ids.sort(function (a, b) { return shared[a][0] - shared[b][0] || (a < b ? -1 : 1); });
					var gno = {}, n = 0;
					ids.forEach(function (id) { if (!gno[shared[id][0]]) { gno[shared[id][0]] = ++n; } });
					m.setProperty("/onto/home/detail/listTitle", T(partial ? "heli.sharedListPage" : "heli.sharedList", [whole.format(ids.length), field]));
					m.setProperty("/onto/home/detail/items", ids.slice(0, 200).map(function (id) {
						var row = (that._rows || {})[dom + SEP + id];
						return { id: (row ? "r:" : "l:") + dom + SEP + id, title: row ? row.name : id, info: row ? id : "",
							desc: T("heli.sharedGroup", [gno[shared[id][0]], shared[id][1]]), icon: "sap-icon://map" };
					}));
				};
			if (det.level === 0 && !(map.levels || []).length) {
				this._heliOpen(dom, null, null).then(function () { show(Object.keys(shared), false); });
				return;
			}
			if (det.level === 0) { show(Object.keys(shared), false); return; }
			var i = det.key.indexOf(SEP), gov = i < 0 ? det.key : det.key.slice(0, i), city = i < 0 ? null : det.key.slice(i + 1),
				ids = Object.keys(shared), placed = ids.length && shared[ids[0]].length >= 4;
			// the server says where each record sharing a value is: all of the group's own, none read
			if (placed) {
				show(ids.filter(function (id) { var e = shared[id]; return String(e[2]) === gov && (city === null || String(e[3]) === city); }), false);
				return;
			}
			this._heliOpen(dom, gov, city).then(function (o) {
				if (!o) { return; }
				show(o.records.filter(function (r) { return r.shared; }).map(function (r) { return r.id; }), o.total > o.records.length);
			});
		},
		_recordDetail: function (dom, id) {
			var r = (this._rows || {})[dom + SEP + id] || (this._found || {})[dom + SEP + id], s = ((this._maps[dom] || {}).shared || {})[id], T = this.text.bind(this),
				that = this, links = this._linksOf(dom, id);
			if (!r) { return null; }
			// the records sharing its value (a group of the map's shared values), then the records it is linked to
			var map = this._maps[dom] || {}, mates = !s ? [] : Object.keys(map.shared || {}).filter(function (m) { return m !== id && map.shared[m][0] === s[0]; }),
				fieldName = map.sharedField ? this._label(dom, map.sharedField) : T("heli.value"),
				items = mates.slice(0, 50).map(function (m) {
					var row = (that._rows || {})[dom + SEP + m] || (that._found || {})[dom + SEP + m];
					return { id: "l:" + dom + SEP + m, title: row ? row.name : m, info: row ? m : "", desc: T("heli.sameValue", [fieldName]), icon: "sap-icon://map" };
				}).concat(links.slice(0, 100).map(function (l) {
					var D = that._D(l.dom) || { name: l.dom };
					return { id: "l:" + l.dom + SEP + l.id, title: l.id, info: D.name, desc: T("heli.linked"), icon: "sap-icon://chain-link" };
				}));
			return { kind: T("onto.home.hRecord") + " · " + this._D(dom).name, title: r.name + " · " + r.id, icon: "sap-icon://product", recId: r.id, recDom: dom,
				facts: [{ label: T("onto.home.quality"), value: r.quality === null || r.quality === undefined ? "—" : r.quality + "%", state: "None" },
					{ label: T("onto.home.fStatus"), value: r.lifecycle || "—", state: "None" },
					{ label: T("heli.sharedWith"), value: s ? String(s[1] - 1) : "0", state: s ? "Warning" : "None" }],
				action: T("onto.home.toRecord"),
				listTitle: items.length ? T("heli.tiesTitle", [whole.format(mates.length + links.length)]) : "",
				items: items };
		},
		onHomeAction: function () {
			var det = this.viewModel().getProperty("/onto/home/detail") || {}, D = det.recDom && this._D(det.recDom);
			if (det.net) { this._netAction(); return; }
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
				that._saved.groups = that._saved.groups || {};
				that._saved.groups[g.domain] = { by: by, shared: g.shared };
				that._viewSave();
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
			var key = e.getSource().getBindingContext("view").getProperty("id"), dom = key.split(SEP)[0], r = (this._found || {})[key];
			if (r) { this.viewModel().setProperty("/onto/home/results", []); this._show(dom, r); }
		},
		/* a record named by ID (a link): found through its domain's list search, then shown */
		_goTo: function (dom, id) {
			var that = this;
			GM.search(dom, id).then(function (res) {
				var r = (res.rows || []).filter(function (x) { return x.id === id; })[0];
				if (!r) { MessageToast.show(that.text("heli.linkGone", [id])); return; }
				that._found = that._found || {};
				that._found[dom + SEP + id] = r;
				that._show(dom, r);
			}, function () { MessageToast.show(that.text("heli.linkGone", [id])); });
		},
		/* open the record's group, draw it first if it is past the page read, pick it and fly to it */
		_show: function (dom, r) {
			var that = this, levels = (this._maps[dom] || {}).levels || [], m = this.viewModel(), heli = this.byId("river"),
				val = function (l) { var v = r[l.field]; return v === undefined || v === null ? "" : String(v); },
				gov = levels[0] ? val(levels[0]) : null, city = levels[1] ? val(levels[1]) : null;
			m.setProperty("/onto/home/group", null);
			this._heliOpen(dom, gov, city).then(function (o) {
				if (o && !o.records.some(function (x) { return x.id === r.id; })) {
					that._rows = that._rows || {};
					that._rows[dom + SEP + r.id] = r;
					m.setProperty("/onto/home/opened", Object.assign({}, o, { records: [{ id: r.id, name: r.name, quality: r.quality,
						shared: ((that._maps[dom] || {}).shared || {})[r.id] || null, links: that._linksOf(dom, r.id) }].concat(o.records.slice(0, -1)) }));
				}
				m.setProperty("/onto/home/sel", "r:" + dom + SEP + r.id);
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
