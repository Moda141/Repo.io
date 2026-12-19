/*
 * DomainNetwork — the ontology page (openspec/changes/ontology-workspaces): Repo.io as one network you walk through.
 * The ontology sits at the centre; each domain is a hub in its own colour, its repositories around it, and the source
 * systems feeding them on the outside. Opening a repository brings its golden records in around it, opening a record
 * brings its source records; the camera moves to what was opened. Hovering a node shows its card; picking it lights
 * its neighbourhood. Plain SVG on rings (each domain owns a sector, so the picture is orderly and stable), on the UI5
 * lifecycle.
 *
 * The control draws what it is given: the controller passes the real sources, repositories, domains and counts.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler",
	"sap/ui/core/IconPool"
], function (Control, ResizeHandler, IconPool) {
	"use strict";

	var NS = "http://www.w3.org/2000/svg", MIN = 0.4, MAX = 2.5, BRAND = "#5D36FF", SOURCE = "#8396A8";

	function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); }
	function glyph(uri) { var i = uri && IconPool.getIconInfo(uri); return i ? { ch: i.content, font: i.fontFamily } : null; }

	return Control.extend("repoio.console.control.DomainNetwork", {
		metadata: {
			properties: {
				/* { sources: [{ key, name, icon, card }], repos: [{ key, name, golden, domain, live, sources, card }],
				     domains: [{ key, name, color, icon, golden, live, card }], core: { title, sub },
				     records: [{ key, name, repo, domain, quality, card }] (an opened repository's golden records),
				     sourceRecords: [{ key, name, record, source, card }] (an opened record's source records),
				     card: one row list per node: [{ label, value }] (the controller's words) } */
				river: { type: "object", defaultValue: {} },
				/* the picked node: "s:<source>", "r:<repository>", "d:<domain>" */
				selected: { type: "string", defaultValue: "" },
				/* the node the camera moves to (the last one opened) */
				focus: { type: "string", defaultValue: "" },
				query: { type: "string", defaultValue: "" },
				/* the card's type labels: { s, r, d, c, g, x } */
				kinds: { type: "object", defaultValue: {} },
				/* the rings' names: { d, r, g, s } */
				rings: { type: "object", defaultValue: {} },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: { select: { parameters: { key: { type: "string" } } } }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioNet").attr("role", "img").attr("aria-label", c.getAriaLabel()).openEnd();
				rm.openStart("div").class("repoioNetStage").openEnd().close("div");
				rm.openStart("div").class("repoioNetCard").attr("aria-hidden", "true").openEnd().close("div");
				rm.close("div");
			}
		},

		setRiver: function (v) { this.setProperty("river", v, true); this._dirty = true; this._draw(); return this; },
		setFocus: function (v) { this.setProperty("focus", v, true); this._toFocus(); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._mark(); return this; },
		setQuery: function (v) { this.setProperty("query", v, true); this._mark(); return this; },

		onAfterRendering: function () {
			var that = this, el = this.getDomRef();
			this._z = this._z || { k: 1, x: 0, y: 0 };
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._dirty = true; that._draw(); }); }
			el.addEventListener("mouseleave", function () { that._hover = ""; that._mark(); that._hideCard(); });
			el.addEventListener("wheel", function (e) { e.preventDefault(); that.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
			el.addEventListener("pointerdown", function (e) {
				if (e.target.closest(".repoioNetNode")) { return; }
				var x0 = e.clientX, y0 = e.clientY, z0 = { x: that._z.x, y: that._z.y };
				el.classList.add("repoioNetPan"); el.classList.remove("repoioNetAnim");
				var mv = function (m) { that._z.x = z0.x + m.clientX - x0; that._z.y = z0.y + m.clientY - y0; that._apply(); },
					up = function () { el.classList.remove("repoioNetPan"); window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
				window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
			});
			this._dirty = true;
			this._draw();
		},
		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } },

		zoom: function (f) { this._z.k = Math.max(MIN, Math.min(MAX, this._z.k * f)); this._apply(); },
		fit: function () { this._anim(); this._z = { k: 1, x: 0, y: 0 }; this._apply(); },
		_anim: function () { var el = this.getDomRef(); if (el) { el.classList.add("repoioNetAnim"); } },
		_apply: function () {
			var g = this.getDomRef() && this.getDomRef().querySelector(".repoioNetWorld"), c = this._c || { x: 0, y: 0 }, z = this._z;
			// a CSS transform, so moving to an opened node can glide (.repoioNetAnim)
			if (g) { g.style.transform = "translate(" + (z.x + c.x) + "px," + (z.y + c.y) + "px) scale(" + z.k + ") translate(" + -c.x + "px," + -c.y + "px)"; }
			this._hideCard();
		},
		/* the camera to the opened node, a little closer */
		_toFocus: function () {
			var id = this.getFocus(), n = id && this._G && this._G.by[id], c = this._c;
			if (!n || !c) { return; }
			var k = Math.max(this._z.k, id.charAt(0) === "c" ? 1 : 1.3);
			this._anim();
			this._z = { k: k, x: -(n.x - c.x) * k, y: -(n.y - c.y) * k };
			this._apply();
		},

		/* the graph: nodes and edges from the river data */
		_graph: function () {
			var R = this.getRiver() || {}, nodes = [], edges = [], by = {};
			var add = function (n) { by[n.id] = n; nodes.push(n); };
			add({ id: "c:core", kind: "c", name: (R.core || {}).title, sub: (R.core || {}).sub, color: BRAND, r: 34, icon: "sap-icon://overview-chart", card: [] });
			var maxG = Math.max.apply(null, (R.repos || []).map(function (r) { return r.golden || 0; }).concat((R.domains || []).map(function (d) { return d.golden || 0; }), [1]));
			(R.domains || []).forEach(function (d) {
				add({ id: "d:" + d.key, kind: "d", name: d.name, color: d.color, dom: d.key, r: 22 + 14 * Math.sqrt((d.golden || 0) / maxG), icon: d.icon, live: d.live, card: d.card || [] });
				edges.push({ a: "c:core", b: "d:" + d.key, len: 220, dom: d.key });
			});
			(R.repos || []).forEach(function (r) {
				add({ id: "r:" + r.key, kind: "r", name: r.name, color: (by["d:" + r.domain] || {}).color || BRAND, dom: r.domain, r: 11 + 9 * Math.sqrt((r.golden || 0) / maxG),
					icon: "sap-icon://database", live: r.live, card: r.card || [] });
				edges.push({ a: "d:" + r.domain, b: "r:" + r.key, len: 80, dom: r.domain });
			});
			(R.sources || []).forEach(function (s) {
				add({ id: "s:" + s.key, kind: "s", name: s.name, color: SOURCE, r: 8, icon: s.icon, card: s.card || [] });
			});
			(R.repos || []).forEach(function (r) {
				(r.sources || []).forEach(function (k) { if (by["s:" + k]) { edges.push({ a: "r:" + r.key, b: "s:" + k, len: 70, dom: r.domain }); } });
			});
			// an opened repository's golden records, and an opened record's source records
			(R.records || []).forEach(function (g) {
				if (!by["r:" + g.repo]) { return; }
				add({ id: "g:" + g.key, kind: "g", name: g.name, color: by["r:" + g.repo].color, dom: g.domain, parent: "r:" + g.repo, r: 7, icon: "sap-icon://customer", card: g.card || [] });
				edges.push({ a: "r:" + g.repo, b: "g:" + g.key, len: 64, dom: g.domain });
			});
			(R.sourceRecords || []).forEach(function (x) {
				if (!by["g:" + x.record]) { return; }
				add({ id: "x:" + x.key, kind: "x", name: x.name, color: SOURCE, dom: by["g:" + x.record].dom, parent: "g:" + x.record, r: 5, icon: x.icon, card: x.card || [] });
				edges.push({ a: "g:" + x.record, b: "x:" + x.key, len: 46, dom: by["g:" + x.record].dom });
				if (by["s:" + x.source]) { edges.push({ a: "x:" + x.key, b: "s:" + x.source, len: 0, dom: "", ghost: true }); }
			});
			return { nodes: nodes, edges: edges, by: by };
		},

		/* the rings, from the centre out: the ontology, its domains, their repositories, an opened repository's golden
		   records (and an opened record's source records), the source systems. Each domain owns a sector; everything of
		   that domain sits in it, so the picture is the same every time and nothing overlaps. */
		_layout: function (G, w, h) {
			var cx = w / 2, cy = h / 2 - 10, doms = G.nodes.filter(function (n) { return n.kind === "d"; }), nd = Math.max(doms.length, 1),
				sector = 2 * Math.PI / nd, open = G.nodes.some(function (n) { return n.kind === "g"; }),
				R = { d: 150, r: 270, g: 390, x: 470, s: open ? 560 : 400 },
				scale = Math.max(0.55, Math.min(1.35, (Math.min(w, h) / 2 - 30) / (R.s + 40))),
				at = function (n, a, r) { n.a = a; n.x = cx + r * scale * Math.cos(a); n.y = cy + r * scale * Math.sin(a); };
			this._rings = { cx: cx, cy: cy, gap: sector / 2, list: [["d", R.d], ["r", R.r]].concat(open ? [["g", R.g]] : []).concat([["s", R.s]]).map(function (x) { return { k: x[0], r: x[1] * scale }; }) };
			G.nodes.forEach(function (n) { if (n.kind === "c") { n.x = cx; n.y = cy; n.a = 0; } });
			doms.forEach(function (d, i) { at(d, -Math.PI / 2 + i * sector, R.d); });
			// repositories spread inside their domain's sector
			doms.forEach(function (d) {
				var rs = G.nodes.filter(function (n) { return n.kind === "r" && n.dom === d.dom; }), span = Math.min(sector * 0.7, 0.32 * (rs.length - 1));
				rs.forEach(function (r, i) { at(r, d.a - span / 2 + (rs.length > 1 ? span * i / (rs.length - 1) : span / 2), R.r); });
			});
			// an opened repository's records on an arc around its angle, in two rows so their names fit
			G.nodes.filter(function (n) { return n.kind === "r"; }).forEach(function (r) {
				var gs = G.nodes.filter(function (n) { return n.kind === "g" && n.parent === r.id; }), step = 0.12, span = Math.min(sector * 0.95, step * (gs.length - 1));
				gs.forEach(function (g, i) { at(g, r.a - span / 2 + (gs.length > 1 ? span * i / (gs.length - 1) : span / 2), R.g + (i % 2) * 44); });
			});
			G.nodes.filter(function (n) { return n.kind === "g"; }).forEach(function (g) {
				var xs = G.nodes.filter(function (n) { return n.kind === "x" && n.parent === g.id; });
				xs.forEach(function (x, i) { at(x, g.a + (i - (xs.length - 1) / 2) * 0.07, R.x + 34); });
			});
			// a source system at the middle of the repositories it feeds; systems on the same angle step apart
			var taken = [];
			G.nodes.filter(function (n) { return n.kind === "s"; }).forEach(function (s) {
				var feeds = G.edges.filter(function (e) { return e.b === s.id && e.a.charAt(0) === "r"; }).map(function (e) { return G.by[e.a].a; }),
					a = feeds.length ? Math.atan2(feeds.reduce(function (t, v) { return t + Math.sin(v); }, 0), feeds.reduce(function (t, v) { return t + Math.cos(v); }, 0)) : Math.PI / 2;
				while (taken.some(function (t) { return Math.abs(Math.atan2(Math.sin(t - a), Math.cos(t - a))) < 0.16; })) { a += 0.17; }
				taken.push(a);
				at(s, a, R.s);
			});
		},

		_draw: function () {
			var el = this.getDomRef(), stage = el && el.querySelector(".repoioNetStage");
			if (!stage) { return; }
			var w = el.clientWidth || 900, h = el.clientHeight || 560;
			this._c = { x: w / 2, y: h / 2 };
			if (this._dirty || !this._G) { this._G = this._graph(); this._layout(this._G, w, h); this._dirty = false; }
			var G = this._G, out = [];
			out.push("<svg xmlns='" + NS + "' width='" + w + "' height='" + h + "' class='repoioNetSvg' direction='ltr'><g class='repoioNetWorld'>");
			var RG = this._rings, names = this.getRings() || {};
			RG.list.forEach(function (r) {
				out.push("<circle cx='" + RG.cx + "' cy='" + RG.cy + "' r='" + r.r + "' class='repoioNetRingGuide'/>");
				// the ring's name between two domains (each domain sits mid-sector)
				var la = -Math.PI / 2 + RG.gap;
				if (names[r.k]) { out.push("<text x='" + (RG.cx + (r.r + 4) * Math.cos(la)) + "' y='" + (RG.cy + (r.r + 4) * Math.sin(la)) + "' class='repoioNetRingName'>" + esc(names[r.k]) + "</text>"); }
			});
			G.edges.forEach(function (e) {
				var A = G.by[e.a], B = G.by[e.b];
				out.push("<line x1='" + A.x + "' y1='" + A.y + "' x2='" + B.x + "' y2='" + B.y + "' class='repoioNetEdge" + (e.a === "c:core" ? " repoioNetSpoke" : "") + (e.ghost ? " repoioNetGhost" : "") +
					"' data-a='" + esc(e.a) + "' data-b='" + esc(e.b) + "'" + (e.a === "c:core" ? " stroke='" + esc(B.color) + "'" : "") + "/>");
			});
			G.nodes.forEach(function (n) {
				var g = glyph(n.icon);
				out.push("<g class='repoioNetNode repoioNetNode-" + n.kind + (n.live === false ? " repoioNetDraft" : "") + "' data-node='" + esc(n.id) + "' tabindex='" + (n.kind === "c" ? -1 : 0) +
					"' role='button' aria-label='" + esc(n.name) + "' style='--nc:" + esc(n.color) + "'>");
				if (n.kind === "c") { out.push("<circle cx='" + n.x + "' cy='" + n.y + "' r='" + (n.r + 12) + "' class='repoioNetHalo'/>"); }
				out.push("<circle cx='" + n.x + "' cy='" + n.y + "' r='" + (n.r + 6) + "' class='repoioNetRing'/>");
				out.push("<circle cx='" + n.x + "' cy='" + n.y + "' r='" + n.r + "' class='repoioNetDot'/>");
				if (g && n.r >= 18) { out.push("<text x='" + n.x + "' y='" + (n.y + 6) + "' class='repoioNetGlyph' style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</text>"); }
				out.push("<text x='" + n.x + "' y='" + (n.y + n.r + 15) + "' class='repoioNetLabel'>" + esc(n.name) + "</text>");
				out.push("</g>");
			});
			out.push("</g></svg>");
			stage.innerHTML = out.join("");
			// the nodes were drawn again: the one under the pointer gets no mouseleave, so nothing stays hovered
			this._hover = ""; this._hideCard();
			var that = this;
			stage.querySelectorAll(".repoioNetNode").forEach(function (gEl) {
				var id = gEl.getAttribute("data-node");
				if (id === "c:core") { return; }
				var go = function () { that.fireSelect({ key: id }); };
				gEl.addEventListener("click", go);
				gEl.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
				gEl.addEventListener("mouseenter", function () { that._hover = id; that._mark(); that._showCard(id); });
				gEl.addEventListener("focus", function () { that._showCard(id); });
				gEl.addEventListener("mouseleave", function () { that._hover = ""; that._mark(); that._hideCard(); });
				gEl.addEventListener("blur", function () { that._hideCard(); });
			});
			this._apply();
			this._mark();
			if (this.getFocus()) { this._toFocus(); }
		},

		/* the hover card: the node's type, name and figures, beside the node */
		_showCard: function (id) {
			var el = this.getDomRef(), card = el && el.querySelector(".repoioNetCard"), n = this._G && this._G.by[id], dot = el && el.querySelector("[data-node='" + id + "'] .repoioNetDot");
			if (!card || !n || !dot) { return; }
			var g = glyph(n.icon), K = this.getKinds() || {};
			card.innerHTML = "<div class='repoioNetCardHead'><span class='repoioNetCardIcon' style='--nc:" + esc(n.color) + "'>" + (g ? "<span style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</span>" : "") +
				"</span><span><span class='repoioNetCardKind'>" + esc(K[n.kind] || "") + "</span><span class='repoioNetCardName'>" + esc(n.name) + "</span></span></div>" +
				(n.card.length ? "<div class='repoioNetCardRows'>" + n.card.map(function (r) { return "<div><span>" + esc(r.label) + "</span><b>" + esc(r.value) + "</b></div>"; }).join("") + "</div>" : "");
			var b = dot.getBoundingClientRect(), o = el.getBoundingClientRect(), x = b.right - o.left + 12, y = b.top - o.top;
			card.style.display = "block";
			if (x + card.offsetWidth > el.clientWidth - 8) { x = b.left - o.left - card.offsetWidth - 12; }
			card.style.left = Math.max(8, x) + "px";
			card.style.top = Math.max(8, Math.min(y, el.clientHeight - card.offsetHeight - 8)) + "px";
		},
		_hideCard: function () { var c = this.getDomRef() && this.getDomRef().querySelector(".repoioNetCard"); if (c) { c.style.display = "none"; } },

		/* the picked (or hovered) node and its neighbours stay lit; a filter dims what does not match */
		_mark: function () {
			var el = this.getDomRef(), G = this._G;
			if (!el || !G) { return; }
			var key = this._hover || this.getSelected(), q = (this.getQuery() || "").trim().toLowerCase(), on = {};
			if (key) {
				on[key] = true;
				G.edges.forEach(function (e) { if (e.a === key) { on[e.b] = true; } if (e.b === key) { on[e.a] = true; } });
				// a domain lights its whole cluster, sources included
				if (key.charAt(0) === "d") { G.edges.forEach(function (e) { if (on[e.a] && e.a.charAt(0) === "r") { on[e.b] = true; } }); }
				on["c:core"] = true;
			}
			el.querySelectorAll(".repoioNetNode").forEach(function (g) {
				var id = g.getAttribute("data-node"), name = (g.getAttribute("aria-label") || "").toLowerCase();
				g.classList.toggle("repoioNetOn", id === this.getSelected());
				g.classList.toggle("repoioNetDim", id !== "c:core" && ((!!key && !on[id]) || (!!q && name.indexOf(q) < 0)));
			}, this);
			el.querySelectorAll(".repoioNetEdge").forEach(function (l) {
				l.classList.toggle("repoioNetDim", !!key && !(on[l.getAttribute("data-a")] && on[l.getAttribute("data-b")]));
			});
		}
	});
});
