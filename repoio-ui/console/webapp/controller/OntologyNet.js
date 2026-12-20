/* Ontology: the network view (openspec/changes/ontology-helicopter-view §8) — one domain's records that need a steward,
   drawn as a network: possible duplicates (the first page of Match review's open pairs), records failing a data
   quality rule (the first page of the quarantine, with every rule's count), golden records sharing a value (the
   domain's map, never the value itself), all meeting on the same record nodes. Three page reads, side by side, when the
   view opens or the domain changes (rule 17). Mixed into Ontology.controller.js (CLAUDE.md rule 18). */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/goldenMap", "sap/m/MessageToast"], function (api, GM, MessageToast) {
	"use strict";

	var PAIRS = 150, HELD = 80, GROUPS = 40, PER_GROUP = 12,
		whole = new Intl.NumberFormat("en-US"),
		compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

	function pct(q) { return q === null || q === undefined || q === "" ? null : (q <= 1 ? Math.round(q * 100) : Math.round(q)); }

	return {
		_netInit: function () {
			var m = this.viewModel(), saved = (this._saved || {}).net || {};
			if (!this._D(saved.domain)) { saved.domain = ""; }
			m.setProperty("/onto/home/net", { domain: saved.domain || ((this._doms || [])[0] || {}).key || "", domains: (this._doms || []).map(function (d) { return { key: d.key, name: d.name }; }),
				set: Object.assign({ dup: true, shared: true, problem: true, labels: true }, saved.set || {}), kpi: null, legend: this._netLegend(), busy: false });
			this.byId("net").setTexts({ links: this.text("net.links") });
			this._netSet();
			this._netLoad();
		},
		_netLegend: function () {
			var T = this.text.bind(this);
			return [{ color: "#5d36ff", text: T("net.lDomain"), icon: "sap-icon://circle-task-2" }, { color: "#5fa3d9", text: T("net.lGolden"), icon: "sap-icon://circle-task-2" },
				{ color: "#8c7ae6", text: T("net.lIncoming"), icon: "sap-icon://circle-task-2" }, { color: "#e39a5c", text: T("net.lValue"), icon: "sap-icon://circle-task-2" },
				{ color: "#d9707a", text: T("net.lRule"), icon: "sap-icon://warning2" }, { color: "#d9485f", text: T("net.lLow"), icon: "sap-icon://circle-task" },
				{ color: "#d47fae", text: T("net.lDup"), icon: "sap-icon://chain-link" }];
		},
		_netSave: function () {
			var m = this.viewModel();
			this._saved = this._saved || {};
			this._saved.net = { domain: m.getProperty("/onto/home/net/domain"), set: m.getProperty("/onto/home/net/set") };
			this._viewSave();
		},
		_netSet: function () { this.byId("net").setSettings(Object.assign({}, this.viewModel().getProperty("/onto/home/net/set"))); },

		onNetDomain: function () { this._netSave(); this.viewModel().setProperty("/onto/home/detail", null); this._netLoad(); },
		onNetSet: function () { this._netSet(); this._netSave(); },
		onNetFit: function () { this.byId("net").fit(); },
		onNetZoomIn: function () { this.byId("net").zoom(1.3); },
		onNetZoomOut: function () { this.byId("net").zoom(1 / 1.3); },
		onNetRelayout: function () { this.byId("net").relayout(); },
		onNetReload: function () { this._netLoad(); },

		/* the three reads side by side, then one graph */
		_netLoad: function () {
			var that = this, m = this.viewModel(), dom = m.getProperty("/onto/home/net/domain"), D = this._D(dom), seq = this._netSeq = (this._netSeq || 0) + 1;
			if (!D) { return Promise.resolve(); }
			m.setProperty("/onto/home/net/busy", true);
			var map = this._maps[dom] ? Promise.resolve(this._maps[dom]) : GM.map(dom).then(function (r) { that._maps[dom] = r; return r; }, function () { return {}; });
			return Promise.all([
				api.get("api/v1/stewardship/" + dom + "/pairs", { limit: PAIRS }).catch(function () { return null; }),
				api.get("api/v1/stewardship/" + dom + "/quarantine", { limit: HELD }).catch(function () { return null; }),
				map
			]).then(function (r) {
				if (seq !== that._netSeq) { return; }
				that._netBuild(D, r[0], r[1], r[2] || {});
				m.setProperty("/onto/home/net/busy", false);
			});
		},
		/* a record found by the search: into the network (with its shared value when it has one), picked */
		_netShowRecord: function (dom, r) {
			var that = this, m = this.viewModel(), ready = Promise.resolve();
			if (m.getProperty("/onto/home/net/domain") !== dom) {
				m.setProperty("/onto/home/net/domain", dom); m.setProperty("/onto/home/detail", null); this._netSave();
				ready = this._netLoad();
			}
			ready.then(function () {
				var G = that._netGraph, id = "g:" + r.id;
				if (!G || G.dom !== dom) { return; }
				if (!G.nodes.some(function (n) { return n.id === id; })) {
					var q = pct(r.quality), sh = ((that._maps[dom] || {}).shared || {})[r.id];
					G.nodes.push({ id: id, kind: "golden", pinned: true, label: r.name || r.id, q: q, masterId: r.id,
						sub: that.text("net.lGolden") + (q === null ? "" : " · " + that.text("onto.home.quality") + " " + q + "%") });
					if (sh) {
						var hub = "v:" + sh[0], field = that._maps[dom].sharedField ? that._label(dom, that._maps[dom].sharedField) : that.text("heli.value");
						if (!G.nodes.some(function (n) { return n.id === hub; })) {
							G.nodes.push({ id: hub, kind: "value", label: that.text("net.vLabel", [field, sh[0]]), n: sh[1], short: String(sh[1]), sub: that.text("net.vSub", [whole.format(sh[1]), field]) });
							G.edges.push({ a: hub, b: "d:" + dom, kind: "member" });
						}
						G.edges.push({ a: id, b: hub, kind: "shared", label: that.text("net.eShared", [field]) });
					}
					that.byId("net").setGraph({ nodes: G.nodes, edges: G.edges });
				}
				that._rows = that._rows || {}; that._rows[dom + "\u001f" + r.id] = r;
				setTimeout(function () { that.onNetSelect(id); }, 400);
			});
		},
		_ruleText: function (k) { var B = this.getOwnerComponent().bundle; return B && B.hasText("go.dq." + k) ? this.text("go.dq." + k) : String(k || "").replace(/_/g, " "); },
		_netBuild: function (D, pairs, held, map) {
			var that = this, T = this.text.bind(this), nodes = {}, edges = [], names = this._netNames = this._netNames || {}, dom = D.key,
				add = function (n) { var o = nodes[n.id]; if (o) { Object.keys(n).forEach(function (k) { if (n[k] !== undefined && n[k] !== null && n[k] !== "") { o[k] = n[k]; } }); return o; } nodes[n.id] = n; return n; },
				rec = function (side) {
					var golden = side.kind === "golden" || (!side.sourceKey && side.masterId), id = golden ? "g:" + side.masterId : "n:" + side.sourceKey, q = pct(side.quality);
					if (side.name) { names[id] = side.name; }
					return add({ id: id, kind: golden ? "golden" : "incoming", label: side.name || names[id] || (golden ? side.masterId : side.sourceKey), q: q,
						masterId: side.masterId || null, sourceKey: side.sourceKey || null, source: side.sourceSystem || null,
						sub: (golden ? T("net.lGolden") : T("net.lIncoming") + (side.sourceSystem ? " · " + side.sourceSystem.toUpperCase() : "")) + (q === null ? "" : " · " + T("onto.home.quality") + " " + q + "%") });
				},
				level0 = ((map.places || []).filter(function (p) { return p.level === 0; })[0]) || {};
			add({ id: "d:" + dom, kind: "domain", label: D.name, n: level0.records || 0, short: level0.records ? compact.format(level0.records) : "", color: D.color,
				sub: level0.records ? T("net.dSub", [whole.format(level0.records)]) : "" });
			// possible duplicates
			((pairs || {}).items || []).forEach(function (p) {
				if (!p.left || !p.right) { return; }
				var a = rec(p.left), b = rec(p.right), pr = p.probability === null || p.probability === undefined ? null : Math.round(p.probability * 100);
				edges.push({ a: a.id, b: b.id, kind: "dup", label: pr === null ? T("net.eDup") : T("net.eDupP", [pr]), pairId: p.pairId });
			});
			// data quality problems: a hub per rule with its full count, the page's held records around it
			var byRule = (held || {}).byRule || {};
			Object.keys(byRule).forEach(function (k) {
				if (!k || !byRule[k]) { return; }
				add({ id: "q:" + k, kind: "rule", label: that._ruleText(k), n: byRule[k], short: compact.format(byRule[k]), rule: k, sub: T("net.qSub", [whole.format(byRule[k])]) });
				edges.push({ a: "q:" + k, b: "d:" + dom, kind: "member" });
			});
			((held || {}).items || []).forEach(function (h) {
				var fails = Array.isArray(h.dqFailures) ? h.dqFailures : [];
				var n = rec({ kind: "source", sourceKey: h.sourceKey, sourceSystem: h.sourceSystem, name: h.name || h.sourceId, quality: h.quality });
				n.held = true;
				fails.forEach(function (k) {
					if (!nodes["q:" + k]) {
						add({ id: "q:" + k, kind: "rule", label: that._ruleText(k), n: 1, short: "1", rule: k, sub: "" });
						edges.push({ a: "q:" + k, b: "d:" + dom, kind: "member" });
					}
					edges.push({ a: n.id, b: "q:" + k, kind: "problem", label: that._ruleText(k) });
				});
			});
			// shared values: the largest groups, a hub each (the attribute, never the value)
			var shared = map.shared || {}, field = map.sharedField ? this._label(dom, map.sharedField) : T("heli.value"), groups = {};
			Object.keys(shared).forEach(function (id) { var g = shared[id][0]; (groups[g] = groups[g] || { size: shared[id][1], ids: [] }).ids.push(id); });
			Object.keys(groups).sort(function (a, b) { return groups[b].size - groups[a].size || (+a - +b); }).slice(0, GROUPS).forEach(function (g, i) {
				var G = groups[g], hub = add({ id: "v:" + g, kind: "value", label: T("net.vLabel", [field, i + 1]), n: G.size, short: String(G.size), field: field,
					sub: T("net.vSub", [whole.format(G.size), field]) });
				edges.push({ a: hub.id, b: "d:" + dom, kind: "member" });
				G.ids.sort().slice(0, PER_GROUP).forEach(function (mid) {
					var row = (that._rows || {})[dom + "\u001f" + mid];
					var n = rec({ kind: "golden", masterId: mid, name: row ? row.name : null, quality: row ? row.quality : null });
					edges.push({ a: n.id, b: hub.id, kind: "shared", label: T("net.eShared", [field]) });
				});
			});
			var list = Object.keys(nodes).map(function (k) { return nodes[k]; }), leg = this._netLegend();
			leg[0].color = D.color;
			this.viewModel().setProperty("/onto/home/net/legend", leg);
			this._netGraph = { nodes: list, edges: edges, dom: dom };
			this.byId("net").setGraph({ nodes: list, edges: edges });
			var recs = list.filter(function (n) { return n.kind === "golden" || n.kind === "incoming"; });
			this.viewModel().setProperty("/onto/home/net/kpi", {
				dups: whole.format((pairs || {}).total || 0), held: whole.format((held || {}).total || 0), groups: whole.format(Object.keys(groups).length),
				records: whole.format(recs.length), low: whole.format(recs.filter(function (n) { return n.q !== null && n.q !== undefined && n.q < 80; }).length),
				shown: T("net.shown", [whole.format(((pairs || {}).items || []).length), whole.format(((held || {}).items || []).length), whole.format(Math.min(GROUPS, Object.keys(groups).length))]),
				missing: [pairs ? "" : T("net.noPairs"), held ? "" : T("net.noHeld")].filter(Boolean).join(" "),
				rules: Object.keys(byRule).sort(function (a, b) { return byRule[b] - byRule[a]; }).slice(0, 8).map(function (k) {
					return { id: "q:" + k, title: that._ruleText(k), info: whole.format(byRule[k]), icon: "sap-icon://warning2" };
				})
			});
		},

		onNetItem: function (e) { this.onNetSelect(e.getSource().getBindingContext("view").getProperty("id")); },
		/* a node picked on the network or in a list */
		onNetSelect: function (e) {
			var id = typeof e === "string" ? e : e.getParameter("key"), m = this.viewModel(), net = this.byId("net");
			m.setProperty("/onto/home/sel", id ? "n:" + id : "");
			net.setSelected(id || "");
			if (!id) { m.setProperty("/onto/home/detail", null); return; }
			m.setProperty("/onto/home/tab", "details");
			var n = net.node(id);
			if (!n) { return; }
			net.flyToNode(id);
			m.setProperty("/onto/home/detail", this._netDetail(n));
			// a golden record known only by its ID: read its name and quality once (the list search, one row)
			if (n.kind === "golden" && n.label === n.masterId) {
				var that = this, dom = (this._netGraph || {}).dom;
				GM.search(dom, n.masterId).then(function (res) {
					var r = (res.rows || []).filter(function (x) { return x.id === n.masterId; })[0];
					if (!r) { return; }
					n.label = r.name; n.q = pct(r.quality); (that._netNames || {})[id] = r.name;
					n.sub = that.text("net.lGolden") + (n.q === null ? "" : " · " + that.text("onto.home.quality") + " " + n.q + "%");
					that._rows = that._rows || {}; that._rows[dom + "\u001f" + r.id] = r;
					net.setSelected(id);
					if (m.getProperty("/onto/home/sel") === "n:" + id) { m.setProperty("/onto/home/detail", that._netDetail(n)); }
				}, function () { /* the name stays the ID */ });
			}
		},
		_netDetail: function (n) {
			var T = this.text.bind(this), links = this.byId("net").linksOf(n.id), kinds = { dup: 0, shared: 0, problem: 0 },
				icon = { domain: "sap-icon://database", golden: "sap-icon://product", incoming: "sap-icon://inbox", value: "sap-icon://map", rule: "sap-icon://warning2" }[n.kind];
			links.forEach(function (l) { if (kinds[l.kind] !== undefined) { kinds[l.kind]++; } });
			var facts = [];
			if (n.kind === "golden" || n.kind === "incoming") {
				facts.push({ label: T("onto.home.quality"), value: n.q === null || n.q === undefined ? "—" : n.q + "%", state: n.q !== null && n.q !== undefined && n.q < 80 ? "Error" : "None" });
				facts.push({ label: T("net.fDup"), value: String(kinds.dup), state: kinds.dup ? "Warning" : "None" });
				facts.push({ label: T("net.fShared"), value: String(kinds.shared), state: kinds.shared ? "Warning" : "None" });
				facts.push({ label: T("net.fProblems"), value: String(kinds.problem), state: kinds.problem ? "Error" : "None" });
			} else if (n.n) {
				facts.push({ label: n.kind === "rule" ? T("net.fHeld") : n.kind === "value" ? T("net.fSharing") : T("onto.home.fGolden"), value: whole.format(n.n), state: "None" });
			}
			var action = "", act = null;
			if (n.kind === "golden" && n.masterId) { action = T("onto.home.toRecord"); act = { route: "golden", id: n.masterId }; }
			else if (n.kind === "incoming" && n.held) { action = T("net.toHeld"); act = { route: "quarantine", id: n.sourceKey }; }
			else if (n.kind === "rule") { action = T("net.toQuarantine"); act = { route: "quarantine" }; }
			var pair = links.filter(function (l) { return l.kind === "dup"; })[0], pairEdge = pair && (this._netGraph.edges || []).filter(function (e) { return e.kind === "dup" && (e.a === n.id || e.b === n.id); })[0];
			if (!act && pairEdge) { action = T("net.toPair"); act = { route: "matches", id: pairEdge.pairId }; }
			this._netAct = act;
			var order = { dup: 0, problem: 1, shared: 2, member: 3 };
			return { kind: n.sub || "", title: n.label || n.id, icon: icon, facts: facts, action: action, net: true,
				listTitle: links.length ? T("net.linksTitle", [whole.format(links.length)]) : "",
				items: links.sort(function (a, b) { return order[a.kind] - order[b.kind]; }).slice(0, 120).map(function (l) {
					return { id: "n:" + l.id, title: l.node.label || l.id, info: l.label || "", desc: l.node.sub || "",
						icon: { dup: "sap-icon://chain-link", shared: "sap-icon://map", problem: "sap-icon://warning2", member: "sap-icon://database" }[l.kind] };
				}) };
		},
		_netAction: function () {
			var a = this._netAct, D = this._D((this._netGraph || {}).dom);
			if (!a) { return; }
			if (a.route === "golden") { if (D && D.repo) { this.router().navTo("goldenRecord", { repo: D.repo, id: a.id }); } else { MessageToast.show(this.text("net.noRepo")); } return; }
			this.router().navTo(a.route, a.id ? { id: a.id } : {});
		}
	};
});
