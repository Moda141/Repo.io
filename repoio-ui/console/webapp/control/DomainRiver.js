/*
 * DomainRiver — the ontology's home view (openspec/changes/ontology-workspaces, "Overview"): Repo.io's own story as one
 * river. Source systems feed repositories, repositories feed their domain, the domains meet in the ontology. A band's
 * width is the golden records it carries; a source's band is a thin line (the platform does not split a repository's
 * golden records by source). Plain SVG on the UI5 lifecycle; mirrored in RTL (sources on the right).
 *
 * The control draws what it is given: the controller passes the real sources, repositories, domains and counts.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler",
	"sap/ui/core/IconPool"
], function (Control, ResizeHandler, IconPool) {
	"use strict";

	var NS = "http://www.w3.org/2000/svg", NODE_W = 172, GAP = 14, MIN_BAND = 3, MAX_BAND = 46, FEED = 3;

	function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); }
	function glyph(uri) { var i = uri && IconPool.getIconInfo(uri); return i ? { ch: i.content, font: i.fontFamily } : null; }

	return Control.extend("repoio.console.control.DomainRiver", {
		metadata: {
			properties: {
				/* { sources: [{ key, name, icon }], repos: [{ key, name, golden, count, domain, live, sources: [keys] }],
				     domains: [{ key, name, nameEn, color, icon, golden, count, live }], core: { title, sub } } */
				river: { type: "object", defaultValue: {} },
				/* the picked node: "s:<source>", "r:<repository>" or "d:<domain>" */
				selected: { type: "string", defaultValue: "" },
				query: { type: "string", defaultValue: "" },
				rtl: { type: "boolean", defaultValue: false },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: { select: { parameters: { key: { type: "string" }, kind: { type: "string" } } } }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioRiver").attr("role", "img").attr("aria-label", c.getAriaLabel()).openEnd();
				rm.openStart("div").class("repoioRiverStage").openEnd().close("div");
				rm.close("div");
			}
		},

		setRiver: function (v) { this.setProperty("river", v, true); this._draw(); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._mark(); return this; },
		setQuery: function (v) { this.setProperty("query", v, true); this._mark(); return this; },

		onAfterRendering: function () {
			var that = this;
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._draw(); }); }
			this._draw();
		},
		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } },

		/* the layout: four columns, nodes stacked and centred, bands stacked on each node's edge */
		_layout: function (w, h) {
			var R = this.getRiver() || {}, srcs = R.sources || [], repos = R.repos || [], doms = R.domains || [],
				maxG = Math.max.apply(null, repos.map(function (r) { return r.golden || 0; }).concat(doms.map(function (d) { return d.golden || 0; }), [1])),
				band = function (g) { return MIN_BAND + (MAX_BAND - MIN_BAND) * Math.sqrt((g || 0) / maxG); },
				pad = 24, colX = [pad, (w - NODE_W) * 0.34, (w - NODE_W) * 0.67, w - pad - 132],
				nodes = {}, links = [];
			var stack = function (list, col, heightOf, width) {
				var hs = list.map(heightOf), total = hs.reduce(function (a, x) { return a + x; }, 0) + GAP * Math.max(list.length - 1, 0), y = Math.max(pad, (h - total) / 2);
				list.forEach(function (n, i) { nodes[col + ":" + n.key] = { n: n, col: col, x: colX[["s", "r", "d", "c"].indexOf(col)], y: y, w: width, h: hs[i], inY: 0, outY: 0 }; y += hs[i] + GAP; });
			};
			var feeds = function (r) { return (r.sources || []).filter(function (k) { return srcs.some(function (s) { return s.key === k; }); }); };
			stack(srcs, "s", function (s) { return Math.max(40, repos.filter(function (r) { return feeds(r).indexOf(s.key) > -1; }).length * (FEED + 4) + 24); }, NODE_W);
			stack(repos, "r", function (r) { return Math.max(46, band(r.golden) + 16, feeds(r).length * (FEED + 4) + 24); }, NODE_W);
			stack(doms, "d", function (d) {
				var inb = repos.filter(function (r) { return r.domain === d.key; }).reduce(function (a, r) { return a + band(r.golden); }, 0);
				return Math.max(58, inb + 20, band(d.golden) + 20);
			}, NODE_W);
			var coreH = Math.max(120, doms.reduce(function (a, d) { return a + band(d.golden); }, 0) + 60);
			nodes["c:core"] = { n: R.core || {}, col: "c", x: colX[3], y: Math.max(pad, (h - coreH) / 2), w: 132, h: coreH, inY: 0, outY: 0 };
			var link = function (a, b, width, feed, dom) {
				var A = nodes[a], B = nodes[b];
				if (!A || !B) { return; }
				var y1 = A.y + 10 + A.outY + width / 2, y2 = B.y + (B.col === "c" ? 30 : 10) + B.inY + width / 2;
				A.outY += width + (feed ? 4 : 2); B.inY += width + (feed ? 4 : 2);
				links.push({ x1: A.x + A.w, y1: y1, x2: B.x, y2: y2, w: width, feed: feed, from: a, to: b, dom: dom });
			};
			repos.forEach(function (r) { feeds(r).forEach(function (k) { link("s:" + k, "r:" + r.key, FEED, true, r.domain); }); });
			repos.forEach(function (r) { link("r:" + r.key, "d:" + r.domain, band(r.golden), false, r.domain); });
			doms.forEach(function (d) { link("d:" + d.key, "c:core", band(d.golden), false, d.key); });
			// centre each node's band stack on the node
			Object.keys(nodes).forEach(function (k) { var N = nodes[k]; N.inPad = Math.max(0, (N.h - 20 - N.inY) / 2); N.outPad = Math.max(0, (N.h - 20 - N.outY) / 2); });
			links.forEach(function (l) {
				var A = nodes[l.from], B = nodes[l.to];
				l.y1 += A.outPad; l.y2 += B.col === "c" ? B.inPad - 20 : B.inPad;
			});
			return { nodes: nodes, links: links, colX: colX };
		},

		_draw: function () {
			var el = this.getDomRef(), stage = el && el.querySelector(".repoioRiverStage");
			if (!stage) { return; }
			var w = Math.max(el.clientWidth || 900, 760), h = Math.max(el.clientHeight || 520, 360), L = this._layout(w, h),
				rtl = this.getRtl(), X = function (x, width) { return rtl ? w - x - (width || 0) : x; }, out = [], doms = (this.getRiver() || {}).domains || [],
				colorOf = function (k) { var d = doms.filter(function (x) { return x.key === k; })[0]; return d ? d.color : "#7858FF"; };
			out.push("<svg xmlns='" + NS + "' width='" + w + "' height='" + h + "' class='repoioRiverSvg' direction='ltr'><defs>");
			doms.forEach(function (d) {
				out.push("<linearGradient id='rv-" + esc(d.key) + "' x1='" + (rtl ? 1 : 0) + "' x2='" + (rtl ? 0 : 1) + "'><stop offset='0%' stop-color='" + esc(d.color) +
					"' stop-opacity='0.18'/><stop offset='100%' stop-color='" + esc(d.color) + "' stop-opacity='0.5'/></linearGradient>");
			});
			out.push("</defs>");
			// bands first, under the nodes
			L.links.forEach(function (l) {
				var x1 = X(l.x1), x2 = X(l.x2), m = (x1 + x2) / 2,
					d = "M" + x1 + " " + l.y1 + " C" + m + " " + l.y1 + " " + m + " " + l.y2 + " " + x2 + " " + l.y2;
				out.push("<path d='" + d + "' class='repoioRiverBand" + (l.feed ? " repoioRiverFeed" : "") + "' data-dom='" + esc(l.dom) + "' data-from='" + esc(l.from) +
					"' data-to='" + esc(l.to) + "' stroke='" + (l.feed ? esc(colorOf(l.dom)) : "url(#rv-" + esc(l.dom) + ")") + "' stroke-width='" + l.w + "'/>");
			});
			Object.keys(L.nodes).forEach(function (k) {
				var N = L.nodes[k], n = N.n, x = X(N.x, N.w), g = glyph(n.icon), col = N.col, color = col === "d" ? n.color : col === "r" ? colorOf(n.domain) : "";
				if (col === "c") {
					out.push("<g class='repoioRiverCore'><rect x='" + x + "' y='" + N.y + "' width='" + N.w + "' height='" + N.h + "' rx='18'/>" +
						"<text x='" + (x + N.w / 2) + "' y='" + (N.y + N.h / 2 - 4) + "' class='repoioRiverCoreTitle'>" + esc(n.title) + "</text>" +
						"<text x='" + (x + N.w / 2) + "' y='" + (N.y + N.h / 2 + 15) + "' class='repoioRiverCoreSub'>" + esc(n.sub) + "</text></g>");
					return;
				}
				out.push("<g class='repoioRiverNode repoioRiverNode-" + col + (n.live === false ? " repoioRiverDraft" : "") + "' data-node='" + esc(k) + "' data-dom='" +
					esc(col === "d" ? n.key : col === "r" ? n.domain : "") + "' tabindex='0' role='button' aria-label='" + esc(n.name + (n.count ? ", " + n.count : "")) +
					"'" + (color ? " style='--dc:" + esc(color) + "'" : "") + ">");
				out.push("<rect x='" + x + "' y='" + N.y + "' width='" + N.w + "' height='" + N.h + "' rx='10' class='repoioRiverBox'/>");
				if (color) { out.push("<rect x='" + (rtl ? x + N.w - 4 : x) + "' y='" + N.y + "' width='4' height='" + N.h + "' rx='2' class='repoioRiverEdge'/>"); }
				var tx = rtl ? x + N.w - 14 : x + 14, cy = N.y + N.h / 2;
				if (g) { out.push("<text x='" + tx + "' y='" + (cy + 6) + "' class='repoioRiverIcon' text-anchor='" + (rtl ? "end" : "start") + "' style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</text>"); }
				var t2 = rtl ? tx - 26 : tx + 26, anc = rtl ? "end" : "start";
				out.push("<text x='" + t2 + "' y='" + (n.count ? cy - 2 : cy + 5) + "' text-anchor='" + anc + "' class='repoioRiverName'>" + esc(n.name) + "</text>");
				if (n.count) { out.push("<text x='" + t2 + "' y='" + (cy + 14) + "' text-anchor='" + anc + "' class='repoioRiverCount'>" + esc(n.count) + "</text>"); }
				out.push("</g>");
			});
			out.push("</svg>");
			stage.innerHTML = out.join("");
			var that = this;
			stage.querySelectorAll(".repoioRiverNode").forEach(function (g) {
				var go = function () { var k = g.getAttribute("data-node"); that.fireSelect({ key: k, kind: k.charAt(0) }); };
				g.addEventListener("click", go);
				g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
				// hovering a node lights its stream
				g.addEventListener("mouseenter", function () { that._hover = g.getAttribute("data-node"); that._mark(); });
				g.addEventListener("mouseleave", function () { that._hover = ""; that._mark(); });
			});
			this._mark();
		},

		/* the picked (or hovered) node's stream stays lit, the rest steps back; a filter dims what does not match */
		_mark: function () {
			var el = this.getDomRef(), R = this.getRiver() || {};
			if (!el) { return; }
			var key = this._hover || this.getSelected(), q = (this.getQuery() || "").trim().toLowerCase(), on = {};
			if (key) {
				on[key] = true;
				var kind = key.charAt(0), k = key.slice(2), repos = R.repos || [];
				var lit = repos.filter(function (r) { return kind === "r" ? r.key === k : kind === "d" ? r.domain === k : kind === "s" ? (r.sources || []).indexOf(k) > -1 : false; });
				lit.forEach(function (r) { on["r:" + r.key] = true; on["d:" + r.domain] = true; (r.sources || []).forEach(function (s) { if (kind !== "s" || s === k) { on["s:" + s] = true; } }); });
				if (kind === "d") { on["d:" + k] = true; }
			}
			el.querySelectorAll(".repoioRiverNode").forEach(function (g) {
				var id = g.getAttribute("data-node"), name = (g.getAttribute("aria-label") || "").toLowerCase();
				g.classList.toggle("repoioRiverOn", id === this.getSelected());
				g.classList.toggle("repoioRiverDim", (!!key && !on[id]) || (!!q && name.indexOf(q) < 0));
			}, this);
			el.querySelectorAll(".repoioRiverBand").forEach(function (p) {
				p.classList.toggle("repoioRiverDim", !!key && !(on[p.getAttribute("data-from")] && (on[p.getAttribute("data-to")] || p.getAttribute("data-to") === "c:core")));
			});
		}
	});
});
