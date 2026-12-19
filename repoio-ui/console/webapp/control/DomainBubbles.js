/*
 * DomainBubbles — the ontology page (openspec/changes/ontology-workspaces): one level at a time as floating bubbles,
 * the largest in the middle — the domains; a domain opened, its repositories; a repository opened, its golden
 * records; a record opened, its source records. A bubble's size is its golden records (a record's, its quality);
 * no published model → dotted. Opening a bubble zooms into it; a minimap shows the level. Hovering shows a card.
 * Plain SVG on the UI5 lifecycle.
 *
 * The control draws what it is given: the controller passes the real domains, repositories, records and counts.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler",
	"sap/ui/core/IconPool"
], function (Control, ResizeHandler, IconPool) {
	"use strict";

	var NS = "http://www.w3.org/2000/svg", MIN = 0.5, MAX = 2.4, BRAND = "#5D36FF", SOURCE = "#8396A8";

	function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); }
	function glyph(uri) { var i = uri && IconPool.getIconInfo(uri); return i ? { ch: i.content, font: i.fontFamily } : null; }
	function cut(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

	return Control.extend("repoio.console.control.DomainBubbles", {
		metadata: {
			properties: {
				/* { domains: [{ key, name, color, icon, golden, count, live, card }], repos: [{ key, name, domain, golden, count, live, card }],
				     records: [{ key, name, repo, domain, quality, card }], sourceRecords: [{ key, name, record, source, system, icon, card }],
				     more: { count, text } } */
				river: { type: "object", defaultValue: {} },
				/* the opened path: { d, r, g } keys — the deepest one is the level shown */
				open: { type: "object", defaultValue: {} },
				selected: { type: "string", defaultValue: "" },
				query: { type: "string", defaultValue: "" },
				/* the card's type labels: { d, r, g, x } */
				kinds: { type: "object", defaultValue: {} },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: { select: { parameters: { key: { type: "string" } } } }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioBub").attr("role", "group").attr("aria-label", c.getAriaLabel()).openEnd();
				rm.openStart("div").class("repoioBubStage").openEnd().close("div");
				rm.openStart("div").class("repoioBubMini").attr("aria-hidden", "true").openEnd().close("div");
				rm.openStart("div").class("repoioNetCard").attr("aria-hidden", "true").openEnd().close("div");
				rm.close("div");
			}
		},

		setRiver: function (v) { this.setProperty("river", v, true); this._draw(false); return this; },
		setOpen: function (v) {
			var before = this._level && this._level();
			this.setProperty("open", v, true);
			this._draw(before !== this._level());
			return this;
		},
		setSelected: function (v) { this.setProperty("selected", v, true); this._mark(); return this; },
		setQuery: function (v) { this.setProperty("query", v, true); this._mark(); return this; },

		onAfterRendering: function () {
			var that = this, el = this.getDomRef();
			this._z = { k: 1, x: 0, y: 0 };
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._draw(false); }); }
			el.addEventListener("mouseleave", function () { that._hideCard(); });
			el.addEventListener("wheel", function (e) { e.preventDefault(); that.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, true); }, { passive: false });
			el.addEventListener("pointerdown", function (e) {
				if (e.target.closest(".repoioBubNode")) { return; }
				var x0 = e.clientX, y0 = e.clientY, z0 = { x: that._z.x, y: that._z.y };
				el.classList.add("repoioBubPan"); el.classList.remove("repoioBubAnim");
				var mv = function (m) { that._z.x = z0.x + m.clientX - x0; that._z.y = z0.y + m.clientY - y0; that._apply(); },
					up = function () { el.classList.remove("repoioBubPan"); window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
				window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
			});
			this._draw(false);
		},
		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } },

		zoom: function (f, quick) { if (!quick) { this._anim(); } this._z.k = Math.max(MIN, Math.min(MAX, this._z.k * f)); this._apply(); },
		fit: function () { this._anim(); this._z = { k: 1, x: 0, y: 0 }; this._apply(); },
		_anim: function () { var el = this.getDomRef(); if (el) { el.classList.add("repoioBubAnim"); } },
		_apply: function () {
			var g = this.getDomRef() && this.getDomRef().querySelector(".repoioBubWorld"), c = this._c || { x: 0, y: 0 }, z = this._z;
			if (g) { g.style.transform = "translate(" + (z.x + c.x) + "px," + (z.y + c.y) + "px) scale(" + z.k + ") translate(" + -c.x + "px," + -c.y + "px)"; }
			this._hideCard();
		},

		_level: function () { var O = this.getOpen() || {}; return O.g ? "x" : O.r ? "g" : O.d ? "r" : "d"; },

		/* the bubbles of the level shown */
		_nodes: function () {
			var R = this.getRiver() || {}, O = this.getOpen() || {}, lvl = this._level(), dom = {};
			(R.domains || []).forEach(function (d) { dom[d.key] = d; });
			var size = function (list, v) { var max = Math.max.apply(null, list.map(v).concat([1])); return function (x) { return 44 + 54 * Math.sqrt((v(x) || 0) / max); }; };
			if (lvl === "d") {
				var sd = size(R.domains || [], function (d) { return d.golden; });
				return (R.domains || []).map(function (d) { return { id: "d:" + d.key, kind: "d", name: d.name, sub: d.count, color: d.color, icon: d.icon, live: d.live, r: sd(d), card: d.card || [] }; });
			}
			if (lvl === "r") {
				var rs = (R.repos || []).filter(function (r) { return r.domain === O.d; }), sr = size(rs, function (r) { return r.golden; });
				return rs.map(function (r) { return { id: "r:" + r.key, kind: "r", name: r.name, sub: r.count, color: (dom[r.domain] || {}).color, icon: "sap-icon://database", live: r.live, r: sr(r), card: r.card || [] }; });
			}
			if (lvl === "g") {
				var gs = (R.records || []).filter(function (g) { return g.repo === O.r; }).map(function (g) {
					return { id: "g:" + g.key, kind: "g", name: g.name, sub: g.key, color: (dom[g.domain] || {}).color, icon: "sap-icon://customer", live: true,
						r: 40 + 16 * ((g.quality || 0) / 100), card: g.card || [] };
				});
				if (gs.length && R.more && R.more.count > 0) { gs.push({ id: "m:more", kind: "m", name: R.more.text, sub: "", color: BRAND, icon: "sap-icon://table-view", live: false, r: 44, card: [] }); }
				return gs;
			}
			return (R.sourceRecords || []).filter(function (x) { return x.record === O.g; }).map(function (x) {
				return { id: "x:" + x.key, kind: "x", name: x.name, sub: x.system, color: SOURCE, icon: x.icon, live: true, r: 46, card: x.card || [] };
			});
		},

		/* the largest in the middle, the rest placed outward on a spiral where they fit, like a loose cluster */
		_layout: function (ns, w, h) {
			var cx = w / 2, cy = h / 2 - 20, placed = [];
			ns.slice().sort(function (a, b) { return b.r - a.r; }).forEach(function (n, i) {
				if (!i) { n.x = cx; n.y = cy; placed.push(n); return; }
				for (var t = 0; t < 4000; t++) {
					var a = t * 0.31, d = 30 + t * 1.6, x = cx + d * Math.cos(a) * 1.35, y = cy + d * Math.sin(a);
					if (placed.every(function (p) { var dx = p.x - x, dy = p.y - y; return Math.sqrt(dx * dx + dy * dy) > p.r + n.r + 26; })) { n.x = x; n.y = y; break; }
				}
				placed.push(n);
			});
			// into the view
			var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
			ns.forEach(function (n) { minX = Math.min(minX, n.x - n.r); maxX = Math.max(maxX, n.x + n.r); minY = Math.min(minY, n.y - n.r); maxY = Math.max(maxY, n.y + n.r); });
			var k = Math.min(1.25, (w - 80) / Math.max(maxX - minX, 1), (h - 150) / Math.max(maxY - minY, 1)), mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
			ns.forEach(function (n) { n.x = cx + (n.x - mx) * k; n.y = cy + (n.y - my) * k; n.r *= k; });
		},

		_draw: function (entering) {
			var el = this.getDomRef(), stage = el && el.querySelector(".repoioBubStage");
			if (!stage) { return; }
			var w = el.clientWidth || 900, h = el.clientHeight || 560, ns = this._nodes(), out = [];
			this._c = { x: w / 2, y: h / 2 };
			this._layout(ns, w, h);
			this._ns = {}; ns.forEach(function (n) { this._ns[n.id] = n; }, this);
			out.push("<svg xmlns='" + NS + "' width='" + w + "' height='" + h + "' class='repoioBubSvg" + (entering ? " repoioBubEnter" : "") + "' direction='ltr'><g class='repoioBubWorld'>");
			ns.forEach(function (n, i) {
				var g = glyph(n.icon), big = n.r >= 46, fs = Math.max(11, Math.min(16, n.r / 4.2));
				out.push("<g class='repoioBubNode repoioBubNode-" + n.kind + (n.live === false ? " repoioBubDraft" : "") + "' data-node='" + esc(n.id) + "' tabindex='0' role='button' aria-label='" +
					esc(n.name + (n.sub ? ", " + n.sub : "")) + "' style='--nc:" + esc(n.color || BRAND) + ";animation-delay:" + (i * 25) + "ms'>");
				out.push("<circle cx='" + n.x + "' cy='" + n.y + "' r='" + n.r + "' class='repoioBubDot'/>");
				if (g) { out.push("<text x='" + n.x + "' y='" + (n.y - (big ? fs * 1.3 : fs * 0.9)) + "' class='repoioBubIcon' style='font-family:" + esc(g.font) + ";font-size:" + (fs * 1.2) + "px'>" + esc(g.ch) + "</text>"); }
				out.push("<text x='" + n.x + "' y='" + (n.y + fs * 0.35) + "' class='repoioBubName' style='font-size:" + fs + "px'>" + esc(cut(n.name, Math.max(10, Math.round(n.r / 4)))) + "</text>");
				if (n.sub) { out.push("<text x='" + n.x + "' y='" + (n.y + fs * 1.6) + "' class='repoioBubSub' style='font-size:" + Math.max(10, fs * 0.78) + "px'>" + esc(cut(n.sub, Math.round(n.r / 3.4))) + "</text>"); }
				out.push("</g>");
			});
			out.push("</g></svg>");
			stage.innerHTML = out.join("");
			// the minimap: the level's bubbles as dots
			var mini = el.querySelector(".repoioBubMini"), mw = 200, mh = 130, sx = mw / w, sy = mh / h;
			mini.innerHTML = "<svg width='" + mw + "' height='" + mh + "'>" + ns.map(function (n) {
				return "<circle cx='" + n.x * sx + "' cy='" + n.y * sy + "' r='" + Math.max(3, n.r * sx) + "' fill='" + esc(n.color || BRAND) + "'/>";
			}).join("") + "</svg>";
			var that = this;
			stage.querySelectorAll(".repoioBubNode").forEach(function (gEl) {
				var id = gEl.getAttribute("data-node");
				var go = function () { that._hideCard(); that.fireSelect({ key: id }); };
				gEl.addEventListener("click", go);
				gEl.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
				gEl.addEventListener("mouseenter", function () { that._showCard(id); });
				gEl.addEventListener("mouseleave", function () { that._hideCard(); });
			});
			if (entering) { this._z = { k: 1, x: 0, y: 0 }; }
			this._apply();
			this._mark();
		},

		_mark: function () {
			var el = this.getDomRef();
			if (!el) { return; }
			var sel = this.getSelected(), q = (this.getQuery() || "").trim().toLowerCase();
			el.querySelectorAll(".repoioBubNode").forEach(function (g) {
				var id = g.getAttribute("data-node"), name = (g.getAttribute("aria-label") || "").toLowerCase();
				g.classList.toggle("repoioBubSel", id === sel);
				g.classList.toggle("repoioBubDim", !!q && name.indexOf(q) < 0);
			});
		},

		_showCard: function (id) {
			var el = this.getDomRef(), card = el && el.querySelector(".repoioNetCard"), n = this._ns && this._ns[id], dot = el && el.querySelector("[data-node='" + id + "'] .repoioBubDot");
			if (!card || !n || !dot || !n.card || !n.card.length) { this._hideCard(); return; }
			var g = glyph(n.icon), K = this.getKinds() || {};
			card.innerHTML = "<div class='repoioNetCardHead'><span class='repoioNetCardIcon' style='--nc:" + esc(n.color) + "'>" + (g ? "<span style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</span>" : "") +
				"</span><span><span class='repoioNetCardKind'>" + esc(K[n.kind] || "") + "</span><span class='repoioNetCardName'>" + esc(n.name) + "</span></span></div>" +
				"<div class='repoioNetCardRows'>" + n.card.map(function (r) { return "<div><span>" + esc(r.label) + "</span><b>" + esc(r.value) + "</b></div>"; }).join("") + "</div>";
			var b = dot.getBoundingClientRect(), o = el.getBoundingClientRect(), x = b.right - o.left + 10, y = b.top - o.top;
			card.style.display = "block";
			if (x + card.offsetWidth > el.clientWidth - 8) { x = b.left - o.left - card.offsetWidth - 10; }
			card.style.left = Math.max(8, x) + "px";
			card.style.top = Math.max(8, Math.min(y, el.clientHeight - card.offsetHeight - 8)) + "px";
		},
		_hideCard: function () { var c = this.getDomRef() && this.getDomRef().querySelector(".repoioNetCard"); if (c) { c.style.display = "none"; } }
	});
});
