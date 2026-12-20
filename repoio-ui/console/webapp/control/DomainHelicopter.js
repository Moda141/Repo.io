/*
 * DomainHelicopter — the ontology page (openspec/changes/ontology-helicopter-view): a whole domain from above, one dot
 * per golden record. Each governorate is a cluster, its cities packed inside it, each city its records as a sunflower
 * of dots coloured by quality (high, middle, low, unscored), drawn from the counts — no record is read for that. An
 * opened city shows its records themselves (the page the controller read): their own colour, a pin on a record whose
 * mobile is on another golden record and a line to the others sharing it, names when close. A pin with a count marks a
 * city with shared mobiles. Canvas, drawn on the UI5 lifecycle; zoom, pan, fly to a place or record.
 *
 * The control draws what it is given; the controller reads the API (util/goldenMap).
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler"
], function (Control, ResizeHandler) {
	"use strict";

	var SP = 2.6, DOT = 1.15, GOLD = 137.508 * Math.PI / 180, MIN = 0.3, MAX = 40, SEP = "\u001f",
		COL = { high: "#2f9e5b", mid: "#e9a23b", low: "#d9364c", none: "#a7b4c2" };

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

	return Control.extend("repoio.console.control.DomainHelicopter", {
		metadata: {
			properties: {
				/* { places: [{ level, key, parent, records, high, low, unscored, shared, avgQuality }], labels: { key → text } } */
				map: { type: "object", defaultValue: {} },
				/* the opened city: { gov, city, records: [{ id, name, quality, shared: [group, size] | null }] } */
				opened: { type: "object", defaultValue: null },
				/* the picked thing: "p:<gov>␟<city>", "g:<gov>" or "r:<master ID>" */
				selected: { type: "string", defaultValue: "" },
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

		setMap: function (v) { this.setProperty("map", v, true); this._layout(); this._fit(); this._paint(); return this; },
		setOpened: function (v) { this.setProperty("opened", v, true); this._paint(); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._paint(); return this; },

		onAfterRendering: function () {
			var that = this, el = this.getDomRef(), cv = el.querySelector("canvas");
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._size(); that._paint(); }); }
			this._z = this._z || { k: 1, x: 0, y: 0 };
			cv.addEventListener("wheel", function (e) {
				e.preventDefault();
				var b = cv.getBoundingClientRect();
				that.zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - b.left, e.clientY - b.top);
			}, { passive: false });
			cv.addEventListener("pointerdown", function (e) {
				var x0 = e.clientX, y0 = e.clientY, z0 = { x: that._z.x, y: that._z.y }, moved = false;
				var mv = function (m) {
					if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) > 3) { moved = true; el.classList.add("repoioHeliPan"); }
					that._z.x = z0.x + m.clientX - x0; that._z.y = z0.y + m.clientY - y0; that._paint();
				};
				var up = function (u) {
					window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); el.classList.remove("repoioHeliPan");
					if (!moved) { var b = cv.getBoundingClientRect(), hit = that._hit(u.clientX - b.left, u.clientY - b.top); if (hit) { that.fireSelect({ key: hit }); } }
				};
				window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
			});
			cv.addEventListener("mousemove", function (e) { var b = cv.getBoundingClientRect(); that._hover(e.clientX - b.left, e.clientY - b.top); });
			cv.addEventListener("mouseleave", function () { that._card(null); });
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

		/* governorates as clusters of their cities, each city a sunflower of its records' dots */
		_layout: function () {
			var M = this.getMap() || {}, P = M.places || [], govs = {}, list = [];
			P.filter(function (p) { return p.level === 1; }).forEach(function (p) { govs[p.key] = { p: p, cities: [] }; list.push(govs[p.key]); });
			P.filter(function (p) { return p.level === 2; }).forEach(function (c) { if (govs[c.parent]) { govs[c.parent].cities.push({ p: c }); } });
			list.forEach(function (g) {
				if (!g.cities.length) { g.cities.push({ p: g.p, whole: true }); }
				g.cities.forEach(function (c) { c.r = Math.max(6, SP * Math.sqrt(c.p.records || 0) + 4); c.gov = g; });
				g.r = pack(g.cities, 6) + 14;
			});
			this._R = pack(list, 90);
			this._govs = list;
		},
		_fit: function () {
			if (!this._w || !this._R) { return; }
			var k = Math.min(this._w, this._h) / (2 * this._R + 60);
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
		_base: function () { return this._R ? Math.min(this._w, this._h) / (2 * this._R + 60) : 1; },
		/* glide to a world point at a zoom */
		flyTo: function (x, y, k) {
			var that = this, z0 = Object.assign({}, this._z), z1 = { k: k, x: -x * k, y: -y * k }, t0 = performance.now();
			cancelAnimationFrame(this._raf);
			var step = function (t) {
				var u = Math.min(1, (t - t0) / 600), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
				that._z = { k: z0.k + (z1.k - z0.k) * e, x: z0.x + (z1.x - z0.x) * e, y: z0.y + (z1.y - z0.y) * e };
				that._paint();
				if (u < 1) { that._raf = requestAnimationFrame(step); }
			};
			this._raf = requestAnimationFrame(step);
		},
		/* fly to a governorate (gov) or a city in it (gov, city) */
		flyToPlace: function (gov, city) {
			var g = (this._govs || []).filter(function (x) { return x.p.key === gov; })[0];
			if (!g) { return; }
			var c = city !== undefined && city !== null ? g.cities.filter(function (x) { return !x.whole && x.p.key === city; })[0] : null, t = c || g,
				x = g.x + (c ? c.x : 0), y = g.y + (c ? c.y : 0);
			this.flyTo(x, y, Math.min(MAX, Math.min(this._w, this._h) / (2 * t.r + 40)));
		},
		flyToRecord: function (id) {
			var r = this._recPos && this._recPos[id];
			if (r) { this.flyTo(r.x, r.y, Math.max(this._z.k, 9)); }
		},

		_opened: function () {
			var O = this.getOpened();
			if (!O) { return null; }
			var g = (this._govs || []).filter(function (x) { return x.p.key === O.gov; })[0];
			var c = g && g.cities.filter(function (x) { return O.city === undefined || O.city === null ? x.whole || g.cities.length === 1 : x.p.key === O.city; })[0];
			return c ? { g: g, c: c, recs: O.records || [] } : null;
		},

		_paint: function () {
			var el = this.getDomRef(), cv = el && el.querySelector("canvas");
			if (!cv || !this._govs) { return; }
			var ctx = cv.getContext("2d"), z = this._z, dpr = this._dpr || 1, w = this._w, h = this._h, k = z.k, sel = this.getSelected(),
				L = (this.getMap() || {}).labels || {}, op = this._opened(), that = this;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, w, h);
			ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 + z.x), dpr * (h / 2 + z.y));
			// the part of the world in view, to skip what is off screen
			var vx0 = (-w / 2 - z.x) / k, vx1 = (w / 2 - z.x) / k, vy0 = (-h / 2 - z.y) / k, vy1 = (h / 2 - z.y) / k,
				vis = function (x, y, r) { return x + r > vx0 && x - r < vx1 && y + r > vy0 && y - r < vy1; };
			this._recPos = {};
			this._govs.forEach(function (g) {
				if (!vis(g.x, g.y, g.r)) { return; }
				ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, 2 * Math.PI);
				ctx.fillStyle = sel === "g:" + g.p.key ? "rgba(93,54,255,0.10)" : "rgba(255,255,255,0.75)"; ctx.fill();
				ctx.lineWidth = 1.2 / k; ctx.strokeStyle = sel === "g:" + g.p.key ? "#5D36FF" : "#d5dbe2"; ctx.stroke();
				g.cities.forEach(function (c) {
					var cx = g.x + c.x, cy = g.y + c.y;
					if (!vis(cx, cy, c.r)) { return; }
					var isOpen = op && op.c === c, ckey = "p:" + g.p.key + SEP + (c.whole ? "" : c.p.key);
					if (k * c.r > 18 || isOpen) {
						ctx.beginPath(); ctx.arc(cx, cy, c.r, 0, 2 * Math.PI);
						ctx.lineWidth = (sel === ckey || isOpen ? 2 : 0.8) / k; ctx.strokeStyle = sel === ckey || isOpen ? "#5D36FF" : "#e3e7ec"; ctx.stroke();
					}
					if (isOpen) { that._paintDots(ctx, cx, cy, c.p, k, op.recs); that._paintRecords(ctx, cx, cy, op.recs, k, sel); } else { that._paintDots(ctx, cx, cy, c.p, k); }
					// a pin on a city with shared mobiles, its count beside it
					if (c.p.shared > 0 && k * c.r > 10) { that._pin(ctx, cx, cy - c.r, k, c.p.shared); }
					if (!c.whole && k * c.r > 34) {
						var ct = (L[c.p.key] || c.p.key || "—") + " · " + c.p.records.toLocaleString("en-US");
						ctx.font = "600 " + (11 / k) + "px " + getComputedStyle(el).fontFamily; ctx.textAlign = "center";
						ctx.lineWidth = 3 / k; ctx.strokeStyle = "rgba(244,246,250,0.95)"; ctx.strokeText(ct, cx, cy + c.r + 13 / k);
						ctx.fillStyle = "#32363a"; ctx.fillText(ct, cx, cy + c.r + 13 / k);
					}
				});
				if (g.p.shared > 0 && k * g.r < 40) { that._pin(ctx, g.x + g.r * 0.7, g.y - g.r * 0.7, k, g.p.shared); }
			});
			// the governorates' names and counts, over everything, with a halo so they read on the dots
			var fam = getComputedStyle(el).fontFamily;
			ctx.textAlign = "center"; ctx.lineJoin = "round";
			this._govs.forEach(function (g) {
				if (!vis(g.x, g.y, g.r + 40 / k)) { return; }
				var t = (L[g.p.key] || g.p.key || "—") + " · " + g.p.records.toLocaleString("en-US"), y = g.y - g.r - 8 / k;
				ctx.font = "700 " + (k * g.r > 120 ? 15 : 12.5) / k + "px " + fam;
				ctx.lineWidth = 4 / k; ctx.strokeStyle = "rgba(244,246,250,0.95)"; ctx.strokeText(t, g.x, y);
				ctx.fillStyle = sel === "g:" + g.p.key ? "#5D36FF" : "#1d2d3e"; ctx.fillText(t, g.x, y);
			});
		},
		/* a city's records drawn from its counts: high, middle, low, unscored, from the centre out */
		/* with `shown` (an opened city's records read), the rest after them, faded: what the page did not read */
		_paintDots: function (ctx, cx, cy, p, k, shown) {
			var n = p.records || 0, hi = p.high || 0, lo = p.low || 0, no = p.unscored || 0, i = 0;
			if (shown) {
				shown.forEach(function (r) { var b = band(r.quality); if (b === "high") { hi--; } else if (b === "low") { lo--; } else if (b === "none") { no--; } });
				hi = Math.max(0, hi); lo = Math.max(0, lo); no = Math.max(0, no); i = shown.length;
				ctx.globalAlpha = 0.35;
			}
			var mid = Math.max(0, n - i - hi - lo - no), cuts = [[hi, COL.high], [mid, COL.mid], [lo, COL.low], [no, COL.none]], s = Math.max(DOT, 0.9 / k);
			cuts.forEach(function (cu) {
				ctx.fillStyle = cu[1];
				for (var j = 0; j < cu[0]; j++, i++) {
					var r = SP * Math.sqrt(i + 0.5), a = i * GOLD;
					ctx.fillRect(cx + r * Math.cos(a) - s / 2, cy + r * Math.sin(a) - s / 2, s, s);
				}
			});
			ctx.globalAlpha = 1;
		},
		/* an opened city's own records: their colour, pins and lines for shared mobiles, names when close */
		_paintRecords: function (ctx, cx, cy, recs, k, sel) {
			var that = this, groups = {}, font = getComputedStyle(this.getDomRef()).fontFamily;
			recs.forEach(function (r, i) {
				var d = SP * Math.sqrt(i + 0.5), a = i * GOLD, x = cx + d * Math.cos(a), y = cy + d * Math.sin(a);
				that._recPos[r.id] = { x: x, y: y, r: r };
				if (r.shared) { (groups[r.shared[0]] = groups[r.shared[0]] || []).push(that._recPos[r.id]); }
			});
			// the records sharing a mobile, joined
			ctx.lineWidth = 1.2 / k; ctx.strokeStyle = "rgba(217,54,76,0.55)";
			Object.keys(groups).forEach(function (gk) {
				var gs = groups[gk];
				for (var i = 1; i < gs.length; i++) { ctx.beginPath(); ctx.moveTo(gs[0].x, gs[0].y); ctx.lineTo(gs[i].x, gs[i].y); ctx.stroke(); }
			});
			var rad = Math.max(1.1, 2.6 / k);
			recs.forEach(function (r) {
				var P = that._recPos[r.id];
				ctx.beginPath(); ctx.arc(P.x, P.y, sel === "r:" + r.id ? rad * 2.2 : rad, 0, 2 * Math.PI);
				ctx.fillStyle = COL[band(r.quality)]; ctx.fill();
				if (sel === "r:" + r.id) { ctx.lineWidth = 2 / k; ctx.strokeStyle = "#5D36FF"; ctx.stroke(); }
				if (r.shared) { that._pin(ctx, P.x, P.y - rad, k * 1.6, null); }
				if (k > 14 || sel === "r:" + r.id) {
					var on = sel === "r:" + r.id, ty = P.y + (on ? rad * 2.2 : rad) + (on ? 14 : 10) / k;
					ctx.font = (on ? "700 " + 13 / k : 10 / k) + "px " + font; ctx.textAlign = "center";
					ctx.lineWidth = 3 / k; ctx.strokeStyle = "rgba(255,255,255,0.95)"; ctx.strokeText(r.name || r.id, P.x, ty);
					ctx.fillStyle = on ? "#5D36FF" : "#32363a"; ctx.fillText(r.name || r.id, P.x, ty);
				}
			});
		},
		/* a location pin (a shared mobile), with a count when given */
		_pin: function (ctx, x, y, k, count) {
			var s = 9 / k;
			ctx.save(); ctx.translate(x, y);
			ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-s * 0.9, -s * 0.9, -s * 0.9, -s * 1.9, 0, -s * 1.9);
			ctx.bezierCurveTo(s * 0.9, -s * 1.9, s * 0.9, -s * 0.9, 0, 0);
			ctx.fillStyle = "#d9364c"; ctx.fill();
			ctx.beginPath(); ctx.arc(0, -s * 1.3, s * 0.32, 0, 2 * Math.PI); ctx.fillStyle = "#fff"; ctx.fill();
			if (count) {
				ctx.font = "700 " + (10 / k) + "px sans-serif"; ctx.fillStyle = "#d9364c"; ctx.textAlign = "left";
				ctx.fillText(count.toLocaleString("en-US"), s * 0.9, -s * 1.1);
			}
			ctx.restore();
		},

		/* what is under a screen point: a record of the opened city, else a city, else a governorate */
		_at: function (sx, sy) {
			var z = this._z, x = (sx - this._w / 2 - z.x) / z.k, y = (sy - this._h / 2 - z.y) / z.k, best = null;
			Object.keys(this._recPos || {}).forEach(function (id) {
				var p = this._recPos[id], d = Math.hypot(p.x - x, p.y - y);
				if (d < Math.max(2.5, 6 / z.k) && (!best || d < best.d)) { best = { d: d, key: "r:" + id, rec: p.r }; }
			}, this);
			if (best) { return best; }
			var g = (this._govs || []).filter(function (gg) { return Math.hypot(gg.x - x, gg.y - y) <= gg.r; })[0];
			if (!g) { return null; }
			var c = g.cities.filter(function (cc) { return Math.hypot(g.x + cc.x - x, g.y + cc.y - y) <= cc.r; })[0];
			return c ? { key: "p:" + g.p.key + SEP + (c.whole ? "" : c.p.key), place: c.p, gov: g.p } : { key: "g:" + g.p.key, place: g.p };
		},
		_hit: function (sx, sy) { var a = this._at(sx, sy); return a && a.key; },
		_hover: function (sx, sy) {
			var a = this._at(sx, sy);
			this.getDomRef().style.cursor = a ? "pointer" : "";
			this._card(a, sx, sy);
		},
		/* the card under the pointer: a place's counts, or a record's name and quality */
		_card: function (a, sx, sy) {
			var el = this.getDomRef(), card = el && el.querySelector(".repoioNetCard");
			if (!card) { return; }
			if (!a) { card.style.display = "none"; return; }
			var T = this._texts || {}, L = (this.getMap() || {}).labels || {}, esc = function (s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); },
				rows, kind, name;
			if (a.rec) {
				kind = T.record; name = a.rec.name || a.rec.id;
				rows = [[T.id, a.rec.id], [T.quality, a.rec.quality === null || a.rec.quality === undefined ? "—" : a.rec.quality + "%"]]
					.concat(a.rec.shared ? [[T.sharedWith, String(a.rec.shared[1] - 1)]] : []);
			} else {
				var p = a.place;
				kind = a.key.charAt(0) === "g" ? T.gov : T.city; name = (L[p.key] || p.key || "—") + (a.gov ? " · " + (L[a.gov.key] || a.gov.key) : "");
				rows = [[T.records, p.records.toLocaleString("en-US")], [T.avg, p.avgQuality === null || p.avgQuality === undefined ? "—" : Math.round(p.avgQuality) + "%"],
					[T.low, p.low.toLocaleString("en-US")], [T.shared, p.shared.toLocaleString("en-US")]];
			}
			card.innerHTML = "<div class='repoioNetCardHead'><span><span class='repoioNetCardKind'>" + esc(kind) + "</span><span class='repoioNetCardName'>" + esc(name) +
				"</span></span></div><div class='repoioNetCardRows'>" + rows.map(function (r) { return "<div><span>" + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>"; }).join("") + "</div>";
			card.style.display = "block";
			var x = sx + 16; if (x + card.offsetWidth > el.clientWidth - 8) { x = sx - card.offsetWidth - 16; }
			card.style.left = Math.max(8, x) + "px"; card.style.top = Math.max(8, Math.min(sy + 10, el.clientHeight - card.offsetHeight - 8)) + "px";
		},
		/* the card's words, from the controller: { gov, city, record, records, avg, low, shared, sharedWith, id, quality } */
		setTexts: function (t) { this._texts = t; }
	});
});
