/*
 * DomainOrbit — the ontology's home view (openspec/changes/ontology-workspaces, "Domains"): the governed domains orbit
 * the ontology core, each a bubble sized by its golden records, its repositories as moons on the bubble's ring, and a
 * line from the core that flows while the domain has a published model. Plain SVG, drawn on the UI5 lifecycle.
 *
 * The control draws what it is given: the controller passes each domain's real counts (util/live) and the texts.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler",
	"sap/ui/core/IconPool"
], function (Control, ResizeHandler, IconPool) {
	"use strict";

	var NS = "http://www.w3.org/2000/svg", MIN = 0.5, MAX = 2.2;

	function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); }
	function glyph(uri) { var i = uri && IconPool.getIconInfo(uri); return i ? { ch: i.content, font: i.fontFamily } : null; }

	return Control.extend("repoio.console.control.DomainOrbit", {
		metadata: {
			properties: {
				/* [{ key, name, color, icon, golden (number), count (text), sub (text), live (bool), moons: [{ name, live }] }] */
				domains: { type: "object", defaultValue: [] },
				/* the core: { title, sub } */
				core: { type: "object", defaultValue: {} },
				selected: { type: "string", defaultValue: "" },
				query: { type: "string", defaultValue: "" },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: { select: { parameters: { key: { type: "string" } } } }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioOrbit").attr("role", "img").attr("aria-label", c.getAriaLabel()).openEnd();
				rm.openStart("div").class("repoioOrbitStage").openEnd().close("div");
				rm.close("div");
			}
		},

		// redraw in place: the view is kept (no re-render on every property change)
		setDomains: function (v) { this.setProperty("domains", v, true); this._draw(); return this; },
		setCore: function (v) { this.setProperty("core", v, true); this._draw(); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._mark(); return this; },
		setQuery: function (v) { this.setProperty("query", v, true); this._mark(); return this; },

		onAfterRendering: function () {
			var that = this, el = this.getDomRef();
			this._z = this._z || { k: 1, x: 0, y: 0 };
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._draw(); }); }
			if (el.__orbit) { this._draw(); return; }
			el.__orbit = true;
			el.addEventListener("wheel", function (e) { e.preventDefault(); that.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
			el.addEventListener("pointerdown", function (e) {
				if (e.target.closest(".repoioOrbitDomain")) { return; }
				var x0 = e.clientX, y0 = e.clientY, z0 = { x: that._z.x, y: that._z.y };
				el.classList.add("repoioOrbitPan");
				var mv = function (m) { that._z.x = z0.x + m.clientX - x0; that._z.y = z0.y + m.clientY - y0; that._apply(); },
					up = function () { el.classList.remove("repoioOrbitPan"); window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
				window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
			});
			this._draw();
		},

		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } },

		zoom: function (f) { this._z.k = Math.max(MIN, Math.min(MAX, this._z.k * f)); this._apply(); },
		fit: function () { this._z = { k: 1, x: 0, y: 0 }; this._apply(); },
		_apply: function () {
			var g = this.getDomRef() && this.getDomRef().querySelector(".repoioOrbitWorld");
			var c = this._c || { x: 0, y: 0 }, z = this._z;
			// zoom around the centre of the view, then pan
			if (g) { g.setAttribute("transform", "translate(" + (z.x + c.x) + " " + (z.y + c.y) + ") scale(" + z.k + ") translate(" + -c.x + " " + -c.y + ")"); }
		},

		_draw: function () {
			var el = this.getDomRef(), stage = el && el.querySelector(".repoioOrbitStage");
			if (!stage) { return; }
			var w = el.clientWidth || 800, h = el.clientHeight || 560, cx = w / 2, cy = h / 2,
				ds = this.getDomains() || [], core = this.getCore() || {}, n = ds.length || 1,
				max = Math.max.apply(null, ds.map(function (d) { return d.golden || 0; }).concat([1])),
				ring = Math.max(150, Math.min(w, h) * 0.34), coreR = 62, out = [];
			this._c = { x: cx, y: cy };
			out.push("<svg xmlns='" + NS + "' width='" + w + "' height='" + h + "' class='repoioOrbitSvg'>");
			out.push("<defs><radialGradient id='" + this.getId() + "-core' cx='50%' cy='40%' r='70%'><stop offset='0%' stop-color='#8a6bff'/>" +
				"<stop offset='100%' stop-color='#4b2fd1'/></radialGradient></defs>");
			out.push("<g class='repoioOrbitWorld'>");
			// the orbit itself, faint, so the domains read as one system
			out.push("<circle cx='" + cx + "' cy='" + cy + "' r='" + ring + "' class='repoioOrbitTrack'/>");
			var pos = ds.map(function (d, i) {
				var a = -Math.PI / 2 + i * 2 * Math.PI / n, r = 58 + 30 * Math.sqrt((d.golden || 0) / max);
				return { d: d, x: cx + ring * Math.cos(a), y: cy + ring * Math.sin(a), r: r, a: a };
			});
			// links core → domain: a flowing line when the domain has a published model
			pos.forEach(function (p) {
				var x1 = cx + coreR * Math.cos(p.a), y1 = cy + coreR * Math.sin(p.a), x2 = p.x - p.r * Math.cos(p.a), y2 = p.y - p.r * Math.sin(p.a);
				out.push("<line x1='" + x1 + "' y1='" + y1 + "' x2='" + x2 + "' y2='" + y2 + "' stroke='" + esc(p.d.color) + "' class='repoioOrbitLink" +
					(p.d.live ? " repoioOrbitFlow" : "") + "'/>");
			});
			// the core
			out.push("<g class='repoioOrbitCore'><circle cx='" + cx + "' cy='" + cy + "' r='" + (coreR + 10) + "' class='repoioOrbitHalo'/>" +
				"<circle cx='" + cx + "' cy='" + cy + "' r='" + coreR + "' fill='url(#" + this.getId() + "-core)'/>" +
				"<text x='" + cx + "' y='" + (cy - 4) + "' class='repoioOrbitCoreTitle'>" + esc(core.title) + "</text>" +
				"<text x='" + cx + "' y='" + (cy + 15) + "' class='repoioOrbitCoreSub'>" + esc(core.sub) + "</text></g>");
			pos.forEach(function (p) {
				var d = p.d, g = glyph(d.icon), moons = d.moons || [];
				out.push("<g class='repoioOrbitDomain" + (d.live ? "" : " repoioOrbitDraft") + "' data-key='" + esc(d.key) + "' tabindex='0' role='button' aria-label='" +
					esc(d.name + ", " + d.count + ", " + d.sub) + "' style='--dc:" + esc(d.color) + "'>");
				out.push("<circle cx='" + p.x + "' cy='" + p.y + "' r='" + (p.r + 8) + "' class='repoioOrbitSel'/>");
				out.push("<circle cx='" + p.x + "' cy='" + p.y + "' r='" + p.r + "' class='repoioOrbitBubble'/>");
				// repositories as moons on the bubble's ring
				moons.forEach(function (m, j) {
					var b = -Math.PI / 2 + (j + 0.5) * 2 * Math.PI / Math.max(moons.length, 1) + p.a, mx = p.x + (p.r + 2) * Math.cos(b), my = p.y + (p.r + 2) * Math.sin(b);
					out.push("<circle cx='" + mx + "' cy='" + my + "' r='6' class='repoioOrbitMoon" + (m.live ? "" : " repoioOrbitMoonDraft") + "'><title>" + esc(m.name) + "</title></circle>");
				});
				if (g) { out.push("<text x='" + p.x + "' y='" + (p.y - 16) + "' class='repoioOrbitIcon' style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</text>"); }
				out.push("<text x='" + p.x + "' y='" + (p.y + 6) + "' class='repoioOrbitName'>" + esc(d.name) + "</text>");
				out.push("<text x='" + p.x + "' y='" + (p.y + 23) + "' class='repoioOrbitCount'>" + esc(d.count) + "</text>");
				out.push("<text x='" + p.x + "' y='" + (p.y + p.r + 24) + "' class='repoioOrbitSub'>" + esc(d.sub) + "</text>");
				out.push("</g>");
			});
			out.push("</g></svg>");
			stage.innerHTML = out.join("");
			var that = this;
			stage.querySelectorAll(".repoioOrbitDomain").forEach(function (g) {
				var go = function () { that.fireSelect({ key: g.getAttribute("data-key") }); };
				g.addEventListener("click", go);
				g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
			});
			this._apply();
			this._mark();
		},

		// the selected domain ringed; with a filter, the others step back
		_mark: function () {
			var el = this.getDomRef(), sel = this.getSelected(), q = (this.getQuery() || "").trim().toLowerCase(), ds = this.getDomains() || [];
			if (!el) { return; }
			el.querySelectorAll(".repoioOrbitDomain").forEach(function (g) {
				var k = g.getAttribute("data-key"), d = ds.filter(function (x) { return x.key === k; })[0] || {};
				g.classList.toggle("repoioOrbitOn", k === sel);
				g.classList.toggle("repoioOrbitDim", !!q && String(d.name || "").toLowerCase().indexOf(q) < 0 && String(d.nameEn || "").toLowerCase().indexOf(q) < 0);
			});
		}
	});
});
