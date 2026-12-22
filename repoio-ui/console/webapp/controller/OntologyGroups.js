/* Ontology: every golden record, from the domain down (openspec/changes/ontology-helicopter-view §9) — the domain, its
   repository, the groups the user picks (one or two attributes) with their full counts, and the golden records in them.
   Records are read a page at a time: the newest ones when the view opens, a group's own when it is picked, the next ones
   when asked, so every record can be reached and no table is read whole to open (CLAUDE.md rule 17). What needs a steward
   (duplicates, data problems, shared values) is OntologyNet's, drawn over these when the user turns it on. Mixed into
   Ontology.controller.js. */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/goldenMap", "repoio/console/util/live", "sap/m/MessageToast"], function (api, GM, Live, MessageToast) {
	"use strict";

	var FIRST = 300, PAGE = 200, DRAWN = 1200, TOP = 36, TOP2 = 24, SEP = "\u001f",
		whole = new Intl.NumberFormat("en-US"),
		compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

	function byRecords(a, b) { return b.records - a.records; }

	return {
		/* the domain's groups: the summary's own, or counted for the attributes the user picked */
		_grpLoad: function (dom, shared) {
			// a grouping kept from another visit is counted when the user asks for it: opening the page reads no whole table
			var that = this, by = (this._grpAsked || {})[dom] ? ((this._saved.net || {}).by || {})[dom] : undefined, key = dom + SEP + (by || ["*"]).join(SEP) + SEP + (by && shared ? "s" : "");
			this._grpMaps = this._grpMaps || {};
			var base = this._maps[dom] ? Promise.resolve(this._maps[dom]) : GM.map(dom).then(function (r) { that._maps[dom] = r; return r; }),
				map = !by ? base : this._grpMaps[key] ? Promise.resolve(this._grpMaps[key]) : base.then(function (b) {
					return GM.map(dom, { by: by, shared: shared ? b.sharedField : "" }).then(function (r) { that._grpMaps[key] = r; return r; });
				});
			return map;
		},
		_grpStart: function (D, map, first) {
			this._grp = { dom: D.key, D: D, map: map, levels: map.levels || [], opened: {}, order: [], extra: {}, loose: {},
				first: ((first || {}).rows || []).filter(function (r) { return r.lifecycle !== "Deactivated"; }) };
			var that = this, ar = this.lang() === "ar", fields = (map.fields || []).filter(function (f) { return f.group; }).map(function (f) { return { key: f.column, name: ar ? f.ar : f.en }; })
				.sort(function (a, b) { return a.name.localeCompare(b.name); }), m = this.viewModel();
			m.setProperty("/onto/home/net/fields", [{ key: "", name: this.text("heli.none") }].concat(fields));
			m.setProperty("/onto/home/net/kept", ((this._saved.net || {}).by || {})[D.key] && !(this._grpAsked || {})[D.key] ? this._saved.net.by[D.key].map(function (c) { return that._label(D.key, c); }).join(" \u203a ") : "");
			["by1", "by2"].forEach(function (k, i) { m.setProperty("/onto/home/net/" + k, (that._grp.levels[i] || {}).column || ""); });
		},
		_grpFirst: function (dom) { return Live.goldenPage(dom, { offset: 0, limit: FIRST }); },

		onGrpBy: function () {
			var m = this.viewModel(), b1 = m.getProperty("/onto/home/net/by1"), b2 = b1 ? m.getProperty("/onto/home/net/by2") : "", dom = m.getProperty("/onto/home/net/domain");
			if (b2 === b1) { b2 = ""; }
			this._saved.net = this._saved.net || {};
			this._saved.net.by = Object.assign({}, this._saved.net.by);
			this._saved.net.by[dom] = [b1, b2].filter(Boolean);
			this._netSave();
			m.setProperty("/onto/home/detail", null);
			this.onGrpKept();
		},
		onGrpKept: function () {
			var dom = this.viewModel().getProperty("/onto/home/net/domain");
			this._grpAsked = Object.assign({}, this._grpAsked);
			this._grpAsked[dom] = true;
			this._netLoad();
		},

		/* ---------- a record's group, as the list gives its values ---------- */
		_grpValue: function (r, i) {
			var l = this._grp.levels[i], v;
			if (!l) { return ""; }
			[l.field, String(l.field).split(".").pop(), l.column].some(function (k) { v = r[k]; return v !== undefined && v !== null; });
			return v === undefined || v === null ? "" : String(v);
		},
		_grpPlaces: function (level, parent) {
			return (this._grp.map.places || []).filter(function (p) { return p.level === level && (level < 2 || (p.parent || "") === parent); }).slice().sort(byRecords);
		},
		_grpName: function (k) { return k === "" || k === null || k === undefined ? this.text("heli.noValue") : String(k); },

		/* ---------- the graph's base: domain → repository → groups → golden records ---------- */
		_grpBuild: function (add, edges) {
			var that = this, G = this._grp, D = G.D, T = this.text.bind(this), root = "d:" + D.key, all = this._grpPlaces(0)[0] || {}, q = function (p) { return p.avgQuality === null || p.avgQuality === undefined ? null : Math.round(p.avgQuality); },
				repos = this.data().getProperty("/repos") || {}, names = ((this.data().getProperty("/domains") || []).filter(function (x) { return x.key === D.key; })[0] || {}).repoNames || [],
				live = names.filter(function (n) { return (repos[n.id] || {}).modelId; })[0] || names[0], hubs = {}, home;
			add({ id: root, kind: "domain", label: D.name, n: all.records || 0, short: all.records ? compact.format(all.records) : "", color: D.color, sub: all.records ? T("net.dSub", [whole.format(all.records)]) : "" });
			names.forEach(function (n) {
				// the domain's golden table is its published repository's
				var on = live && n.id === live.id;
				add({ id: "r:" + n.id, kind: "repo", label: n.name, n: on ? all.records || 0 : 0, short: on && all.records ? compact.format(all.records) : "", near: root,
					sub: T("grp.repo") + (on && all.records ? " · " + T("net.dSub", [whole.format(all.records)]) : "") });
				edges.push({ a: "r:" + n.id, b: root, kind: "member" });
			});
			home = live ? "r:" + live.id : root;
			this._grpHome = home;
			var group = function (p, level, parentId) {
				var id = "p:" + (level === 2 ? (p.parent || "") + SEP : "") + p.key, avg = q(p);
				hubs[id] = true;
				add({ id: id, kind: "group", level: level, label: that._grpName(p.key), n: p.records, short: compact.format(p.records), near: parentId, place: p,
					sub: that._label(D.key, G.levels[level - 1].field) + " · " + T("net.dSub", [whole.format(p.records)]) + (avg === null ? "" : " · " + T("onto.home.quality") + " " + avg + "%") });
				edges.push({ a: id, b: parentId, kind: "member" });
				return id;
			}, rest = function (id, left, parentId) {
				if (!left.length) { return; }
				hubs[id] = true;
				var n = left.reduce(function (s, p) { return s + p.records; }, 0);
				add({ id: id, kind: "group", rest: left, label: T("grp.more", [whole.format(left.length)]), n: n, short: compact.format(n), near: parentId, sub: T("net.dSub", [whole.format(n)]) });
				edges.push({ a: id, b: parentId, kind: "member" });
			}, level1 = G.levels.length ? this._grpPlaces(1) : [];
			var drawn = level1.filter(function (p, i) { return i < TOP || G.extra["p:" + p.key]; });
			drawn.forEach(function (p) {
				var id = group(p, 1, home);
				if (!G.opened[id] || G.levels.length < 2) { return; }
				var subs = that._grpPlaces(2, p.key), shown = subs.filter(function (s, i) { return i < TOP2 || G.extra["p:" + p.key + SEP + s.key]; });
				shown.forEach(function (s) { group(s, 2, id); });
				rest("m:" + p.key, subs.filter(function (s) { return shown.indexOf(s) < 0; }), id);
			});
			rest("m:", level1.filter(function (p) { return drawn.indexOf(p) < 0; }), home);
			// the records read so far, each under the closest of its groups that is drawn
			var put = function (r) {
				var k1 = that._grpValue(r, 0), k2 = that._grpValue(r, 1), id = "g:" + r.id,
					hub = ["p:" + k1 + SEP + k2, "p:" + k1, "m:"].filter(function (h) { return hubs[h]; })[0] || home, qv = r.quality === null || r.quality === undefined || r.quality === "" ? null : Math.round(r.quality);
				if (G.opened["p:" + k1] && hubs["m:" + k1] && !hubs["p:" + k1 + SEP + k2]) { hub = "m:" + k1; }
				add({ id: id, kind: "golden", label: r.name || r.id, q: qv, masterId: r.id, near: hub, sub: T("net.lGolden") + (qv === null ? "" : " · " + T("onto.home.quality") + " " + qv + "%") });
				if (!put.seen[id]) { put.seen[id] = true; edges.push({ a: id, b: hub, kind: "in" }); }
			};
			put.seen = {};
			G.first.forEach(put);
			G.order.forEach(function (id) { G.opened[id].rows.forEach(put); });
			Object.keys(G.loose).forEach(function (id) { put(G.loose[id]); });
			G.drawn = Object.keys(put.seen).length;
		},

		/* ---------- a group's records, a page at a time ---------- */
		_grpOpen: function (id) {
			var that = this, G = this._grp, n = this.byId("net").node(id), m = this.viewModel();
			if (!n || !n.place) { return Promise.resolve(); }
			var o = G.opened[id] = G.opened[id] || { rows: [], total: n.n }, values = n.level === 2 ? [n.place.parent || "", n.place.key] : [n.place.key],
				eq = values.map(function (v, i) { return G.levels[i].column + "=" + v; });
			m.setProperty("/onto/home/net/busy", true);
			return Live.goldenPage(G.dom, { offset: o.rows.length, limit: PAGE, eq: eq, status: "Active" }).then(function (r) {
				if (G !== that._grp) { return; }
				o.rows = o.rows.concat(r.rows);
				o.total = r.total;
				G.order = G.order.filter(function (x) { return x !== id; }).concat([id]);
				// the drawing stays light: past its limit the group read longest ago gives its place
				var sum = function () { return G.first.length + G.order.reduce(function (s, x) { return s + G.opened[x].rows.length; }, 0); };
				while (sum() > DRAWN && (G.first.length || G.order.length > 1)) { if (G.first.length) { G.first = []; } else { G.opened[G.order.shift()].rows = []; } }
				m.setProperty("/onto/home/net/busy", false);
				that._netDraw();
			}, function (e) {
				m.setProperty("/onto/home/net/busy", false);
				if (!o.rows.length) { delete G.opened[id]; }
				MessageToast.show(api.message(e, that.lang() === "ar"));
			});
		},
		/* a group of the side panel's list that is not drawn yet is drawn, then picked */
		_grpReveal: function (id) {
			var G = this._grp;
			if (!G || id.indexOf("p:") !== 0 || this.byId("net").node(id)) { return; }
			G.extra[id] = true;
			this._netDraw();
		},
		_grpDetail: function (n) {
			var that = this, T = this.text.bind(this), G = this._grp, p = n.place, o = G.opened[n.id], items = [], facts = [{ label: T("onto.home.fGolden"), value: whole.format(n.n), state: "None" }];
			var asItem = function (x, level) {
				return { id: "n:p:" + (level === 2 ? (x.parent || "") + SEP : "") + x.key, title: that._grpName(x.key), info: whole.format(x.records), desc: that._label(G.dom, G.levels[level - 1].field), icon: "sap-icon://group-2" };
			};
			if (n.rest) { items = n.rest.slice(0, 300).map(function (x) { return asItem(x, n.id === "m:" ? 1 : 2); }); } else if (p) {
				if (p.avgQuality !== null && p.avgQuality !== undefined) { facts.push({ label: T("onto.home.quality"), value: Math.round(p.avgQuality) + "%", state: p.avgQuality < 80 ? "Error" : "None" }); }
				facts.push({ label: T("heli.low"), value: whole.format(p.low || 0), state: p.low ? "Warning" : "None" });
				if (o) { facts.push({ label: T("grp.read"), value: T("grp.of", [whole.format(o.rows.length), whole.format(o.total)]), state: "None" }); }
				if (n.level === 1 && G.levels.length > 1) { items = this._grpPlaces(2, p.key).slice(0, 200).map(function (x) { return asItem(x, 2); }); }
				items = items.concat(((o || {}).rows || []).slice(0, 200).map(function (r) {
					return { id: "n:g:" + r.id, title: r.name || r.id, info: r.quality === null || r.quality === undefined || r.quality === "" ? "" : Math.round(r.quality) + "%", desc: r.id, icon: "sap-icon://product" };
				}));
			}
			var more = p && (!o || o.rows.length < o.total);
			this._netAct = more ? { route: "more", id: n.id } : null;
			return { kind: n.sub || "", title: n.label, icon: "sap-icon://group-2", facts: facts, action: more ? T(o ? "grp.next" : "grp.show", [PAGE]) : "", net: true,
				listTitle: items.length ? T(n.rest ? "grp.groups" : "grp.inside") : "", items: items };
		},
		/* the side panel with nothing picked: the domain's figures and its groups by size */
		_grpKpi: function () {
			var that = this, G = this._grp, all = this._grpPlaces(0)[0] || {}, l1 = G.levels.length ? this._grpPlaces(1) : [];
			return { records: whole.format(all.records || 0), groups: whole.format(l1.length), drawn: whole.format(G.drawn || 0), low: whole.format(all.low || 0),
				groupsTitle: G.levels.length ? this.text("heli.groupsIn", [this._label(G.dom, G.levels[0].field)]) : "",
				list: l1.slice(0, 200).map(function (p) {
					return { id: "p:" + p.key, title: that._grpName(p.key), info: whole.format(p.records), desc: p.avgQuality === null || p.avgQuality === undefined ? "" : that.text("onto.home.quality") + " " + Math.round(p.avgQuality) + "%" };
				}) };
		}
	};
});
