/*
 * ModelView — the data model's canvas (openspec/changes/source-table-model-view): each source table a small card with its
 * rows and columns, each link an arrow with its comparison on it (= exact, ≈ fuzzy; dashed: a suggestion, not saved). The
 * selected table stands out, the tables linked to it too, the others are muted. A card is selected by a press, linked by
 * dragging its dot onto another card, moved by dragging it; an arrow opens its link. Drag the background to pan, zoom by
 * the buttons or Ctrl + wheel. The page owns the data: the control draws what it gets and tells what was done.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/IconPool",
	"sap/ui/core/ResizeHandler"
], function (Control, IconPool, ResizeHandler) {
	"use strict";

	var W = 188, H = 76, GAP_X = 56, GAP_Y = 104, SVG = "http://www.w3.org/2000/svg";

	function icon(name) {
		var i = IconPool.getIconInfo("sap-icon://" + name), s = document.createElement("span");
		s.className = "repoioMvIco";
		s.setAttribute("aria-hidden", "true");
		if (i) { s.style.fontFamily = i.fontFamily; s.textContent = i.content; }
		return s;
	}
	function el(tag, cls, text) {
		var e = document.createElement(tag);
		e.className = cls;
		if (text !== undefined) { e.textContent = text; }
		return e;
	}
	function svg(tag, attrs) {
		var e = document.createElementNS(SVG, tag);
		Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
		return e;
	}

	return Control.extend("repoio.console.control.ModelView", {
		metadata: {
			properties: {
				/* [{ id, name, sub, rowsText, colsText }] */
				tables: { type: "object", defaultValue: [] },
				/* [{ id, from, to (table ids), saved, fuzzy, label }] */
				links: { type: "object", defaultValue: [] },
				/* the table everything is laid out from (the page's own) */
				root: { type: "string", defaultValue: "" },
				selected: { type: "string", defaultValue: "" },
				/* { link, saved, suggested, zoomIn, zoomOut, fit } */
				texts: { type: "object", defaultValue: {} }
			},
			events: {
				selectTable: { parameters: { id: { type: "string" } } },
				/* one card's dot dropped on another card */
				connect: { parameters: { from: { type: "string" }, to: { type: "string" } } },
				openLink: { parameters: { id: { type: "string" } } }
			}
		},

		init: function () { this._at = {}; this._put = {}; this._view = null; },
		exit: function () { this._stop(); },
		onBeforeRendering: function () { this._stop(); },
		_stop: function () {
			if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; }
			if (this._drop) { this._drop(); }
		},
		/* the next drawing is laid out and centred again */
		reset: function () { this._put = {}; this._moved = false; this._view = null; this.invalidate(); },

		renderer: { apiVersion: 2, render: function (rm, c) { rm.openStart("div", c).class("repoioMv").attr("dir", "ltr").openEnd().close("div"); } },

		onAfterRendering: function () {
			var that = this, dom = this.getDomRef(), had = this._focus;
			dom.textContent = "";
			this._stage = el("div", "repoioMvStage");
			this._svg = svg("svg", { "class": "repoioMvLines" });
			this._stage.appendChild(this._svg);
			dom.appendChild(this._stage);
			this._cards = {};
			this._layout();
			var near = this._near();
			(this.getTables() || []).forEach(function (t) { that._cards[t.id] = that._card(t, near); that._stage.appendChild(that._cards[t.id]); });
			this._tools(dom);
			this._lines();
			this._wire(dom);
			if (this._view && this._moved) { this._apply(); } else { this._fit(); }  // a view the user set is kept
			this._rh = ResizeHandler.register(this, function () { if (!that._moved) { that._fit(); } });
			if (had && this._cards[had]) { this._cards[had].focus(); }
			this._focus = null;
		},

		_t: function (k) { return (this.getTexts() || {})[k] || ""; },
		/* the selected table and those linked to it */
		_near: function () {
			var s = this.getSelected(), out = {};
			out[s] = true;
			(this.getLinks() || []).forEach(function (l) { if (l.from === s) { out[l.to] = true; } if (l.to === s) { out[l.from] = true; } });
			return out;
		},

		/* The root at the bottom, the tables linked to it in the row above, those linked to them above again; tables with
		   no link yet join the first row. A card the user moved stays where it was put. */
		_layout: function () {
			var that = this, level = {}, q = [this.getRoot()], rows = {}, links = this.getLinks() || [], tables = this.getTables() || [];
			this._at = {};
			level[this.getRoot()] = 0;
			while (q.length) {
				var id = q.shift();
				links.forEach(function (l) {
					var o = l.from === id ? l.to : l.to === id ? l.from : null;
					if (o && level[o] === undefined) { level[o] = level[id] + 1; q.push(o); }
				});
			}
			tables.forEach(function (t) { var v = level[t.id] === undefined ? 1 : level[t.id]; (rows[v] = rows[v] || []).push(t.id); });
			var keys = Object.keys(rows).map(Number).sort(function (a, b) { return b - a; }), wide = Math.max.apply(null, keys.map(function (k) { return rows[k].length; }).concat([1]));
			keys.forEach(function (k, i) {
				var off = (wide - rows[k].length) * (W + GAP_X) / 2;
				rows[k].forEach(function (id, j) { that._at[id] = that._put[id] || { x: off + j * (W + GAP_X), y: i * (H + GAP_Y) }; });
			});
		},

		_card: function (t, near) {
			var that = this, sel = this.getSelected() === t.id,
				c = el("div", "repoioMvCard" + (sel ? " repoioMvSel" : near[t.id] ? " repoioMvNear" : " repoioMvDim")), h = el("div", "repoioMvHead"), at = this._at[t.id];
			c.style.left = at.x + "px";
			c.style.top = at.y + "px";
			c.tabIndex = 0;
			c.dataset.table = t.id;
			c.setAttribute("role", "button");
			c.setAttribute("aria-pressed", String(sel));
			c.setAttribute("aria-label", t.name + ", " + t.sub + ", " + t.rowsText + ", " + t.colsText);
			c.title = t.name + " · " + t.sub;
			h.appendChild(icon("table-view"));
			h.appendChild(el("span", "repoioMvName", t.name));
			c.appendChild(h);
			c.appendChild(el("div", "repoioMvMeta", t.sub));
			var n = el("div", "repoioMvMeta", t.rowsText + " · " + t.colsText);
			n.dir = "auto";
			c.appendChild(n);
			var dot = el("span", "repoioMvDot");
			dot.title = this._t("link");
			dot.addEventListener("pointerdown", function (e) { e.stopPropagation(); that._connect(e, t.id); });
			c.appendChild(dot);
			c.addEventListener("pointerdown", function (e) { that._move(e, t.id); });
			c.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); that._pick(t.id); } });
			return c;
		},
		_pick: function (id) { this._focus = id; if (id !== this.getSelected()) { this.fireSelectTable({ id: id }); } },

		/* From the linked table's dot down to the card that looks it up (whichever is higher starts the arrow) */
		_ends: function (l) {
			var a = this._at[l.from], b = this._at[l.to], up = b.y < a.y || (b.y === a.y && b.x < a.x), s = up ? b : a, e = up ? a : b;
			if (Math.abs(a.y - b.y) < H) {  // side by side: from side to side
				var right = e.x > s.x;
				return { p: { x: s.x + (right ? W : 0), y: s.y + H / 2 }, q: { x: e.x + (right ? 0 : W), y: e.y + H / 2 }, flat: true };
			}
			return { p: { x: s.x + W / 2, y: s.y + H + 5 }, q: { x: e.x + W / 2, y: e.y - 2 } };
		},
		_curve: function (p, q, flat) {
			var dx = flat ? (q.x - p.x) / 2 : 0, dy = flat ? 0 : (q.y - p.y) / 2;
			return "M" + p.x + " " + p.y + "C" + (p.x + dx) + " " + (p.y + dy) + " " + (q.x - dx) + " " + (q.y - dy) + " " + q.x + " " + q.y;
		},
		_lines: function () {
			var that = this, s = this._svg, sel = this.getSelected(), mk = this.getId() + "-arr";
			s.textContent = "";
			var defs = svg("defs"), m = svg("marker", { id: mk, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 8, markerHeight: 8, orient: "auto" });
			m.appendChild(svg("path", { d: "M0 0L10 5L0 10z", fill: "context-stroke" }));
			defs.appendChild(m);
			s.appendChild(defs);
			(this.getLinks() || []).forEach(function (l) {
				if (!that._at[l.from] || !that._at[l.to]) { return; }
				var e = that._ends(l), d = that._curve(e.p, e.q, e.flat), mid = { x: (e.p.x + e.q.x) / 2, y: (e.p.y + e.q.y) / 2 }, text = that._t(l.saved ? "saved" : "suggested") + ": " + l.label,
					g = svg("g", { "class": "repoioMvLink" + (l.saved ? "" : " repoioMvHint") + (l.from === sel || l.to === sel ? "" : " repoioMvDim"), tabindex: 0, role: "button", "aria-label": text }),
					title = svg("title"), glyph = svg("text", { x: mid.x, y: mid.y + 5, "text-anchor": "middle" }), open = function () { that.fireOpenLink({ id: l.id }); };
				title.textContent = text;
				glyph.textContent = l.fuzzy ? "≈" : "=";
				[title, svg("path", { d: d, "class": "repoioMvHit" }), svg("path", { d: d, "class": "repoioMvLine", "marker-end": "url(#" + mk + ")" }),
					svg("circle", { cx: mid.x, cy: mid.y, r: 11, "class": "repoioMvJoin" }), glyph].forEach(function (x) { g.appendChild(x); });
				g.addEventListener("click", open);
				g.addEventListener("keydown", function (k) { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); open(); } });
				s.appendChild(g);
			});
		},

		/* ---------- pan and zoom ---------- */
		_tools: function (dom) {
			var that = this, box = el("div", "repoioMvTools");
			[["zoom-in", "zoomIn", function () { that._zoom(1.2); }], ["zoom-out", "zoomOut", function () { that._zoom(1 / 1.2); }], ["full-screen", "fit", function () { that._moved = false; that._fit(); }]].forEach(function (b) {
				var e = el("button", "repoioMvBtn");
				e.type = "button";
				e.title = that._t(b[1]);
				e.setAttribute("aria-label", that._t(b[1]));
				e.appendChild(icon(b[0]));
				e.addEventListener("click", b[2]);
				box.appendChild(e);
			});
			dom.appendChild(box);
		},
		_fit: function () {
			var d = this.getDomRef(), xs = [], ys = [], that = this;
			(this.getTables() || []).forEach(function (t) { xs.push(that._at[t.id].x); ys.push(that._at[t.id].y); });
			if (!d || !xs.length) { return; }
			var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys), w = Math.max.apply(null, xs) + W - x0, h = Math.max.apply(null, ys) + H + 8 - y0,
				k = Math.max(0.4, Math.min(1, (d.clientWidth - 48) / w, (d.clientHeight - 48) / h));
			this._view = { k: k, x: (d.clientWidth - w * k) / 2 - x0 * k, y: (d.clientHeight - h * k) / 2 - y0 * k };
			this._apply();
		},
		_apply: function () { var v = this._view; this._stage.style.transform = "translate(" + v.x + "px," + v.y + "px) scale(" + v.k + ")"; },
		_zoom: function (f, cx, cy) {
			var d = this.getDomRef(), v = this._view, k = Math.max(0.4, Math.min(1.6, v.k * f));
			cx = cx === undefined ? d.clientWidth / 2 : cx;
			cy = cy === undefined ? d.clientHeight / 2 : cy;
			this._view = { k: k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k };
			this._moved = true;
			this._apply();
		},
		_wire: function (dom) {
			var that = this;
			if (this._wired === dom) { return; }
			this._wired = dom;
			dom.addEventListener("pointerdown", function (e) {
				if (e.button !== 0 || e.target.closest(".repoioMvCard, .repoioMvLink, button")) { return; }
				var v = that._view, x = e.clientX - v.x, y = e.clientY - v.y;
				that._follow(function (m) { that._view = { k: that._view.k, x: m.clientX - x, y: m.clientY - y }; that._moved = true; that._apply(); }, function () { /* it stays */ });
			});
			dom.addEventListener("wheel", function (e) {
				if (!e.ctrlKey && !e.metaKey) { return; }
				var r = dom.getBoundingClientRect();
				e.preventDefault();
				that._zoom(e.deltaY < 0 ? 1.1 : 0.9, e.clientX - r.left, e.clientY - r.top);
			}, { passive: false });
		},

		/* ---------- the pointer: followed until it is let go, or the control is drawn again ---------- */
		_follow: function (move, done) {
			var that = this, up = function (e) { that._drop(); done(e); };
			if (this._drop) { this._drop(); }
			this._drop = function () {
				document.removeEventListener("pointermove", move);
				document.removeEventListener("pointerup", up);
				document.removeEventListener("pointercancel", that._drop);
				if (that._ghost) { that._ghost.remove(); that._ghost = null; }
				if (that._over) { that._over.classList.remove("repoioMvOver"); that._over = null; }
				that._drop = null;
			};
			document.addEventListener("pointermove", move);
			document.addEventListener("pointerup", up);
			document.addEventListener("pointercancel", this._drop);
		},
		_move: function (e, id) {
			var that = this, x = e.clientX, y = e.clientY, at = this._at[id], from = { x: at.x, y: at.y }, moved = false;
			if (e.button !== 0) { return; }
			this._follow(function (m) {
				var dx = (m.clientX - x) / that._view.k, dy = (m.clientY - y) / that._view.k;
				if (!moved && Math.abs(dx) + Math.abs(dy) < 4) { return; }
				moved = true;
				that._moved = true;
				that._at[id] = that._put[id] = { x: from.x + dx, y: from.y + dy };
				that._cards[id].style.left = that._at[id].x + "px";
				that._cards[id].style.top = that._at[id].y + "px";
				that._lines();
			}, function () { if (!moved) { that._pick(id); } });
		},
		_cardAt: function (e, but) {
			var u = document.elementFromPoint(e.clientX, e.clientY), c = u && u.closest ? u.closest(".repoioMvCard") : null;
			return c && this._stage.contains(c) && c.dataset.table !== but ? c : null;
		},
		_connect: function (e, id) {
			var that = this;
			if (e.button !== 0) { return; }
			e.preventDefault();
			this._follow(function (m) {
				var r = that.getDomRef().getBoundingClientRect(), v = that._view, a = that._at[id], over = that._cardAt(m, id);
				if (that._over !== over) {
					if (that._over) { that._over.classList.remove("repoioMvOver"); }
					if (over) { over.classList.add("repoioMvOver"); }
					that._over = over;
				}
				if (!that._ghost) { that._ghost = svg("path", { "class": "repoioMvGhost" }); that._svg.appendChild(that._ghost); }
				that._ghost.setAttribute("d", that._curve({ x: a.x + W / 2, y: a.y + H + 5 }, { x: (m.clientX - r.left - v.x) / v.k, y: (m.clientY - r.top - v.y) / v.k }));
			}, function (u) {
				var to = that._cardAt(u, id);
				if (to) { that.fireConnect({ from: id, to: to.dataset.table }); }
			});
		}
	});
});
