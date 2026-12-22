/* Ontology: the network view (openspec/changes/ontology-helicopter-view §8, §9) — one domain's golden records in their
   groups (controller/OntologyGroups.js) and, when the user turns them on, what needs a steward: possible duplicates (the first page of Match review's open pairs), records failing a data
   quality rule (the first page of the quarantine, with every rule's count), golden records sharing a value (the
   domain's map, never the value itself), all meeting on the same record nodes. One page read each, only when turned on
   (rule 17). Mixed into Ontology.controller.js (CLAUDE.md rule 18). */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/goldenMap", "sap/m/MessageToast"], function (api, GM, MessageToast) {
	"use strict";

	var PAIRS = 150, HELD = 80, GROUPS = 40, PER_GROUP = 12,
		whole = new Intl.NumberFormat("en-US"),
		compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

	function pct(q) { return q === null || q === undefined || q === "" ? null : (q <= 1 ? Math.round(q * 100) : Math.round(q)); }

	return {
		_netInit: function () {
			var m = this.viewModel(), saved = (this._saved = this._saved || {}).net = (this._saved || {}).net || {};
			this._at = { dom: "", groups: [] };
			this._grp = null;
			this._over = {};
			m.setProperty("/onto/home/net", { domain: "", open: false, set: Object.assign({ dup: false, shared: false, problem: false, labels: true }, saved.set || {}), kpi: null, fields: [], by1: "", by2: "", legend: this._netLegend(), busy: false, path: [], here: "" });
			this._crumbs();
			this.byId("net").setTexts({ links: this.text("net.links") });
			this._netSet();
			this._netDraw();
		},
		_netLegend: function () {
			var T = this.text.bind(this);
			var set = this.viewModel().getProperty("/onto/home/net/set") || {}, dot = "sap-icon://circle-task-2";
			return [{ color: "#0070f2", text: T("net.lDomain"), icon: dot }, { color: "#23808f", text: T("grp.repo"), icon: dot }, { color: "#3fa38c", text: T("heli.group"), icon: dot },
				{ color: "#5fa3d9", text: T("net.lGolden"), icon: dot }, { color: "#d9485f", text: T("net.lLow"), icon: "sap-icon://circle-task" }]
				.concat(set.dup || set.problem ? [{ color: "#8c7ae6", text: T("net.lIncoming"), icon: dot }] : [], set.shared ? [{ color: "#e39a5c", text: T("net.lValue"), icon: dot }] : [],
					set.problem ? [{ color: "#d9707a", text: T("net.lRule"), icon: "sap-icon://warning2" }] : [], set.dup ? [{ color: "#d47fae", text: T("net.lDup"), icon: "sap-icon://chain-link" }] : []);
		},
		_netSave: function () {
			var m = this.viewModel();
			this._saved = this._saved || {};
			this._saved.net = { set: m.getProperty("/onto/home/net/set"), by: (this._saved.net || {}).by || {} };
			this._viewSave();
		},
		_netSet: function () { this.byId("net").setSettings(Object.assign({}, this.viewModel().getProperty("/onto/home/net/set"))); },

		/* a kind turned on is read the first time; turned off, its links and nodes go */
		onNetSet: function () { this._netSet(); this._netSave(); this._netOver(); },
		onNetFit: function () { this.byId("net").fit(); },
		onNetZoomIn: function () { this.byId("net").zoom(1.3); },
		onNetZoomOut: function () { this.byId("net").zoom(1 / 1.3); },
		onNetRelayout: function () { this.byId("net").relayout(); },
		onNetReload: function () { if (this._grp) { this._maps = {}; this._grpMaps = {}; this._netLoad(); } },

		/* the opened repository's groups and newest records side by side, then what is turned on */
		_netLoad: function () {
			var that = this, m = this.viewModel(), dom = m.getProperty("/onto/home/net/domain"), D = this._D(dom), seq = this._netSeq = (this._netSeq || 0) + 1;
			if (!D) { return Promise.resolve(); }
			m.setProperty("/onto/home/net/busy", true);
			return Promise.all([this._grpLoad(dom, m.getProperty("/onto/home/net/set/shared")).catch(function (e) { MessageToast.show(api.message(e, that.lang() === "ar")); return that._maps[dom] || {}; }),
				this._grpFirst(dom).catch(function () { return { rows: [] }; })]).then(function (r) {
				if (seq !== that._netSeq) { return null; }
				that._grpStart(D, r[0] || {}, r[1]);
				that._over = {};
				that._at.groups = [];
				that._netDraw();
				that._crumbs();
				m.setProperty("/onto/home/net/busy", false);
				return that._netOver();
			});
		},
		_netOver: function () {
			var that = this, m = this.viewModel(), G = this._grp, set = m.getProperty("/onto/home/net/set"), O = this._over = this._over || {}, reads = [];
			if (!G) { return Promise.resolve(); }
			var read = function (k, p) { reads.push(p.then(function (r) { O[k] = r; }, function () { O[k] = false; })); };
			if (set.dup && !O.pairs) { read("pairs", api.get("api/v1/stewardship/" + G.dom + "/pairs", { limit: PAIRS })); }
			if (set.problem && !O.held) { read("held", api.get("api/v1/stewardship/" + G.dom + "/quarantine", { limit: HELD })); }
			if (set.shared && !O.shared) { read("shared", this._grpLoad(G.dom, true)); }
			m.setProperty("/onto/home/net/busy", reads.length > 0);
			return Promise.all(reads).then(function () {
				if (G !== that._grp) { return; }
				m.setProperty("/onto/home/net/busy", false);
				that._netDraw();
			});
		},
		_netDraw: function () {
			var O = this._over || {}, set = this.viewModel().getProperty("/onto/home/net/set");
			this._netBuild((this._grp || {}).D, set.dup ? O.pairs : null, set.problem ? O.held : null, set.shared ? O.shared || {} : {});
		},
		/* a record found by the search: into the network, under its group, picked */
		_netShowRecord: function (dom, r) {
			var that = this, m = this.viewModel(), ready = Promise.resolve();
			if (!this._grp || this._grp.dom !== dom) {
				m.setProperty("/onto/home/net/domain", dom);
				m.setProperty("/onto/home/detail", null);
				ready = this._netLoad();
			}
			ready.then(function () {
				if (!that._grp || that._grp.dom !== dom) { return; }
				that._grp.loose[r.id] = r;
				that._at.groups = [];
				that._crumbs();
				that._rows = that._rows || {}; that._rows[dom + "\u001f" + r.id] = r;
				that._netDraw();
				setTimeout(function () { that.onNetSelect("g:" + r.id); }, 400);
			});
		},
		_ruleText: function (k) { var B = this.getOwnerComponent().bundle; return B && B.hasText("go.dq." + k) ? this.text("go.dq." + k) : String(k || "").replace(/_/g, " "); },
		_netBuild: function (D, pairs, held, map) {
			var that = this, T = this.text.bind(this), nodes = {}, edges = [], names = this._netNames = this._netNames || {}, dom = D ? D.key : "",
				add = function (n) { var o = nodes[n.id]; if (o) { Object.keys(n).forEach(function (k) { if (n[k] !== undefined && n[k] !== null && n[k] !== "") { o[k] = n[k]; } }); return o; } nodes[n.id] = n; return n; },
				rec = function (side) {
					var golden = side.kind === "golden" || (!side.sourceKey && side.masterId), id = golden ? "g:" + side.masterId : "n:" + side.sourceKey, q = pct(side.quality);
					if (side.name) { names[id] = side.name; }
					return add({ id: id, kind: golden ? "golden" : "incoming", label: side.name || names[id] || (golden ? side.masterId : side.sourceKey), q: q,
						masterId: side.masterId || null, sourceKey: side.sourceKey || null, source: side.sourceSystem || null,
						sub: (golden ? T("net.lGolden") : T("net.lIncoming") + (side.sourceSystem ? " · " + side.sourceSystem.toUpperCase() : "")) + (q === null ? "" : " · " + T("onto.home.quality") + " " + q + "%") });
				};
			this._walkBuild(add, edges);
			var hubTo = this._grp ? "" : "root", inside = this._at.groups.length > 0;
			if (this._grp) { this._grpBuild(add, edges); }
			// possible duplicates
			((pairs || {}).items || []).forEach(function (p) {
				if (!p.left || !p.right) { return; }
				if (inside && !nodes["g:" + p.left.masterId] && !nodes["g:" + p.right.masterId]) { return; }  // only what touches the group the user is in
				var a = rec(p.left), b = rec(p.right), pr = p.probability === null || p.probability === undefined ? null : Math.round(p.probability * 100);
				edges.push({ a: a.id, b: b.id, kind: "dup", label: pr === null ? T("net.eDup") : T("net.eDupP", [pr]), pairId: p.pairId });
			});
			// data quality problems: a hub per rule with its full count, the page's held records around it
			var byRule = inside ? {} : (held || {}).byRule || {};
			Object.keys(byRule).forEach(function (k) {
				if (!k || !byRule[k]) { return; }
				add({ id: "q:" + k, kind: "rule", label: that._ruleText(k), n: byRule[k], short: compact.format(byRule[k]), rule: k, sub: T("net.qSub", [whole.format(byRule[k])]) });
				edges.push({ a: "q:" + k, b: hubTo, kind: "member" });
			});
			(inside ? [] : (held || {}).items || []).forEach(function (h) {
				var fails = Array.isArray(h.dqFailures) ? h.dqFailures : [];
				var n = rec({ kind: "source", sourceKey: h.sourceKey, sourceSystem: h.sourceSystem, name: h.name || h.sourceId, quality: h.quality });
				n.held = true;
				fails.forEach(function (k) {
					if (!nodes["q:" + k]) {
						add({ id: "q:" + k, kind: "rule", label: that._ruleText(k), n: 1, short: "1", rule: k, sub: "" });
						edges.push({ a: "q:" + k, b: hubTo, kind: "member" });
					}
					edges.push({ a: n.id, b: "q:" + k, kind: "problem", label: that._ruleText(k) });
				});
			});
			// shared values: the largest groups, a hub each (the attribute, never the value)
			var shared = map.shared || {}, field = map.sharedField ? this._label(dom, map.sharedField) : T("heli.value"), groups = {};
			Object.keys(shared).forEach(function (id) { var g = shared[id][0]; (groups[g] = groups[g] || { size: shared[id][1], ids: [] }).ids.push(id); });
			Object.keys(groups).sort(function (a, b) { return groups[b].size - groups[a].size || (+a - +b); }).slice(0, GROUPS).forEach(function (g, i) {
				var G = groups[g];
				if (inside && !G.ids.some(function (mid) { return nodes["g:" + mid]; })) { return; }
				var hub = add({ id: "v:" + g, kind: "value", label: T("net.vLabel", [field, i + 1]), n: G.size, short: String(G.size), field: field,
					sub: T("net.vSub", [whole.format(G.size), field]) });
				edges.push({ a: hub.id, b: hubTo, kind: "member" });
				G.ids.sort().slice(0, PER_GROUP).forEach(function (mid) {
					var row = (that._rows || {})[dom + "\u001f" + mid];
					var n = rec({ kind: "golden", masterId: mid, name: row ? row.name : null, quality: row ? row.quality : null });
					edges.push({ a: n.id, b: hub.id, kind: "shared", label: T("net.eShared", [field]) });
				});
			});
			var list = Object.keys(nodes).map(function (k) { return nodes[k]; }), leg = this._netLegend();
			this.viewModel().setProperty("/onto/home/net/legend", leg);
			this._netGraph = { nodes: list, edges: edges, dom: dom };
			this.byId("net").setGraph({ nodes: list, edges: edges });
			var over = this._over || {}, set = this.viewModel().getProperty("/onto/home/net/set");
			this.viewModel().setProperty("/onto/home/net/kpi", Object.assign(this._grpKpi(), {
				shown: [set.dup && pairs ? T("grp.oDup", [whole.format((pairs.items || []).length), whole.format(pairs.total || 0)]) : "", set.problem && held ? T("grp.oHeld", [whole.format((held.items || []).length), whole.format(held.total || 0)]) : "",
					set.shared ? T("grp.oShared", [whole.format(Math.min(GROUPS, Object.keys(groups).length)), whole.format(Object.keys(groups).length)]) : ""].filter(Boolean).join("\n"),
				missing: [set.dup && over.pairs === false ? T("net.noPairs") : "", set.problem && over.held === false ? T("net.noHeld") : ""].filter(Boolean).join(" "),
				rules: Object.keys(byRule).sort(function (a, b) { return byRule[b] - byRule[a]; }).slice(0, 8).map(function (k) {
					return { id: "q:" + k, title: that._ruleText(k), info: whole.format(byRule[k]), icon: "sap-icon://warning2" };
				})
			}));
		},

		onNetItem: function (e) { this.onNetSelect(e.getSource().getBindingContext("view").getProperty("id")); },
		/* a node picked on the network or in a list */
		onNetSelect: function (e) {
			var id = typeof e === "string" ? e : e.getParameter("key"), m = this.viewModel(), net = this.byId("net");
			m.setProperty("/onto/home/sel", id ? "n:" + id : "");
			if (id && this._grpReveal) { this._grpReveal(id); }
			net.setSelected(id || "");
			if (!id) { m.setProperty("/onto/home/detail", null); return; }
			m.setProperty("/onto/home/tab", "details");
			var n = net.node(id);
			if (!n) { return; }
			m.setProperty("/onto/home/detail", this._netDetail(n));
			// a step further: the node gives way to what is in it; else the view glides to the node
			if (this._walk(n)) { return; }
			if (n.kind === "group") { this._detailAgain(id); } else { net.flyToNode(id); }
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
		/* the picked node's panel after the drawing changed under it; a node that went leaves the panel */
		_detailAgain: function (id) {
			var m = this.viewModel(), net = this.byId("net"), n = net.node(id);
			if (m.getProperty("/onto/home/sel") !== "n:" + id) { return; }
			net.setSelected(n ? id : "");
			m.setProperty("/onto/home/detail", n ? this._netDetail(n) : null);
		},
		_grpMore: function (id) {
			var that = this;
			this._grpOpen(id).then(function () { that._detailAgain(id); });
		},
		_netDetail: function (n) {
			if (n.kind === "group") { return this._grpDetail(n); }
			var T = this.text.bind(this), links = this.byId("net").linksOf(n.id), kinds = { dup: 0, shared: 0, problem: 0 },
				icon = { root: "sap-icon://overview-chart", domain: "sap-icon://database", repo: "sap-icon://folder-full", golden: "sap-icon://product", incoming: "sap-icon://inbox", value: "sap-icon://map", rule: "sap-icon://warning2" }[n.kind];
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
			var order = { dup: 0, problem: 1, shared: 2, member: 3, "in": 4 };
			return { kind: n.sub || "", title: n.label || n.id, icon: icon, facts: facts, action: action, net: true,
				listTitle: links.length ? T("net.linksTitle", [whole.format(links.length)]) : "",
				items: links.sort(function (a, b) { return order[a.kind] - order[b.kind]; }).slice(0, 120).map(function (l) {
					return { id: "n:" + l.id, title: l.node.label || l.id, info: l.label || "", desc: l.node.sub || "",
						icon: { dup: "sap-icon://chain-link", shared: "sap-icon://map", problem: "sap-icon://warning2", member: "sap-icon://group-2", "in": l.node.kind === "golden" ? "sap-icon://product" : "sap-icon://group-2" }[l.kind] };
				}) };
		},
		_netAction: function () {
			var a = this._netAct, D = this._D((this._netGraph || {}).dom);
			if (!a) { return; }
			if (a.route === "more") { this._grpMore(a.id); return; }
			if (a.route === "golden") { if (D && D.repo) { this.router().navTo("goldenRecord", { repo: D.repo, id: a.id }); } else { MessageToast.show(this.text("net.noRepo")); } return; }
			this.router().navTo(a.route, a.id ? { id: a.id } : {});
		}
	};
});
