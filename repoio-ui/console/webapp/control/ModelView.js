/*
 * ModelView — source tables as cards with their columns, and the links between them as lines from column to column
 * (openspec/changes/source-table-model-view). A saved link is a solid line, a suggestion a dashed one. A mouse or pen
 * links two columns by dragging one onto the other; a line, or the button on a card's head, opens the link (keyboard and
 * touch). Cards are moved by their head. The page owns the data: the control draws what it gets and tells what was done.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/IconPool",
	"sap/ui/core/ResizeHandler"
], function (Control, IconPool, ResizeHandler) {
	"use strict";

	var CARD = 256, STEP = 24, SEARCH_FROM = 9, SVG = "http://www.w3.org/2000/svg";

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

	return Control.extend("repoio.console.control.ModelView", {
		metadata: {
			properties: {
				/* [{ id, name, sub, main, columns: [{ name, key }] }]; one main table, drawn in the middle */
				tables: { type: "object", defaultValue: [] },
				/* [{ id, from, to (table ids), saved, label, pairs: [{ from, to, fuzzy }] }] */
				links: { type: "object", defaultValue: [] },
				/* { search, open, link (with {0} and {1}), saved, suggested } */
				texts: { type: "object", defaultValue: {} }
			},
			events: {
				/* one column dropped on a column of another table */
				connect: { parameters: { from: { type: "object" }, to: { type: "object" } } },
				openLink: { parameters: { id: { type: "string" } } },
				/* the button on a card's head: its link, or a new one */
				openTable: { parameters: { id: { type: "string" } } }
			}
		},

		init: function () { this._at = {}; this._q = {}; this._scroll = {}; },
		exit: function () { this._stop(); },
		onBeforeRendering: function () { this._stop(); },
		_stop: function () {
			if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; }
			if (this._drop) { this._drop(); }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioMv").attr("dir", "ltr").openEnd().close("div");
			}
		},

		onAfterRendering: function () {
			var that = this;
			this._draw();
			this._rh = ResizeHandler.register(this, function () { that._place(); that._lines(); });
		},

		_text: function (k, a) {
			return (a || []).reduce(function (s, v, i) { return s.replace("{" + i + "}", v); }, (this.getTexts() || {})[k] || "");
		},

		_draw: function () {
			var that = this, dom = this.getDomRef(), linked = {};
			dom.textContent = "";
			this._area = el("div", "repoioMvArea");
			this._svg = document.createElementNS(SVG, "svg");
			this._svg.setAttribute("class", "repoioMvLines");
			this._area.appendChild(this._svg);
			dom.appendChild(this._area);
			(this.getLinks() || []).forEach(function (l) {
				l.pairs.forEach(function (p) { linked[l.from + "|" + p.from] = true; linked[l.to + "|" + p.to] = true; });
			});
			this._cards = {};
			(this.getTables() || []).forEach(function (t) { that._cards[t.id] = that._card(t, linked); that._area.appendChild(that._cards[t.id]); });
			this._place();
			this._lines();
		},

		/* The linked columns come first, so their lines are in sight without scrolling; the others keep their order. */
		_card: function (t, linked) {
			var that = this, card = el("div", "repoioMvCard" + (t.main ? " repoioMvMain" : "")), head = el("div", "repoioMvHead"),
				names = el("div", "repoioMvNames"), body = el("div", "repoioMvBody");
			card.setAttribute("role", "group");
			card.setAttribute("aria-label", t.name);
			names.appendChild(el("div", "repoioMvName", t.name));
			names.appendChild(el("div", "repoioMvSub", t.sub));
			head.title = t.name + " · " + t.sub;
			head.appendChild(icon("table-view"));
			head.appendChild(names);
			if (!t.main) {
				var b = el("button", "repoioMvBtn");
				b.type = "button";
				b.title = this._text("open");
				b.setAttribute("aria-label", this._text("open") + " " + t.name);
				b.appendChild(icon("chain-link"));
				b.addEventListener("click", function () { that.fireOpenTable({ id: t.id }); });
				head.appendChild(b);
			}
			this._movable(card, head, t.id);
			card.appendChild(head);
			if (t.columns.length >= SEARCH_FROM) {
				var q = el("input", "repoioMvSearch");
				q.type = "search";
				q.value = this._q[t.id] || "";
				q.placeholder = this._text("search");
				q.setAttribute("aria-label", this._text("search") + " " + t.name);
				q.addEventListener("input", function () { that._q[t.id] = q.value; that._filter(body, q.value); that._lines(); });
				card.appendChild(q);
			}
			t.columns.slice().sort(function (a, b) { return (linked[t.id + "|" + b.name] ? 1 : 0) - (linked[t.id + "|" + a.name] ? 1 : 0); }).forEach(function (c) {
				var r = el("div", "repoioMvRow" + (linked[t.id + "|" + c.name] ? " repoioMvLinked" : ""));
				r.dataset.table = t.id;
				r.dataset.column = c.name;
				r.title = c.name;
				r.appendChild(el("span", "repoioMvCol", c.name));
				if (c.key) { r.appendChild(icon("key")); }
				r.addEventListener("pointerdown", function (e) { that._drag(e, r); });
				body.appendChild(r);
			});
			this._filter(body, this._q[t.id] || "");
			body.addEventListener("scroll", function () { that._scroll[t.id] = body.scrollTop; that._lines(); });
			card.appendChild(body);
			return card;
		},
		_filter: function (body, q) {
			q = q.trim().toLowerCase();
			Array.prototype.forEach.call(body.children, function (r) { r.hidden = !!q && r.dataset.column.toLowerCase().indexOf(q) < 0; });
		},

		/* The main table in the middle, the others on its right and left in turn; a card the user moved stays there. */
		_place: function () {
			var that = this, main = null, y = [STEP, STEP], side = 0, others = [], bottom = 0,
				width = Math.max(this.getDomRef().clientWidth, 3 * CARD + 4 * 56);
			(this.getTables() || []).forEach(function (t) { if (t.main) { main = t; } else { others.push(t); } });
			if (!main) { return; }
			var put = function (id, x, top) {
				var c = that._cards[id], at = that._at[id] || { x: x, y: top };
				c.style.left = Math.max(0, Math.min(at.x, width - CARD)) + "px";
				c.style.top = at.y + "px";
				c.querySelector(".repoioMvBody").scrollTop = that._scroll[id] || 0;
				bottom = Math.max(bottom, at.y + c.offsetHeight);
			};
			put(main.id, (width - CARD) / 2, STEP);
			others.forEach(function (t) {
				put(t.id, side ? STEP : width - CARD - STEP, y[side]);
				y[side] += that._cards[t.id].offsetHeight + STEP;
				side = 1 - side;
			});
			this._area.style.width = width + "px";
			this._area.style.height = Math.max(320, bottom + STEP) + "px";
		},

		_row: function (table, column) {
			var card = this._cards[table];
			return card && Array.prototype.filter.call(card.querySelectorAll(".repoioMvRow"), function (r) { return r.dataset.column === column; })[0];
		},
		/* Where a line meets a column: its row's middle, kept inside the card's list when the row is scrolled away or hidden */
		_end: function (table, column, right) {
			var a = this._area.getBoundingClientRect(), card = this._cards[table], row = this._row(table, column);
			if (!card) { return null; }
			var c = card.getBoundingClientRect(), b = card.querySelector(".repoioMvBody").getBoundingClientRect(),
				r = row && !row.hidden ? row.getBoundingClientRect() : b, y = r.top + r.height / 2;
			return { x: (right ? c.right : c.left) - a.left, y: Math.max(b.top + 6, Math.min(b.bottom - 6, y)) - a.top };
		},
		_curve: function (p, q, pr, qr) {
			var d = Math.max(32, Math.abs(q.x - p.x) / 2);
			return "M" + p.x + " " + p.y + "C" + (p.x + (pr ? d : -d)) + " " + p.y + " " + (q.x + (qr ? d : -d)) + " " + q.y + " " + q.x + " " + q.y;
		},
		_lines: function () {
			var that = this, svg = this._svg, had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.link : null;
			if (!svg) { return; }
			svg.textContent = "";
			(this.getLinks() || []).forEach(function (l) {
				var A = that._cards[l.from], B = that._cards[l.to];
				if (!A || !B) { return; }
				var g = document.createElementNS(SVG, "g"), title = document.createElementNS(SVG, "title"),
					ra = A.offsetLeft + CARD / 2 <= B.offsetLeft + CARD / 2;
				g.setAttribute("class", "repoioMvLink" + (l.saved ? "" : " repoioMvHint"));
				g.setAttribute("tabindex", "0");
				g.setAttribute("role", "button");
				g.dataset.link = l.id;
				title.textContent = that._text(l.saved ? "saved" : "suggested") + ": " + l.label;
				g.setAttribute("aria-label", title.textContent);
				g.appendChild(title);
				l.pairs.forEach(function (p) {
					var a = that._end(l.from, p.from, ra), b = that._end(l.to, p.to, !ra), d = that._curve(a, b, ra, !ra);
					["repoioMvHit", "repoioMvLine"].forEach(function (cls) {
						var path = document.createElementNS(SVG, "path");
						path.setAttribute("d", d);
						path.setAttribute("class", cls);
						g.appendChild(path);
					});
					[a, b].forEach(function (e) {
						var dot = document.createElementNS(SVG, "circle");
						dot.setAttribute("cx", e.x); dot.setAttribute("cy", e.y); dot.setAttribute("r", 4);
						g.appendChild(dot);
					});
				});
				var open = function () { that.fireOpenLink({ id: l.id }); };
				g.addEventListener("click", open);
				g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
				svg.appendChild(g);
				if (had === l.id) { g.focus(); }
			});
		},

		/* Follows the pointer until it is let go (or the control is drawn again): move(e), then done(e) */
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
		/* A column dragged onto another table's column. Touch scrolls the list instead: it links from the card's button. */
		_drag: function (e, row) {
			var that = this, area = this._area.getBoundingClientRect();
			if (e.button !== 0 || e.pointerType === "touch") { return; }
			e.preventDefault();
			this._follow(function (m) {
				var under = document.elementFromPoint(m.clientX, m.clientY), over = under && under.closest ? under.closest(".repoioMvRow") : null,
					right = m.clientX - area.left > that._cards[row.dataset.table].offsetLeft + CARD / 2,
					p = that._end(row.dataset.table, row.dataset.column, right);
				area = that._area.getBoundingClientRect();
				if (over && (!that._area.contains(over) || over.dataset.table === row.dataset.table)) { over = null; }
				if (that._over !== over) {
					if (that._over) { that._over.classList.remove("repoioMvOver"); }
					if (over) { over.classList.add("repoioMvOver"); }
					that._over = over;
				}
				if (!that._ghost) {
					that._ghost = document.createElementNS(SVG, "path");
					that._ghost.setAttribute("class", "repoioMvGhost");
					that._svg.appendChild(that._ghost);
				}
				that._ghost.setAttribute("d", that._curve(p, { x: m.clientX - area.left, y: m.clientY - area.top }, right, !right));
			}, function (u) {
				var under = document.elementFromPoint(u.clientX, u.clientY), to = under && under.closest ? under.closest(".repoioMvRow") : null;
				if (to && that._area.contains(to) && to.dataset.table !== row.dataset.table) {
					that.fireConnect({ from: { table: row.dataset.table, column: row.dataset.column }, to: { table: to.dataset.table, column: to.dataset.column } });
				}
			});
		},
		_movable: function (card, head, id) {
			var that = this;
			head.addEventListener("pointerdown", function (e) {
				if (e.button !== 0 || e.target.closest("button")) { return; }
				var x = e.clientX - card.offsetLeft, y = e.clientY - card.offsetTop;
				e.preventDefault();
				that._follow(function (m) {
					that._at[id] = { x: Math.max(0, m.clientX - x), y: Math.max(0, m.clientY - y) };
					that._place();
					that._lines();
				}, function () { /* it stays where it was let go */ });
			});
		}
	});
});
