/*
 * DomainHelicopter — the ontology page (openspec/changes/ontology-helicopter-view): every governed domain from above,
 * one dot per golden record. Each domain is a cluster in its colour; inside it the groups the user chose (by default a
 * customer's governorate then city), each group a network cluster of its records — nodes scattered around a few cores,
 * most small and a few large — coloured by quality (high, middle, low, unscored), drawn from the counts — no record is read for that. An opened group shows its records themselves
 * (the page the controller read): their own colour, a pin on a record sharing a value with another golden record and a
 * line to the others, names when close. A pin with a count marks a group with shared values. Links the user picks (an
 * attribute naming another golden record) are blue: a curve between two domains with their number, and in an opened
 * group a line from a record to the record it names. Canvas, drawn on the UI5
 * lifecycle; zoom, pan, fly to a domain, group or record. Far out, a cluster draws a sample of its nodes at a readable
 * size (its chip keeps the real count) so a domain of a million records still draws at once. White background.
 *
 * The control draws what it is given; the controller reads the API (util/goldenMap).
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler"
], function (Control, ResizeHandler) {
	"use strict";

	var SP = 2.6, MIN = 0.3, MAX = 40, SEP = "\u001f",
		COL = { high: "#7fb89a", mid: "#e6c07f", low: "#d98a90", none: "#c9d1da" },
		SRC = { c4c: "#8c7ae6", erp: "#6f9fd8", s4: "#6f9fd8", excel: "#69b3a8", csv: "#69b3a8", file: "#69b3a8", other: "#b8a99a" },
		FAINT = "rgba(201,209,218,0.35)",
		/* a soft colour per group of a domain, so each cluster reads as its own (the nodes keep the quality colours) */
		HUES = ["#8c7ae6", "#5fa3d9", "#5bb39f", "#e39a5c", "#d47fae", "#8fb85a", "#c9a14a", "#6c8fd6", "#b07cc6", "#4fb3c4"], LINK = "rgba(96,132,190,", PIN = "#c76a73";

	function band(q) { return q === null || q === undefined || q === "" ? "none" : q >= 90 ? "high" : q >= 80 ? "mid" : "low"; }
	/* spiral packing: the largest first in the middle, each next one at the first place on a spiral where it fits */
	function pack(items, gap) {
		var placed = [];
		items.slice().sort(function (a, b) { return b.r - a.r; }).forEach(function (n, i) {
			if (!i) { n.x = 0; n.y = 0; placed.push(n); return; }
			for (var t = 0; t < 20000; t++) {
				var a = t * 0.25, d = (placed[0].r + n.r) * 0.6 + t * 0.9, x = d * Math.cos(a), y = d * Math.sin(a);
				if (placed.every(function (p) { var dx = p.x - x, dy = p.y - y; return dx * dx + dy * dy > (p.r + n.r + gap) * (p.r + n.r + gap); })) { n.x = x; n.y = y; break; }
			}
			placed.push(n);
		});
		var R = 0;
		placed.forEach(function (n) { R = Math.max(R, Math.sqrt(n.x * n.x + n.y * n.y) + n.r); });
		return R;
	}
	function cityR(n) { return Math.max(6, SP * Math.sqrt(n || 0) + 4); }
	/* a fixed pseudo-random number in [0, 1) for a record's place in its cluster: the same picture on every draw */
	function hash(i, s) { var x = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return x - Math.floor(x); }
	/* where the i-th record of a cluster of radius R sits: scattered, a little clumped around three cores like a network */
	function spot(i, R, cx, cy) {
		var a = 2 * Math.PI * hash(i, 1), d = R * 0.8 * Math.sqrt(hash(i, 2)), sub = Math.floor(hash(i, 3) * 3), sa = sub * 2.094 + 0.6,
			x = d * Math.cos(a), y = d * Math.sin(a);
		return { x: cx + x * 0.62 + Math.cos(sa) * R * 0.3, y: cy + y * 0.62 + Math.sin(sa) * R * 0.3 };
	}
	/* a node's size: most small, a few large, as in a network drawing */
	function size(i) { return 0.55 + 2.2 * Math.pow(hash(i, 4), 5); }

	return Control.extend("repoio.console.control.DomainHelicopter", {
		metadata: {
			properties: {
				/* { domains: [{ key, name, color, levels: [{ label }], places: [{ level, key, parent, records, high, low, unscored, shared, avgQuality }] }],
				     links: [{ from, to, n }] — links between the domains' records, by pair of domains } */
				map: { type: "object", defaultValue: {} },
				/* the opened group: { domain, gov, city, records: [{ id, name, quality, shared: [group, size] | null, links: [{ dom, id }] }] } */
				opened: { type: "object", defaultValue: null },
				/* the picked thing: "d:<domain>", "g:<domain>␟<group>", "p:<domain>␟<group>␟<sub-group>" or "r:<domain>␟<master ID>" */
				selected: { type: "string", defaultValue: "" },
				/* the viewer's settings: { color: "quality"|"source", size: "varied"|"same", focus: "all"|"low"|"none"|"shared"|"source",
				   source: system, domains: { key: false to hide }, pins, labels, web, circles } (booleans, default true) */
				settings: { type: "object", defaultValue: {} },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: { select: { parameters: { key: { type: "string" } } } }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioHeli").attr("role", "img").attr("aria-label", c.getAriaLabel()).openEnd();
				rm.openStart("canvas").class("repoioHeliCanvas").openEnd().close("canvas");
				rm.openStart("div").class("repoioNetCard").attr("aria-hidden", "true").openEnd().close("div");
				rm.close("div");
			}
		},

		setMap: function (v) {
			var keep = this._fitted && this._sameShape(v);
			this.setProperty("map", v, true); this._layout();
			if (!keep) { this._fit(); }
			this._paint(); return this;
		},
		setOpened: function (v) { this.setProperty("opened", v, true); this._paint(); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._paint(); return this; },
		setSettings: function (v) { var hide = JSON.stringify((v || {}).domains || {}) !== JSON.stringify(this._set().domains || {}); this.setProperty("settings", v, true); this._layout(); if (hide) { this._fit(); } this._paint(); return this; },
		_set: function () { return this.getProperty("settings") || {}; },
		_on: function (k) { return this._set()[k] !== false; },
		_sz: function (i) { return this._set().size === "same" ? 1 : size(i); },
		/* a record's colour: its quality band, or its source system */
		_colRec: function (r) { return this._set().color === "source" ? (SRC[r.source] || SRC.other) : COL[band(r.quality)]; },
		/* does a record match the focus (the others fade) */
		_match: function (r) {
			var f = this._set().focus || "all";
			return f === "all" || (f === "low" && band(r.quality) === "low") || (f === "none" && band(r.quality) === "none") ||
				(f === "shared" && !!r.shared) || (f === "source" && r.source === this._set().source);
		},
		/* the same domains as before: a regrouped domain keeps the view where it is */
		_sameShape: function (v) {
			var a = (this._doms || []).map(function (d) { return d.key; }), b = ((v || {}).domains || []).filter(function (d) { return (d.places || []).length; });
			return a.length > 0 && a.length === b.length && b.every(function (d, i) { return d.key === a[i]; });
		},

		onAfterRendering: function () {
			var that = this, el = this.getDomRef(), cv = el.querySelector("canvas");
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._size(); if (!that._fitted) { that._fit(); } that._paint(); }); }
			this._z = this._z || { k: 1, x: 0, y: 0 };
			cv.addEventListener("wheel", function (e) {
				e.preventDefault();
				var b = cv.getBoundingClientRect();
				// soft shadows wait until the wheel stops: moving draws flat, so it stays smooth on large domains
				that._moving = true; clearTimeout(that._still);
				that._still = setTimeout(function () { that._moving = false; that._paint(); }, 160);
				that.zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - b.left, e.clientY - b.top);
			}, { passive: false });
			cv.addEventListener("pointerdown", function (e) {
				var x0 = e.clientX, y0 = e.clientY, z0 = { x: that._z.x, y: that._z.y }, moved = false;
				var mv = function (m) {
					if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) > 3) { moved = true; el.classList.add("repoioHeliPan"); }
					that._z.x = z0.x + m.clientX - x0; that._z.y = z0.y + m.clientY - y0; that._moving = true; that._paint();
				};
				var up = function (u) {
					window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); el.classList.remove("repoioHeliPan");
					if (that._moving) { that._moving = false; that._paint(); }
					if (!moved) { var b = cv.getBoundingClientRect(), hit = that._hit(u.clientX - b.left, u.clientY - b.top); if (hit) { that.fireSelect({ key: hit }); } }
				};
				window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
			});
			cv.addEventListener("mousemove", function (e) { var b = cv.getBoundingClientRect(); that._hover(e.clientX - b.left, e.clientY - b.top); });
			cv.addEventListener("mouseleave", function () { that._card(null); if (that._hotKey) { that._hotKey = ""; that._paint(); } });
			this._size();
			this._layout();
			if (!this._fitted) { this._fit(); }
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

		/* domains as clusters of their groups, each group of its sub-groups, each sub-group a network cluster of its records' dots */
		_layout: function () {
			var hide = this._set().domains || {}, doms = ((this.getMap() || {}).domains || []).filter(function (d) { return (d.places || []).length && hide[d.key] !== false; });
			doms.forEach(function (D) {
				var P = D.places, top = P.filter(function (p) { return p.level === 1; }), all = P.filter(function (p) { return p.level === 0; })[0], govs = {};
				D.govs = top.length ? top.map(function (p) { return (govs[p.key] = { p: p, cities: [], dom: D }); })
					: all ? [{ p: all, cities: [], dom: D, whole: true }] : [];
				P.filter(function (p) { return p.level === 2; }).forEach(function (c) { if (govs[c.parent]) { govs[c.parent].cities.push({ p: c }); } });
				D.govs.forEach(function (g) {
					if (!g.cities.length) { g.cities.push({ p: g.p, whole: true }); g.cities[0].x = 0; g.cities[0].y = 0; }
					g.cities.forEach(function (c) { c.r = cityR(c.p.records); c.gov = g; });
					g.r = g.cities.length === 1 && g.cities[0].whole ? g.cities[0].r + (g.whole ? 0 : 10) : pack(g.cities, 6) + 14;
				});
				D.govs.slice().sort(function (a, b) { return b.p.records - a.p.records; }).forEach(function (g, i) { g.hue = HUES[i % HUES.length]; });
				D.r = (D.govs.length === 1 ? D.govs[0].r : pack(D.govs, 36)) + 24;
				if (D.govs.length === 1) { D.govs[0].x = 0; D.govs[0].y = 0; }
			});
			this._R = doms.length ? pack(doms, 140) : 0;
			this._doms = doms;
		},
		_fit: function () {
			if (!this._w || !this._R) { return; }
			var k = Math.min(this._w, this._h) / (2 * this._R + 80);
			this._z = { k: k, x: 0, y: 0 }; this._fitted = true;
		},
		fit: function () { this._fit(); this._paint(); },
		zoomAt: function (f, sx, sy) {
			var z = this._z, k = Math.max(MIN * this._base(), Math.min(MAX, z.k * f)), cx = this._w / 2, cy = this._h / 2;
			// keep the point under the pointer still
			var wx = (sx - cx - z.x) / z.k, wy = (sy - cy - z.y) / z.k;
			z.x = sx - cx - wx * k; z.y = sy - cy - wy * k; z.k = k;
			this._paint();
		},
		zoom: function (f) { this.zoomAt(f, this._w / 2, this._h / 2); },
		_base: function () { return this._R ? Math.min(this._w, this._h) / (2 * this._R + 80) : 1; },
		/* glide to a world point at a zoom */
		flyTo: function (x, y, k) {
			var that = this, z0 = Object.assign({}, this._z), z1 = { k: k, x: -x * k, y: -y * k }, t0 = performance.now();
			cancelAnimationFrame(this._raf);
			var step = function (t) {
				var u = Math.min(1, (t - t0) / 600), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
				that._z = { k: z0.k + (z1.k - z0.k) * e, x: z0.x + (z1.x - z0.x) * e, y: z0.y + (z1.y - z0.y) * e };
				that._moving = u < 1;
				that._paint();
				if (u < 1) { that._raf = requestAnimationFrame(step); }
			};
			this._raf = requestAnimationFrame(step);
		},
		_dom: function (key) { return (this._doms || []).filter(function (d) { return d.key === key; })[0]; },
		_fitK: function (r) { return Math.min(MAX, Math.min(this._w, this._h) / (2 * r + 90)); },
		/* fly to a domain (dom), a group in it (dom, gov) or a sub-group (dom, gov, city) */
		flyToPlace: function (dom, gov, city) {
			var D = this._dom(dom);
			if (!D) { return; }
			var g = gov === undefined || gov === null ? null : D.govs.filter(function (x) { return !x.whole && x.p.key === gov; })[0];
			if (!g) { this.flyTo(D.x, D.y, this._fitK(D.r)); return; }
			var c = city !== undefined && city !== null ? g.cities.filter(function (x) { return !x.whole && x.p.key === city; })[0] : null, t = c || g;
			this.flyTo(D.x + g.x + (c ? c.x : 0), D.y + g.y + (c ? c.y : 0), this._fitK(t.r));
		},
		flyToRecord: function (dom, id) {
			var r = this._recPos && this._recPos[dom + SEP + id];
			if (r) { this.flyTo(r.x, r.y, Math.max(this._z.k, 9)); }
		},

		/* the opened group's layout node, from { domain, gov, city } (gov null: the whole domain; city null: the whole group) */
		_opened: function () {
			var O = this.getOpened(), D = O && this._dom(O.domain);
			if (!D) { return null; }
			var g = D.govs.filter(function (x) { return O.gov === null || O.gov === undefined ? x.whole : !x.whole && x.p.key === O.gov; })[0];
			var c = g && g.cities.filter(function (x) { return O.city === null || O.city === undefined ? x.whole : !x.whole && x.p.key === O.city; })[0];
			return c ? { D: D, g: g, c: c, recs: O.records || [] } : null;
		},
		_key: function (D, g, c) {
			return g.whole ? "d:" + D.key : c.whole ? "g:" + D.key + SEP + g.p.key : "p:" + D.key + SEP + g.p.key + SEP + c.p.key;
		},

		_paint: function () {
			var el = this.getDomRef(), cv = el && el.querySelector("canvas");
			if (!cv || !this._doms) { return; }
			var ctx = cv.getContext("2d"), z = this._z, dpr = this._dpr || 1, w = this._w, h = this._h, k = z.k, sel = this.getSelected(),
				op = this._opened(), that = this, fam = getComputedStyle(el).fontFamily;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, w, h);
			ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 + z.x), dpr * (h / 2 + z.y));
			// the part of the world in view, to skip what is off screen
			var vx0 = (-w / 2 - z.x) / k, vx1 = (w / 2 - z.x) / k, vy0 = (-h / 2 - z.y) / k, vy1 = (h / 2 - z.y) / k,
				vis = function (x, y, r) { return x + r > vx0 && x - r < vx1 && y + r > vy0 && y - r < vy1; };
			this._recPos = {};
			// a record picked: everything else fades so the record and what it is tied to stand out (no noise)
			this._dim = sel.indexOf("r:") === 0 ? 0.12 : 1;
			ctx.globalAlpha = this._dim;
			this._doms.forEach(function (D) {
				if (!vis(D.x, D.y, D.r)) { return; }
				// the domain: a soft glow in its colour, fading out at its edge (no ring)
				ctx.beginPath(); ctx.arc(D.x, D.y, D.r, 0, 2 * Math.PI);
				var glow = ctx.createRadialGradient(D.x, D.y, 0, D.x, D.y, D.r);
				glow.addColorStop(0, that._tint(D.color, sel === "d:" + D.key ? 0.09 : 0.05)); glow.addColorStop(0.75, that._tint(D.color, sel === "d:" + D.key ? 0.05 : 0.025));
				glow.addColorStop(1, that._tint(D.color, 0)); ctx.fillStyle = glow; ctx.fill();
				D.govs.forEach(function (g) {
					var gx = D.x + g.x, gy = D.y + g.y, gkey = "g:" + D.key + SEP + g.p.key;
					if (!vis(gx, gy, g.r)) { return; }
					// each group in its own circle (a setting); the picked one dashed in violet
					if (!g.whole && (sel === gkey || that._on("circles"))) {
						var lift = sel === gkey || that._hotKey === gkey;
						ctx.save();
						ctx.shadowColor = that._tint(g.hue, lift ? 0.35 : 0.2); ctx.shadowBlur = that._moving ? 0 : (lift ? 34 : 20) * dpr; ctx.shadowOffsetY = (lift ? 8 : 4) * dpr;
						ctx.beginPath(); ctx.arc(gx, gy, g.r, 0, 2 * Math.PI);
						ctx.fillStyle = "rgba(255,255,255,0.82)"; ctx.fill();
						ctx.restore();
						// a wash of its colour from the top, as light through glass
						var wash = ctx.createLinearGradient(gx, gy - g.r, gx, gy + g.r);
						wash.addColorStop(0, that._tint(g.hue, lift ? 0.18 : 0.12)); wash.addColorStop(1, that._tint(g.hue, 0.02));
						ctx.beginPath(); ctx.arc(gx, gy, g.r, 0, 2 * Math.PI); ctx.fillStyle = wash; ctx.fill();
						ctx.lineWidth = (lift ? 1.6 : 1) / k; ctx.strokeStyle = that._tint(g.hue, lift ? 0.7 : 0.35); ctx.stroke();
					}
					g.cities.forEach(function (c) {
						var cx = gx + c.x, cy = gy + c.y;
						if (!vis(cx, cy, c.r)) { return; }
						var isOpen = op && op.c === c, ckey = that._key(D, g, c);
						if ((sel === ckey && !c.whole) || isOpen) {
							ctx.beginPath(); ctx.arc(cx, cy, c.r, 0, 2 * Math.PI);
							ctx.lineWidth = 1.2 / k; ctx.strokeStyle = "rgba(93,54,255,0.5)"; ctx.setLineDash([5 / k, 4 / k]); ctx.stroke(); ctx.setLineDash([]);
						} else if (!c.whole && that._on("circles")) {
							// a sub-group's own bubble, in its group's colour, lighter; lifted under the pointer
							var hot = that._hotKey === ckey;
							ctx.save();
							ctx.shadowColor = that._tint(g.hue, hot ? 0.3 : 0.12); ctx.shadowBlur = that._moving ? 0 : (hot ? 22 : 10) * dpr; ctx.shadowOffsetY = (hot ? 5 : 2) * dpr;
							ctx.beginPath(); ctx.arc(cx, cy, c.r, 0, 2 * Math.PI);
							ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.fill();
							ctx.restore();
							ctx.lineWidth = (hot ? 1.2 : 0.8) / k; ctx.strokeStyle = that._tint(g.hue, hot ? 0.55 : 0.25); ctx.stroke();
						}
						if (isOpen) { that._paintDots(ctx, cx, cy, c.p, k, c.r, op.recs); that._paintRecords(ctx, cx, cy, c.r, D.key, op.recs, k, sel, fam); } else { that._paintDots(ctx, cx, cy, c.p, k, c.r); }
						// a pin on a group with shared values, its count beside it
						if (c.p.shared > 0 && k * c.r > 10) { that._pin(ctx, cx, cy - c.r, k, c.p.shared); }
						if (!c.whole && k * c.r > 26 && !isOpen && that._on("labels")) { that._chip(ctx, (c.p.key || that._none()) + " · " + c.p.records.toLocaleString("en-US"), cx, cy, fam, k, g.hue); }
					});
					if (g.p.shared > 0 && !g.whole && k * g.r < 40) { that._pin(ctx, gx + g.r * 0.7, gy - g.r * 0.7, k, g.p.shared); }
				});
			});
			ctx.globalAlpha = this._dim;
			this._paintDomainLinks(ctx, k, fam);
			// names over everything, with a halo so they read on the dots: the domains, then their groups when big enough
			this._doms.forEach(function (D) {
				if (!vis(D.x, D.y, D.r + 60 / k)) { return; }
				var tot = D.places.filter(function (p) { return p.level === 0; })[0];
				that._chip(ctx, D.name + (tot ? " · " + tot.records.toLocaleString("en-US") : ""), D.x, D.y - D.r - 6 / k, fam, k, D.color, true, sel === "d:" + D.key, 1.25);
				D.govs.forEach(function (g) {
					// one group filling the domain: its name in a chip inside, never on top of the domain's name
					if (g.whole || k * g.r < 24 || !vis(D.x + g.x, D.y + g.y, g.r + 40 / k)) { return; }
					if (!that._on("labels")) { return; }
					if (D.govs.length === 1) { that._chip(ctx, (g.p.key || that._none()) + " · " + g.p.records.toLocaleString("en-US"), D.x + g.x, D.y + g.y - g.r * 0.92, fam, k); return; }
					that._chip(ctx, (g.p.key || that._none()) + " · " + g.p.records.toLocaleString("en-US"), D.x + g.x, D.y + g.y - g.r, fam, k, g.hue, true,
						sel === "g:" + D.key + SEP + g.p.key);
				});
			});
			ctx.globalAlpha = 1;
			this._paintFocus(ctx, k, sel, fam);
		},
		/* the picked record over the faded screen: the records tied to it (sharing a value, or linked) at full strength with
		   their lines, then the record itself — larger, ringed, with its name in a chip */
		_paintFocus: function (ctx, k, sel, fam) {
			if (sel.indexOf("r:") !== 0) { return; }
			var P = this._recPos[sel.slice(2)], that = this;
			if (!P) { return; }
			var r = P.r, ties = [];
			Object.keys(this._recPos).forEach(function (key) {
				var Q = that._recPos[key];
				if (Q === P) { return; }
				var shared = r.shared && Q.r.shared && Q.r.shared[0] === r.shared[0] && Q.dom === P.dom,
					linked = (r.links || []).some(function (l) { return l.dom === Q.dom && l.id === Q.r.id; });
				if (shared || linked) { ties.push({ Q: Q, linked: linked }); }
			});
			ties.forEach(function (t) {
				ctx.lineWidth = 1.8 / k; ctx.strokeStyle = t.linked ? LINK + "0.85)" : "rgba(199,106,115,0.8)";
				ctx.beginPath(); ctx.moveTo(P.x, P.y); ctx.lineTo(t.Q.x, t.Q.y); ctx.stroke();
				var qr = (3 + t.Q.s) / k;
				ctx.beginPath(); ctx.arc(t.Q.x, t.Q.y, qr, 0, 2 * Math.PI); ctx.fillStyle = that._colRec(t.Q.r); ctx.fill();
				ctx.lineWidth = 1.5 / k; ctx.strokeStyle = "#fff"; ctx.stroke();
				that._label(ctx, t.Q.r.name || t.Q.r.id, t.Q.x, t.Q.y + qr + 11 / k, "600 " + 11 / k + "px " + fam, "#32363a", k);
			});
			var rad = (6 + 2 * P.s) / k;
			ctx.beginPath(); ctx.arc(P.x, P.y, rad * 2.2, 0, 2 * Math.PI); ctx.fillStyle = "rgba(93,54,255,0.12)"; ctx.fill();
			ctx.beginPath(); ctx.arc(P.x, P.y, rad, 0, 2 * Math.PI); ctx.fillStyle = this._colRec(r); ctx.fill();
			ctx.lineWidth = 3 / k; ctx.strokeStyle = "#5D36FF"; ctx.stroke();
			this._chip(ctx, (r.name || r.id) + " · " + r.id, P.x, P.y - rad * 2.2 - 12 / k, fam, k);
		},
		/* the links between domains: a curve between two domains, its weight growing with the number of links, the number on
		   it; links inside one domain as their number under its name */
		_paintDomainLinks: function (ctx, k, fam) {
			var that = this;
			((this.getMap() || {}).links || []).forEach(function (L) {
				var A = that._dom(L.from), B = that._dom(L.to);
				if (!A || !B) { return; }
				ctx.lineWidth = (1.2 + Math.log10(L.n + 1)) / k; ctx.strokeStyle = LINK + "0.55)";
				var mx, my;
				if (A === B) {
					// links inside one domain: their number under its name, no curve to cross the other domains
					that._label(ctx, ((that._texts || {}).inside || "") + " " + L.n.toLocaleString("en-US"), A.x, A.y - A.r + 16 / k, "700 " + 11 / k + "px " + fam, "#4d6f9f", k);
					return;
				} else {
					var dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d,
						x0 = A.x + ux * A.r, y0 = A.y + uy * A.r, x1 = B.x - ux * B.r, y1 = B.y - uy * B.r,
						qx = (x0 + x1) / 2 - uy * d * 0.12, qy = (y0 + y1) / 2 + ux * d * 0.12;
					ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(qx, qy, x1, y1); ctx.stroke();
					mx = (x0 + 2 * qx + x1) / 4; my = (y0 + 2 * qy + y1) / 4;
				}
				that._label(ctx, L.n.toLocaleString("en-US"), mx, my + 4 / k, "700 " + 11 / k + "px " + fam, "#4d6f9f", k);
			});
		},
		_label: function (ctx, t, x, y, font, color, k) {
			ctx.font = font; ctx.textAlign = "center"; ctx.lineJoin = "round";
			ctx.lineWidth = 4 / k; ctx.strokeStyle = "rgba(244,246,250,0.95)"; ctx.strokeText(t, x, y);
			ctx.fillStyle = color; ctx.fillText(t, x, y);
		},
		/* a group colour darkened for its name, so the words stay readable (about 4.5:1 on white) */
		_shade: function (hex) {
			var n = parseInt(hex.slice(1), 16), f = 0.55;
			return "rgb(" + Math.round((n >> 16 & 255) * f) + "," + Math.round((n >> 8 & 255) * f) + "," + Math.round((n & 255) * f) + ")";
		},
		_tint: function (hex, a) {
			var n = parseInt((hex || "#5D36FF").slice(1), 16);
			return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
		},
		/* a group's records drawn from its counts as a network cluster: each record a node scattered around the cluster's
		   cores, most small and a few large, coloured by its quality band (high, middle, low, unscored), with faint lines
		   to the cluster's centre (it belongs there). Far out (nodes under about two pixels apart) a sample of the cluster
		   is drawn at a readable size; its chip still gives the real count. With `shown` (an opened group's records read),
		   the rest after them, faded: what the page did not read. */
		_paintDots: function (ctx, cx, cy, p, k, R, shown) {
			var n = p.records || 0, hi = p.high || 0, lo = p.low || 0, no = p.unscored || 0, from = 0;
			if (shown) {
				shown.forEach(function (r) { var b = band(r.quality); if (b === "high") { hi--; } else if (b === "low") { lo--; } else if (b === "none") { no--; } });
				hi = Math.max(0, hi); lo = Math.max(0, lo); no = Math.max(0, no); from = shown.length;
			}
			var rest = n - from, mid = Math.max(0, rest - hi - lo - no), ends = [hi, hi + mid, hi + mid + lo, rest], cols = [COL.high, COL.mid, COL.low, COL.none],
				colOf = function (j) { return j < ends[0] ? cols[0] : j < ends[1] ? cols[1] : j < ends[2] ? cols[2] : cols[3]; },
				far = k * SP < 2.2 && !shown, m = far ? Math.min(rest, 260) : rest, step = m ? rest / m : 1, unit = far ? 2 / k : Math.max(0.6 / k, 1.25);
			if (!m) { return; }
			// faint lines from a sample of the nodes to the centre: the cluster's web
			if (this._on("web")) {
				ctx.lineWidth = 0.6 / k; ctx.strokeStyle = "rgba(120,135,155,0.22)"; ctx.beginPath();
				for (var w = 0; w < Math.min(m, 90); w++) {
					var q = spot(from + Math.floor(w * step), R, cx, cy); ctx.moveTo(cx, cy); ctx.lineTo(q.x, q.y);
				}
				ctx.stroke();
			}
			// counts know each node's quality band only: colour by source or a focus on shared / one source fades them all
			var set = this._set(), focus = set.focus || "all", bySrc = set.color === "source",
				keep = function (c) { return focus === "all" ? true : focus === "low" ? c === cols[2] : focus === "none" ? c === cols[3] : false; };
			ctx.globalAlpha = (shown ? 0.3 : 0.9) * this._dim;
			var round = unit * k > 1.2 && m < 8000;
			for (var j = 0; j < m; j++) {
				var idx = Math.floor(j * step), P = spot(from + idx, R, cx, cy), rr = unit * this._sz(from + idx), c0 = colOf(idx);
				ctx.fillStyle = !keep(c0) ? FAINT : bySrc ? COL.none : c0;
				if (round) { ctx.beginPath(); ctx.arc(P.x, P.y, rr, 0, 2 * Math.PI); ctx.fill(); } else { ctx.fillRect(P.x - rr, P.y - rr, 2 * rr, 2 * rr); }
			}
			ctx.globalAlpha = this._dim;
		},
		/* a label in a frosted pill with a soft shadow: a colour dot (its group or domain), the words, bold when strong,
		   violet when picked; scale enlarges it (the domains' names) */
		_chip: function (ctx, t, x, y, fam, k, dot, strong, on, scale) {
			var f = scale || 1, fs = 11 * f / k, h = 20 * f / k, pad = 10 * f / k, dr = dot ? 3.5 * f / k : 0, gap = dot ? 6 * f / k : 0, dpr = this._dpr || 1;
			ctx.font = (strong ? "700 " : "600 ") + fs + "px " + fam;
			var tw = ctx.measureText(t).width, w = tw + pad * 2 + dr * 2 + gap, x0 = x - w / 2, y0 = y - h / 2, r = h / 2;
			ctx.save();
			ctx.shadowColor = "rgba(29,45,62,0.14)"; ctx.shadowBlur = this._moving ? 0 : 10 * dpr; ctx.shadowOffsetY = 2 * dpr;
			ctx.beginPath(); ctx.moveTo(x0 + r, y0); ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, r); ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
			ctx.arcTo(x0, y0 + h, x0, y0, r); ctx.arcTo(x0, y0, x0 + w, y0, r); ctx.closePath();
			ctx.fillStyle = on ? "#f3efff" : "rgba(255,255,255,0.94)"; ctx.fill();
			ctx.restore();
			ctx.lineWidth = 1 / k; ctx.strokeStyle = on ? "rgba(93,54,255,0.6)" : "rgba(29,45,62,0.08)"; ctx.stroke();
			if (dot) { ctx.beginPath(); ctx.arc(x0 + pad + dr, y, dr, 0, 2 * Math.PI); ctx.fillStyle = dot; ctx.fill(); }
			ctx.fillStyle = on ? "#5D36FF" : "#1d2d3e"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
			ctx.fillText(t, x0 + pad + dr * 2 + gap, y + 0.5 / k); ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
		},
		/* an opened group's own records: their colour, pins and lines for shared values, names when close */
		_paintRecords: function (ctx, cx, cy, R, dom, recs, k, sel, font) {
			var that = this, groups = {};
			recs.forEach(function (r, i) {
				var S = spot(i, R, cx, cy), P = { x: S.x, y: S.y, r: r, dom: dom, s: that._sz(i) };
				that._recPos[dom + SEP + r.id] = P;
				if (r.shared) { (groups[r.shared[0]] = groups[r.shared[0]] || []).push(P); }
			});
			// the records sharing a value, joined
			ctx.lineWidth = 1.2 / k; ctx.strokeStyle = "rgba(201,110,118,0.45)";
			Object.keys(groups).forEach(function (gk) {
				var gs = groups[gk];
				for (var i = 1; i < gs.length; i++) { ctx.beginPath(); ctx.moveTo(gs[0].x, gs[0].y); ctx.lineTo(gs[i].x, gs[i].y); ctx.stroke(); }
			});
			// the records each names (or is named by): a line to it when it is drawn, else a short dashed line toward its domain
			ctx.lineWidth = 1.3 / k; ctx.strokeStyle = LINK + "0.6)";
			recs.forEach(function (r) {
				var P = that._recPos[dom + SEP + r.id];
				(r.links || []).forEach(function (l) {
					var Q = that._recPos[l.dom + SEP + l.id], D = !Q && that._dom(l.dom), tx, ty;
					if (Q) { tx = Q.x; ty = Q.y; } else {
						var ax = D && l.dom !== dom ? D.x - P.x : P.x - cx, ay = D && l.dom !== dom ? D.y - P.y : P.y - cy, len = Math.hypot(ax, ay) || 1;
						tx = P.x + ax / len * 26 / k; ty = P.y + ay / len * 26 / k; ctx.setLineDash([3 / k, 2 / k]);
					}
					ctx.beginPath(); ctx.moveTo(P.x, P.y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
				});
			});
			recs.forEach(function (r) {
				var P = that._recPos[dom + SEP + r.id], on = sel === "r:" + dom + SEP + r.id, rad = Math.max(0.9 * P.s, 2.2 * P.s / k);
				ctx.beginPath(); ctx.arc(P.x, P.y, on ? rad * 2.2 : rad, 0, 2 * Math.PI);
				ctx.fillStyle = on || that._match(r) ? that._colRec(r) : FAINT; ctx.fill();
				if (on) { ctx.lineWidth = 2 / k; ctx.strokeStyle = "#5D36FF"; ctx.stroke(); } else if ((r.links || []).length) { ctx.lineWidth = 1.4 / k; ctx.strokeStyle = LINK + "0.9)"; ctx.stroke(); }
				if (r.shared) { that._pin(ctx, P.x, P.y - rad, k * 1.6, null); }
				if ((k > 14 && that._on("labels") && that._match(r)) || on) {
					that._label(ctx, r.name || r.id, P.x, P.y + (on ? rad * 2.2 : rad) + (on ? 14 : 10) / k, (on ? "700 " + 13 / k : 10 / k) + "px " + font,
						on ? "#5D36FF" : "#32363a", k * (on ? 1 : 1.3));
				}
			});
		},
		/* a location pin (a shared value), with a count when given */
		_pin: function (ctx, x, y, k, count) {
			if (!this._on("pins")) { return; }
			var s = 9 / k;
			ctx.save(); ctx.translate(x, y);
			ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-s * 0.9, -s * 0.9, -s * 0.9, -s * 1.9, 0, -s * 1.9);
			ctx.bezierCurveTo(s * 0.9, -s * 1.9, s * 0.9, -s * 0.9, 0, 0);
			ctx.fillStyle = PIN; ctx.fill();
			ctx.beginPath(); ctx.arc(0, -s * 1.3, s * 0.32, 0, 2 * Math.PI); ctx.fillStyle = "#fff"; ctx.fill();
			if (count) {
				ctx.font = "700 " + (10 / k) + "px sans-serif"; ctx.fillStyle = PIN; ctx.textAlign = "left";
				ctx.fillText(count.toLocaleString("en-US"), s * 0.9, -s * 1.1);
			}
			ctx.restore();
		},

		/* what is under a screen point: a record of the opened group, else a sub-group, a group, a domain */
		_at: function (sx, sy) {
			var z = this._z, x = (sx - this._w / 2 - z.x) / z.k, y = (sy - this._h / 2 - z.y) / z.k, best = null, that = this;
			Object.keys(this._recPos || {}).forEach(function (id) {
				var p = this._recPos[id], d = Math.hypot(p.x - x, p.y - y);
				if (d < Math.max(2.5, 6 / z.k) && (!best || d < best.d)) { best = { d: d, key: "r:" + p.dom + SEP + p.r.id, rec: p.r }; }
			}, this);
			if (best) { return best; }
			var D = (this._doms || []).filter(function (dd) { return Math.hypot(dd.x - x, dd.y - y) <= dd.r; })[0];
			if (!D) { return null; }
			var all = D.places.filter(function (p) { return p.level === 0; })[0];
			var g = D.govs.filter(function (gg) { return Math.hypot(D.x + gg.x - x, D.y + gg.y - y) <= gg.r; })[0];
			if (!g || g.whole) { return { key: "d:" + D.key, place: all || (g && g.p), dom: D }; }
			var c = g.cities.filter(function (cc) { return Math.hypot(D.x + g.x + cc.x - x, D.y + g.y + cc.y - y) <= cc.r; })[0];
			return c && !c.whole ? { key: that._key(D, g, c), place: c.p, gov: g.p, dom: D, lvl: 1 } : { key: "g:" + D.key + SEP + g.p.key, place: g.p, dom: D, lvl: 0 };
		},
		_hit: function (sx, sy) { var a = this._at(sx, sy); return a && a.key; },
		_hover: function (sx, sy) {
			var a = this._at(sx, sy), hot = a && (a.key.charAt(0) === "g" || a.key.charAt(0) === "p") ? a.key : "";
			if (hot !== this._hotKey) { this._hotKey = hot; this._paint(); }
			this.getDomRef().style.cursor = a ? "pointer" : "";
			this._card(a, sx, sy);
		},
		/* the card under the pointer: a group's counts, or a record's name and quality */
		_card: function (a, sx, sy) {
			var el = this.getDomRef(), card = el && el.querySelector(".repoioNetCard");
			if (!card) { return; }
			if (!a || (!a.rec && !a.place)) { card.style.display = "none"; return; }
			var T = this._texts || {}, esc = function (s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); },
				rows, kind, name;
			if (a.rec) {
				kind = T.record; name = a.rec.name || a.rec.id;
				rows = [[T.id, a.rec.id], [T.quality, a.rec.quality === null || a.rec.quality === undefined ? "—" : a.rec.quality + "%"]]
					.concat(a.rec.shared ? [[T.sharedWith, String(a.rec.shared[1] - 1)]] : [])
					.concat((a.rec.links || []).length ? [[T.linked, String(a.rec.links.length)]] : []);
			} else {
				var p = a.place, lv = (a.dom.levels || [])[a.lvl];
				kind = a.lvl === undefined ? T.domain : lv ? lv.label : T.group;
				name = a.lvl === undefined ? a.dom.name : (p.key || this._none()) + (a.gov ? " · " + (a.gov.key || this._none()) : "");
				rows = [[T.records, p.records.toLocaleString("en-US")], [T.avg, p.avgQuality === null || p.avgQuality === undefined ? "—" : Math.round(p.avgQuality) + "%"],
					[T.low, p.low.toLocaleString("en-US")], [T.shared, p.shared.toLocaleString("en-US")]];
			}
			card.innerHTML = "<div class='repoioNetCardHead'><span><span class='repoioNetCardKind'>" + esc(kind) + "</span><span class='repoioNetCardName'>" + esc(name) +
				"</span></span></div><div class='repoioNetCardRows'>" + rows.map(function (r) { return "<div><span>" + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>"; }).join("") + "</div>";
			card.style.display = "block";
			var x = sx + 16; if (x + card.offsetWidth > el.clientWidth - 8) { x = sx - card.offsetWidth - 16; }
			card.style.left = Math.max(8, x) + "px"; card.style.top = Math.max(8, Math.min(sy + 10, el.clientHeight - card.offsetHeight - 8)) + "px";
		},
		/* the card's words, from the controller: { domain, group, record, records, avg, low, shared, sharedWith, linked, id, quality } */
		setTexts: function (t) { this._texts = t; },
		/* the name of a group of records with no value in the grouping attribute */
		_none: function () { return (this._texts || {}).none || "—"; }
	});
});
