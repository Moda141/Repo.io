/*
 * RecordNetwork — the ontology page's network view (openspec/changes/ontology-helicopter-view §8): a domain's records
 * that matter to a steward, as a network of coloured nodes and labelled links on white. A record node (golden, or an
 * incoming source record not yet mastered), a hub for each value several golden records share (never the value, only
 * its attribute), and the domain at the centre. A record with a data problem has its own colour and names the problem;
 * a group carries a badge with how many of its records have one. Links say why two nodes meet: "possible duplicate
 * 97%", "same phone". A force layout settles over a few frames; nodes can be
 * dragged; hovering a node lights its neighbours and shows its card; zoom, pan, fit. Canvas, on the UI5 lifecycle.
 *
 * The control draws what it is given ({ nodes, edges } built by the controller from the pages it read, rule 17).
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler"
], function (Control, ResizeHandler) {
	"use strict";

	var KIND = {
			root: { c: "#0a1140", r: 24 },
			domain: { c: "#5d36ff", r: 26 },
			repo: { c: "#23808f", r: 22 },
			group: { c: "#3fa38c", r: 12 },
			golden: { c: "#5fa3d9", r: 6 },
			incoming: { c: "#8c7ae6", r: 7 },
			value: { c: "#e39a5c", r: 12 }
		},
		EDGE = { "in": "#c3ccd6", dup: "#d47fae", shared: "#e39a5c", member: "#b9c3cf" },
		LOW = "#e9730c", BAD = "#d9314a", MIN = 0.15, MAX = 6,
		FOOT = 96;  // the legend's line under the network: a fitted view keeps clear of it

	function radius(n) {
		var k = KIND[n.kind] || KIND.golden;
		if (n.kind === "group") { return k.r + Math.min(20, Math.log10((n.n || 0) + 1) * 4); }
		return n.kind === "value" ? k.r + Math.min(18, Math.sqrt(n.n || 1) * 2.2) : k.r;
	}
	function hex(c, a) {
		var v = parseInt(c.slice(1), 16);
		return "rgba(" + (v >> 16 & 255) + "," + (v >> 8 & 255) + "," + (v & 255) + "," + a + ")";
	}

	return Control.extend("repoio.console.control.RecordNetwork", {
		metadata: {
			properties: {
				/* { nodes: [{ id, kind: root|domain|repo|group|golden|incoming|value, near (the node a new one starts beside), label, sub, q (quality 0-100), n (count),
				              problem (what is wrong with a record), bad and badShort (a group: how many of its records have a problem) }],
				     edges: [{ a, b, kind: in|dup|shared|member, label }] } */
				graph: { type: "object", defaultValue: {} },
				selected: { type: "string", defaultValue: "" },
				/* { labels: show edge labels (default true), dup, shared: false to hide that kind of link and its nodes } */
				settings: { type: "object", defaultValue: {} },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: { select: { parameters: { key: { type: "string" } } } }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioRnet").attr("role", "img").attr("aria-label", c.getAriaLabel()).openEnd();
				rm.openStart("canvas").openEnd().close("canvas");
				rm.openStart("div").class("repoioNetCard").attr("aria-hidden", "true").openEnd().close("div");
				rm.close("div");
			}
		},

		setGraph: function (g) { this._moved = false; this.setProperty("graph", g, true); this._build(); this._settle(true); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._paint(); return this; },
		setSettings: function (v) { this.setProperty("settings", v, true); this._visible(); this._paint(); return this; },
		_on: function (k) { return (this.getSettings() || {})[k] !== false; },

		onAfterRendering: function () {
			var that = this, el = this.getDomRef(), cv = el.querySelector("canvas");
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () {
				that._size();
				// the drawing follows the window until the user has moved or zoomed it themselves
				if (that._fitted && !that._moved) { that._fit(); }
				that._paint();
			}); }
			this._z = this._z || { k: 1, x: 0, y: 0 };
			cv.addEventListener("wheel", function (e) {
				e.preventDefault();
				var b = cv.getBoundingClientRect();
				that._moved = true;
				that.zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - b.left, e.clientY - b.top);
			}, { passive: false });
			cv.addEventListener("pointerdown", function (e) {
				var b = cv.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, z0 = { x: that._z.x, y: that._z.y }, moved = false,
					grab = that._at(x0 - b.left, y0 - b.top);
				var mv = function (m) {
					if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) > 3) { moved = true; el.classList.add("repoioHeliPan"); }
					if (!moved) { return; }
					if (grab) {
						var w = that._world(m.clientX - b.left, m.clientY - b.top);
						grab.x = w.x; grab.y = w.y; grab.fixed = true; grab.vx = grab.vy = 0;
						that._settle(false, 0.25);
					} else { that._moved = true; that._z.x = z0.x + m.clientX - x0; that._z.y = z0.y + m.clientY - y0; }
					that._paint();
				};
				var up = function (u) {
					window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); el.classList.remove("repoioHeliPan");
					if (!moved) { that._card(null); var hit = that._at(u.clientX - b.left, u.clientY - b.top); that.fireSelect({ key: hit ? hit.id : "" }); }
				};
				window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
			});
			cv.addEventListener("mousemove", function (e) { var b = cv.getBoundingClientRect(); that._hover(e.clientX - b.left, e.clientY - b.top, e); });
			cv.addEventListener("mouseleave", function () { that._hot = null; that._card(null); that._paint(); });
			this._size();
			this._paint();
		},
		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } cancelAnimationFrame(this._raf); },

		_size: function () {
			var el = this.getDomRef(), cv = el && el.querySelector("canvas"), dpr = window.devicePixelRatio || 1;
			if (!cv) { return; }
			this._w = el.clientWidth || 900; this._h = el.clientHeight || 560;
			cv.width = this._w * dpr; cv.height = this._h * dpr; cv.style.width = this._w + "px"; cv.style.height = this._h + "px";
			this._dpr = dpr;
		},

		/* nodes and edges from the graph; a node keeps its place when the graph is given again */
		_build: function () {
			var g = this.getGraph() || {}, old = this._idx || {}, idx = {}, nodes = [], i = 0;
			(g.nodes || []).forEach(function (n) {
				if (idx[n.id]) { return; }
				var o = old[n.id], a = i++ * 2.39996, d = 40 + 14 * Math.sqrt(i);
				var m = Object.assign({}, n, { x: o ? o.x : Math.cos(a) * d, y: o ? o.y : Math.sin(a) * d, vx: 0, vy: 0, fixed: n.kind === "root" && !o });
				if (m.kind === "root" && !o) { m.x = 0; m.y = 0; }
				var by = !o && n.near && idx[n.near];
				if (by) { var w = by.r + (n.kind === "golden" || n.kind === "incoming" ? 24 + 3 * Math.sqrt(i) : 150); m.x = by.x + Math.cos(a) * w; m.y = by.y + Math.sin(a) * w; }
				m.r = radius(m); m.deg = 0;
				idx[n.id] = m; nodes.push(m);
			});
			var edges = (g.edges || []).filter(function (e) { return idx[e.a] && idx[e.b] && e.a !== e.b; }).map(function (e) {
				var x = Object.assign({}, e, { s: idx[e.a], t: idx[e.b] });
				x.s.deg++; x.t.deg++;
				return x;
			});
			this._idx = idx; this._nodes = nodes; this._edges = edges;
			if (this._hot && !idx[this._hot]) { this._hot = null; this._card(null); }  // the node under the pointer gave way to others
			this._visible();
		},
		/* which nodes and links show: a hidden kind of link hides it, and nodes left with no shown link */
		_visible: function () {
			var that = this, on = { dup: this._on("dup"), shared: this._on("shared"), member: true, "in": true }, keep = {};
			(this._edges || []).forEach(function (e) {
				e.on = on[e.kind] !== false;
			});
			(this._edges || []).forEach(function (e) { if (e.on && e.kind !== "member") { keep[e.a] = keep[e.b] = true; } });
			(this._nodes || []).forEach(function (n) {
				n.on = n.kind === "root" || n.kind === "domain" || (n.kind === "value" ? on.shared : !!keep[n.id] || !!n.pinned || (n.kind !== "golden" && n.kind !== "incoming"));
			});
			(this._edges || []).forEach(function (e) { e.on = e.on && e.s.on && e.t.on; });
			that._nbr = {};
			(this._edges || []).forEach(function (e) {
				if (!e.on) { return; }
				(that._nbr[e.a] = that._nbr[e.a] || {})[e.b] = true; (that._nbr[e.b] = that._nbr[e.b] || {})[e.a] = true;
			});
		},

		/* the force layout: repulsion between nodes, springs along the links, a pull to the centre; runs over frames */
		_settle: function (fresh, heat) {
			var that = this;
			this._alpha = Math.max(this._alpha || 0, heat || 1);
			if (fresh) { this._fitted = false; }
			if (this._running) { return; }
			this._running = true;
			var frame = function () {
				for (var s = 0; s < 3 && that._alpha > 0.02; s++) { that._tick(); }
				if (!that._fitted && that._alpha < 0.35) { that._fit(); }
				that._paint();
				if (that._alpha > 0.02) { that._raf = requestAnimationFrame(frame); } else { that._running = false; if (!that._fitted) { that._fit(); that._paint(); } }
			};
			this._raf = requestAnimationFrame(frame);
		},
		_tick: function () {
			var N = (this._nodes || []).filter(function (n) { return n.on; }), E = (this._edges || []).filter(function (e) { return e.on; }), a = this._alpha, i, j;
			for (i = 0; i < N.length; i++) {
				var p = N[i];
				for (j = i + 1; j < N.length; j++) {
					var q = N[j], dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy || 0.01;
					if (d2 > 250000) { continue; }
					var d = Math.sqrt(d2), min = p.r + q.r + 14, f = (900 * (1 + (p.r + q.r) / 16) + (d < min ? (min - d) * 80 : 0)) / d2 * a;
					// two circles keep room for the records around each, so one group never sits on another
					if (p.kind !== "golden" && p.kind !== "incoming" && q.kind !== "golden" && q.kind !== "incoming") {
						var room = p.r + q.r + 40 + 11 * (Math.sqrt(p.deg) + Math.sqrt(q.deg));
						if (d < room) { f += (room - d) * 0.25 * a; }
					}
					var fx = dx / d * f, fy = dy / d * f;
					p.vx -= fx; p.vy -= fy; q.vx += fx; q.vy += fy;
				}
				p.vx -= p.x * 0.004 * a; p.vy -= p.y * 0.004 * a;
			}
			E.forEach(function (e) {
				var s = e.s, t = e.t, dx = t.x - s.x, dy = t.y - s.y, d = Math.sqrt(dx * dx + dy * dy) || 0.01,
					len = e.kind === "member" ? 230 + s.r + t.r : e.kind === "dup" ? 46 + s.r + t.r : e.kind === "in" ? 16 + s.r + t.r : 58 + s.r + t.r,
					k = (e.kind === "member" ? 0.012 : 0.06) * a, f = (d - len) * k;
				var fx = dx / d * f, fy = dy / d * f;
				s.vx += fx; s.vy += fy; t.vx -= fx; t.vy -= fy;
			});
			N.forEach(function (n) {
				if (n.fixed) { n.vx = n.vy = 0; return; }
				n.vx *= 0.6; n.vy *= 0.6;
				n.x += Math.max(-30, Math.min(30, n.vx)); n.y += Math.max(-30, Math.min(30, n.vy));
			});
			this._alpha *= 0.985;
		},

		_fit: function () {
			var N = (this._nodes || []).filter(function (n) { return n.on; });
			if (!N.length || !this._w) { return; }
			var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
			N.forEach(function (n) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r); });
			var k = Math.min(1.6, Math.min(this._w / (x1 - x0 + 120), (this._h - FOOT) / (y1 - y0 + 120)));
			this._z = { k: k, x: -(x0 + x1) / 2 * k, y: -(y0 + y1) / 2 * k - FOOT / 2 };
			this._fitted = true;
		},
		fit: function () { this._moved = false; this._fit(); this._paint(); },
		relayout: function () {
			(this._nodes || []).forEach(function (n) { if (n.kind !== "root") { n.fixed = false; } });
			this._settle(true);
		},
		zoomAt: function (f, sx, sy) {
			var z = this._z, k = Math.max(MIN, Math.min(MAX, z.k * f)), cx = this._w / 2, cy = this._h / 2,
				wx = (sx - cx - z.x) / z.k, wy = (sy - cy - z.y) / z.k;
			z.x = sx - cx - wx * k; z.y = sy - cy - wy * k; z.k = k;
			this._paint();
		},
		zoom: function (f) { this.zoomAt(f, this._w / 2, this._h / 2); },
		/* glide to a node */
		flyToNode: function (id) {
			var n = (this._idx || {})[id];
			if (!n) { return; }
			var that = this, z0 = Object.assign({}, this._z), k = Math.max(z0.k, 1.5), z1 = { k: k, x: -n.x * k, y: -n.y * k }, t0 = performance.now();
			var step = function (t) {
				var u = Math.min(1, (t - t0) / 550), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
				that._z = { k: z0.k + (z1.k - z0.k) * e, x: z0.x + (z1.x - z0.x) * e, y: z0.y + (z1.y - z0.y) * e };
				that._paint();
				if (u < 1) { requestAnimationFrame(step); }
			};
			requestAnimationFrame(step);
		},
		_world: function (sx, sy) { var z = this._z; return { x: (sx - this._w / 2 - z.x) / z.k, y: (sy - this._h / 2 - z.y) / z.k }; },
		_at: function (sx, sy) {
			var w = this._world(sx, sy), best = null, bd = Infinity, k = this._z.k;
			(this._nodes || []).forEach(function (n) {
				if (!n.on) { return; }
				var dx = n.x - w.x, dy = n.y - w.y, d = Math.sqrt(dx * dx + dy * dy), lim = n.r + 4 / k;
				if (d < lim && d < bd) { bd = d; best = n; }
			});
			return best;
		},
		node: function (id) { return (this._idx || {})[id] || null; },
		/* the node's links, for the side panel: [{ id, kind, label, node }] */
		linksOf: function (id) {
			return (this._edges || []).filter(function (e) { return e.a === id || e.b === id; }).map(function (e) {
				var o = e.a === id ? e.t : e.s;
				return { id: o.id, kind: e.kind, label: e.label || "", node: o };
			});
		},

		_hover: function (sx, sy) {
			var n = this._at(sx, sy), id = n ? n.id : null;
			this.getDomRef().style.cursor = n ? "pointer" : "";
			if (id !== this._hot) { this._hot = id; this._paint(); }
			this._card(n, sx, sy);
		},
		_card: function (n, sx, sy) {
			var el = this.getDomRef() && this.getDomRef().querySelector(".repoioNetCard");
			if (!el) { return; }
			if (!n) { el.style.display = "none"; return; }
			el.textContent = "";
			var t = document.createElement("div"); t.className = "repoioNetCardTitle"; t.textContent = n.label || n.id; el.appendChild(t);
			if (n.sub) { var s = document.createElement("div"); s.className = "repoioNetCardRow"; s.textContent = n.sub; el.appendChild(s); }
			if (n.problem) { var p = document.createElement("div"); p.className = "repoioNetCardRow repoioNetCardBad"; p.textContent = n.problem; el.appendChild(p); }
			var c = this.linksOf(n.id).length, l = document.createElement("div"); l.className = "repoioNetCardRow";
			l.textContent = (this._texts && this._texts.links ? this._texts.links : "Links") + ": " + c; el.appendChild(l);
			el.style.display = "block";
			el.style.left = Math.min(sx + 14, this._w - 240) + "px"; el.style.top = Math.min(sy + 14, this._h - 90) + "px";
		},
		setTexts: function (t) { this._texts = t; },

		_paint: function () {
			var cv = this.getDomRef() && this.getDomRef().querySelector("canvas");
			if (!cv || !this._w) { return; }
			var ctx = cv.getContext("2d"), dpr = this._dpr || 1, z = this._z, that = this, sel = this.getSelected(), hot = this._hot,
				focus = hot || sel, nb = focus ? this._around(focus) : null, rtl = document.dir === "rtl";
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, this._w, this._h);
			// the console's dotted grid, moving with the view
			var gs = 24 * z.k;
			if (gs > 8) {
				ctx.fillStyle = "#e6eaf0";
				var ox = ((this._w / 2 + z.x) % gs + gs) % gs, oy = ((this._h / 2 + z.y) % gs + gs) % gs;
				for (var gx = ox; gx < this._w; gx += gs) { for (var gy = oy; gy < this._h; gy += gs) { ctx.fillRect(gx, gy, 1.2, 1.2); } }
			}
			ctx.setTransform(dpr * z.k, 0, 0, dpr * z.k, dpr * (this._w / 2 + z.x), dpr * (this._h / 2 + z.y));
			ctx.direction = rtl ? "rtl" : "ltr";
			var lit = function (n) { return !focus || n.id === focus || nb[n.id]; };
			// links
			(this._edges || []).forEach(function (e) {
				if (!e.on) { return; }
				var on = !focus || e.a === focus || e.b === focus, col = EDGE[e.kind] || EDGE.member;
				ctx.strokeStyle = hex(col, on ? (e.kind === "member" || e.kind === "in" ? 0.55 : 0.85) : 0.1);
				ctx.lineWidth = (e.kind === "dup" ? 2 : e.kind === "member" || e.kind === "in" ? 1 : 1.4) / Math.max(0.6, z.k) * (on && focus ? 1.5 : 1);
				ctx.setLineDash(e.kind === "dup" ? [6 / z.k, 4 / z.k] : []);
				ctx.beginPath(); ctx.moveTo(e.s.x, e.s.y); ctx.lineTo(e.t.x, e.t.y); ctx.stroke();
				// an arrow head on member links points to the hub
				if (e.kind !== "member" && e.kind !== "in" && e.kind !== "dup") {
					var dx = e.t.x - e.s.x, dy = e.t.y - e.s.y, d = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / d, uy = dy / d,
						hx = e.t.x - ux * (e.t.r + 2), hy = e.t.y - uy * (e.t.r + 2), al = 7 / Math.max(0.7, z.k);
					ctx.fillStyle = hex(col, on ? 0.85 : 0.1);
					ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - ux * al - uy * al * 0.5, hy - uy * al + ux * al * 0.5);
					ctx.lineTo(hx - ux * al + uy * al * 0.5, hy - uy * al - ux * al * 0.5); ctx.closePath(); ctx.fill();
				}
			});
			ctx.setLineDash([]);
			// labels never overlap: each one drawn takes its box (screen units), the next that would overlap is left out
			var boxes = [], free = function (x, y, w, h) {
				var sx = x * z.k + z.x, sy = y * z.k + z.y, bw = w * z.k, bh = h * z.k, b = [sx - bw / 2, sy, sx + bw / 2, sy + bh];
				for (var i = 0; i < boxes.length; i++) { var o = boxes[i]; if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) { return false; } }
				boxes.push(b); return true;
			};
			this._free = free;
			// nodes: the records first, so a group's circle, its count and its badge stay on top of them
			var rank = function (n) { return n.id === focus ? 2 : n.kind === "golden" || n.kind === "incoming" ? 0 : 1; };
			(this._nodes || []).slice().sort(function (a, b) { return rank(a) - rank(b); }).forEach(function (n) {
				if (!n.on) { return; }
				var k = KIND[n.kind] || KIND.golden, on = lit(n), col = n.problem ? BAD : n.color || k.c;
				ctx.globalAlpha = on ? 1 : 0.18;
				if (n.kind !== "golden" && n.kind !== "incoming") {
					ctx.fillStyle = hex(col, 0.16);
					ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 6, 0, 6.2832); ctx.fill();
				}
				ctx.fillStyle = col;
				ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.2832); ctx.fill();
				ctx.lineWidth = 2 / Math.max(0.7, z.k); ctx.strokeStyle = "#ffffff"; ctx.stroke();
				// low quality: a red ring
				if ((n.kind === "golden" || n.kind === "incoming") && !n.problem && n.q !== null && n.q !== undefined && n.q < 80) {
					ctx.lineWidth = 1.6 / Math.max(0.7, z.k); ctx.strokeStyle = hex(LOW, 0.75);
					ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 3 / Math.max(0.7, z.k), 0, 6.2832); ctx.stroke();
				}
				if (n.id === sel) {
					ctx.lineWidth = 2.5 / z.k; ctx.strokeStyle = "#1d2d3e";
					ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 6 / z.k, 0, 6.2832); ctx.stroke();
				}
				if (n.n && n.kind !== "golden" && n.kind !== "incoming") {
					ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
					ctx.font = "600 " + Math.max(8, Math.min(13, n.r * 0.6)) + "px '72', Arial, sans-serif";
					ctx.fillText(n.short || String(n.n), n.x, n.y + 0.5);
				}
				// how many of a group's records have a data problem, on the edge of its circle
				if (n.badShort) {
					var bs = Math.max(8, Math.min(12, n.r * 0.5)), bx = n.x + (rtl ? -1 : 1) * n.r * 0.85, by = n.y - n.r * 0.85;
					ctx.font = "600 " + bs + "px '72', Arial, sans-serif";
					var bw = ctx.measureText(n.badShort).width + bs, bh = bs * 1.6;
					ctx.fillStyle = BAD; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5;
					ctx.beginPath(); if (ctx.roundRect) { ctx.roundRect(bx - bw / 2, by - bh / 2, bw, bh, bh / 2); } else { ctx.rect(bx - bw / 2, by - bh / 2, bw, bh); }
					ctx.fill(); ctx.stroke();
					ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(n.badShort, bx, by + 0.5);
				}
				ctx.globalAlpha = 1;
			});
			// names under the nodes: the focus and its neighbours first, then hubs by size, then records when close in
			var named = (this._nodes || []).filter(function (n) {
				return n.on && n.label && (focus ? lit(n) && (n.kind !== "golden" || (that._nbr[focus] || {})[n.id] || n.id === focus || z.k >= 1.3) : (n.kind !== "golden" && n.kind !== "incoming") || z.k >= 1.3);
			}).sort(function (a, b) { return (b.id === focus) - (a.id === focus) || b.r - a.r; });
			named.forEach(function (n) {
				var fs = 11 / Math.max(0.8, Math.min(z.k, 1.6)), rec = n.kind === "golden" || n.kind === "incoming";
				ctx.font = (rec ? "400 " : "600 ") + fs + "px '72', Arial, sans-serif";
				var t = n.label.length > 28 ? n.label.slice(0, 27) + "…" : n.label, ty = n.y + n.r + 4 / z.k, w = ctx.measureText(t).width;
				if (n.id !== focus && !free(n.x, ty, w, fs * 1.2)) { return; }
				ctx.textAlign = "center"; ctx.textBaseline = "top";
				ctx.lineWidth = 3 / z.k; ctx.strokeStyle = "rgba(255,255,255,0.92)"; ctx.strokeText(t, n.x, ty);
				ctx.fillStyle = "#32363a"; ctx.fillText(t, n.x, ty);
				if (n.problem && (n.id === focus || z.k >= 1.3)) {
					// what is wrong with the record, under its name
					var pt = n.problem.length > 34 ? n.problem.slice(0, 33) + "…" : n.problem, py = ty + fs * 1.2;
					if (n.id === focus || free(n.x, py, ctx.measureText(pt).width, fs * 1.2)) { ctx.strokeText(pt, n.x, py); ctx.fillStyle = BAD; ctx.fillText(pt, n.x, py); }
				}
			});
			// link labels at the middle: around the focus, or when close in; never over another label
			if (this._on("labels")) {
				(this._edges || []).forEach(function (e) {
					if (!e.on || !e.label || e.kind === "member") { return; }
					var near = focus && (e.a === focus || e.b === focus), hubFocus = near && /^(value|root|domain|repo|group)$/.test(((that._idx || {})[focus] || {}).kind || "");
					// a hub's links all say the hub's own name: shown on its records' side only
					if (focus ? !near || (hubFocus && e.kind !== "dup") : z.k < 1.4) { return; }
					that._pill(ctx, e.label, (e.s.x + e.t.x) / 2, (e.s.y + e.t.y) / 2, EDGE[e.kind], z.k, true);
				});
			}
		},
		/* what stays lit with a node: its neighbours, and all that is under it (a domain's repositories, a repository's or a
		   group's groups and records) */
		_around: function (id) {
			var nbr = this._nbr || {}, idx = this._idx || {}, out = Object.assign({}, nbr[id] || {}), q = [id],
				depth = { root: 0, domain: 1, repo: 2, group: 3, golden: 5 }, of = function (n) { return depth[n.kind] + (n.kind === "group" && n.level === 2 ? 1 : 0); };
			while (q.length) {
				var n = idx[q.shift()];
				if (!n || depth[n.kind] === undefined || n.kind === "golden") { continue; }
				Object.keys(nbr[n.id] || {}).forEach(function (k) { if (depth[idx[k].kind] !== undefined && of(idx[k]) > of(n)) { out[k] = true; q.push(k); } });
			}
			return out;
		},
		/* a small rounded label on a link */
		_pill: function (ctx, t, x, y, col, k, strong) {
			var fs = 10 / Math.max(0.8, Math.min(k, 1.6));
			ctx.font = "500 " + fs + "px '72', Arial, sans-serif";
			var w = ctx.measureText(t).width + fs, h = fs * 1.6;
			if (this._free && !this._free(x, y - h / 2, w, h)) { return; }
			ctx.globalAlpha = strong ? 1 : 0.5;
			ctx.fillStyle = "#ffffff"; ctx.strokeStyle = hex(col, 0.55); ctx.lineWidth = 1 / k;
			ctx.beginPath();
			if (ctx.roundRect) { ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); } else { ctx.rect(x - w / 2, y - h / 2, w, h); }
			ctx.fill(); ctx.stroke();
			ctx.fillStyle = col; ctx.textAlign = "center"; ctx.textBaseline = "middle";
			ctx.fillText(t, x, y + 0.5);
			ctx.globalAlpha = 1;
		}
	});
});
