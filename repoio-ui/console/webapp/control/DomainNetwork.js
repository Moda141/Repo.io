/*
 * DomainNetwork — the ontology's home view (openspec/changes/ontology-workspaces, "Overview"): Repo.io as one network.
 * The ontology sits at the centre; each domain is a hub in its own colour, its repositories around it, and the source
 * systems feeding them on the outside (a source feeding two domains sits between them). Hovering a node shows its
 * card; picking it lights its neighbourhood. Plain SVG with a small force layout, drawn on the UI5 lifecycle.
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
				     card: one row list per node: [{ label, value }] (the controller's words) } */
				river: { type: "object", defaultValue: {} },
				/* the picked node: "s:<source>", "r:<repository>", "d:<domain>" */
				selected: { type: "string", defaultValue: "" },
				query: { type: "string", defaultValue: "" },
				/* the card's type labels: { s, r, d, c } */
				kinds: { type: "object", defaultValue: {} },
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

		setRiver: function (v) { this.setProperty("river", v, true); this._pos = null; this._draw(); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._mark(); return this; },
		setQuery: function (v) { this.setProperty("query", v, true); this._mark(); return this; },

		onAfterRendering: function () {
			var that = this, el = this.getDomRef();
			this._z = this._z || { k: 1, x: 0, y: 0 };
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._pos = null; that._draw(); }); }
			el.addEventListener("wheel", function (e) { e.preventDefault(); that.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
			el.addEventListener("pointerdown", function (e) {
				if (e.target.closest(".repoioNetNode")) { return; }
				var x0 = e.clientX, y0 = e.clientY, z0 = { x: that._z.x, y: that._z.y };
				el.classList.add("repoioNetPan");
				var mv = function (m) { that._z.x = z0.x + m.clientX - x0; that._z.y = z0.y + m.clientY - y0; that._apply(); },
					up = function () { el.classList.remove("repoioNetPan"); window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
				window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
			});
			this._pos = null;
			this._draw();
		},
		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } },

		zoom: function (f) { this._z.k = Math.max(MIN, Math.min(MAX, this._z.k * f)); this._apply(); },
		fit: function () { this._z = { k: 1, x: 0, y: 0 }; this._apply(); },
		_apply: function () {
			var g = this.getDomRef() && this.getDomRef().querySelector(".repoioNetWorld"), c = this._c || { x: 0, y: 0 }, z = this._z;
			if (g) { g.setAttribute("transform", "translate(" + (z.x + c.x) + " " + (z.y + c.y) + ") scale(" + z.k + ") translate(" + -c.x + " " + -c.y + ")"); }
			this._hideCard();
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
			return { nodes: nodes, edges: edges, by: by };
		},

		/* a small force layout, seeded so the same data lands in the same place */
		_layout: function (G, w, h) {
			var cx = w / 2, cy = h / 2, doms = G.nodes.filter(function (n) { return n.kind === "d"; }), seed = 7,
				rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
			G.nodes.forEach(function (n) {
				if (n.kind === "c") { n.x = cx; n.y = cy; return; }
				var hub = n.kind === "d" ? null : G.by["d:" + n.dom], i = doms.indexOf(n), a = n.kind === "d" ? -Math.PI / 2 + i * 2 * Math.PI / Math.max(doms.length, 1) : rnd() * 2 * Math.PI;
				if (n.kind === "d") { n.x = cx + 190 * Math.cos(a); n.y = cy + 190 * Math.sin(a); } else if (hub) { n.x = hub.x + 90 * Math.cos(a); n.y = hub.y + 90 * Math.sin(a); } else { n.x = cx + 320 * Math.cos(a); n.y = cy + 320 * Math.sin(a); }
				n.vx = 0; n.vy = 0;
			});
			for (var it = 0; it < 320; it++) {
				var t = 1 - it / 320;
				for (var i = 0; i < G.nodes.length; i++) {
					for (var j = i + 1; j < G.nodes.length; j++) {
						var A = G.nodes[i], B = G.nodes[j], dx = B.x - A.x, dy = B.y - A.y, d2 = dx * dx + dy * dy + 0.01, d = Math.sqrt(d2),
							f = 5200 / d2 + (d < A.r + B.r + 26 ? 0.6 : 0);
						A.vx -= f * dx / d; A.vy -= f * dy / d; B.vx += f * dx / d; B.vy += f * dy / d;
					}
				}
				G.edges.forEach(function (e) {
					var A = G.by[e.a], B = G.by[e.b], dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - e.len) * 0.04;
					A.vx += f * dx / d; A.vy += f * dy / d; B.vx -= f * dx / d; B.vy -= f * dy / d;
				});
				G.nodes.forEach(function (n) {
					if (n.kind === "c") { n.vx = n.vy = 0; return; }
					n.vx += (cx - n.x) * 0.002; n.vy += (cy - n.y) * 0.002;
					n.x += Math.max(-20, Math.min(20, n.vx)) * t; n.y += Math.max(-20, Math.min(20, n.vy)) * t; n.vx *= 0.5; n.vy *= 0.5;
				});
			}
			// spread to fill the view (labels kept inside), never past 1.8×
			var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
			G.nodes.forEach(function (n) { minX = Math.min(minX, n.x - n.r - 60); maxX = Math.max(maxX, n.x + n.r + 60); minY = Math.min(minY, n.y - n.r - 20); maxY = Math.max(maxY, n.y + n.r + 30); });
			var k = Math.min(1.8, (w * 0.9) / Math.max(maxX - minX, 1), (h * 0.78) / Math.max(maxY - minY, 1)), mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
			// a little above the middle: the dock sits at the bottom
			G.nodes.forEach(function (n) { n.x = cx + (n.x - mx) * k; n.y = cy - 28 + (n.y - my) * k; });
		},

		_draw: function () {
			var el = this.getDomRef(), stage = el && el.querySelector(".repoioNetStage");
			if (!stage) { return; }
			var w = el.clientWidth || 900, h = el.clientHeight || 560;
			this._c = { x: w / 2, y: h / 2 };
			if (!this._pos) { this._G = this._graph(); this._layout(this._G, w, h); this._pos = true; }
			var G = this._G, out = [];
			out.push("<svg xmlns='" + NS + "' width='" + w + "' height='" + h + "' class='repoioNetSvg' direction='ltr'><g class='repoioNetWorld'>");
			G.edges.forEach(function (e) {
				var A = G.by[e.a], B = G.by[e.b];
				out.push("<line x1='" + A.x + "' y1='" + A.y + "' x2='" + B.x + "' y2='" + B.y + "' class='repoioNetEdge" + (e.a === "c:core" ? " repoioNetSpoke" : "") +
					"' data-a='" + esc(e.a) + "' data-b='" + esc(e.b) + "'" + (e.a === "c:core" ? " stroke='" + esc(B.color) + "'" : "") + "/>");
			});
			G.nodes.forEach(function (n) {
				var g = glyph(n.icon), lbl = n.kind !== "s" || true;
				out.push("<g class='repoioNetNode repoioNetNode-" + n.kind + (n.live === false ? " repoioNetDraft" : "") + "' data-node='" + esc(n.id) + "' tabindex='" + (n.kind === "c" ? -1 : 0) +
					"' role='button' aria-label='" + esc(n.name) + "' style='--nc:" + esc(n.color) + "'>");
				if (n.kind === "c") { out.push("<circle cx='" + n.x + "' cy='" + n.y + "' r='" + (n.r + 12) + "' class='repoioNetHalo'/>"); }
				out.push("<circle cx='" + n.x + "' cy='" + n.y + "' r='" + (n.r + 6) + "' class='repoioNetRing'/>");
				out.push("<circle cx='" + n.x + "' cy='" + n.y + "' r='" + n.r + "' class='repoioNetDot'/>");
				if (g && n.r >= 18) { out.push("<text x='" + n.x + "' y='" + (n.y + 6) + "' class='repoioNetGlyph' style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</text>"); }
				if (lbl) { out.push("<text x='" + n.x + "' y='" + (n.y + n.r + 15) + "' class='repoioNetLabel'>" + esc(n.name) + "</text>"); }
				out.push("</g>");
			});
			out.push("</g></svg>");
			stage.innerHTML = out.join("");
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
