/*
 * DomainTree — the ontology page (openspec/changes/ontology-workspaces): Repo.io as a tree that opens sideways, one
 * column per step — the ontology, its domains, the opened domain's repositories, the opened repository's golden
 * records, the opened record's source records. Only the opened branch carries on; a bar under each domain and
 * repository is its golden records (a record's bar is its quality). Hovering a node shows its card. Plain SVG on the
 * UI5 lifecycle; mirrored in RTL (the tree opens to the left).
 *
 * The control draws what it is given: the controller passes the real domains, repositories, records and counts.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler",
	"sap/ui/core/IconPool"
], function (Control, ResizeHandler, IconPool) {
	"use strict";

	var NS = "http://www.w3.org/2000/svg", COL = 250, W = 204, H = 52, GAP = 10, PAD = 24, BRAND = "#5D36FF", SOURCE = "#8396A8";

	function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); }
	function glyph(uri) { var i = uri && IconPool.getIconInfo(uri); return i ? { ch: i.content, font: i.fontFamily } : null; }
	function cut(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

	return Control.extend("repoio.console.control.DomainTree", {
		metadata: {
			properties: {
				/* { core: { title, sub }, domains: [{ key, name, color, icon, golden, count, live, card }],
				     repos: [{ key, name, domain, golden, count, live, card }], records: [{ key, name, repo, domain, quality, card }],
				     sourceRecords: [{ key, name, record, source, icon, card }], more: { count, text } (records not shown) } */
				river: { type: "object", defaultValue: {} },
				/* the opened branch: { d, r, g } keys */
				open: { type: "object", defaultValue: {} },
				/* the picked node: "d:<key>", "r:<key>", "g:<key>", "x:<key>" */
				selected: { type: "string", defaultValue: "" },
				query: { type: "string", defaultValue: "" },
				rtl: { type: "boolean", defaultValue: false },
				/* the card's type labels and the columns' names: { c, d, r, g, x } */
				kinds: { type: "object", defaultValue: {} },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: { select: { parameters: { key: { type: "string" } } } }
		},

		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				rm.openStart("div", c).class("repoioTree").attr("role", "tree").attr("aria-label", c.getAriaLabel()).openEnd();
				rm.openStart("div").class("repoioTreeStage").openEnd().close("div");
				rm.openStart("div").class("repoioNetCard").attr("aria-hidden", "true").openEnd().close("div");
				rm.close("div");
			}
		},

		setRiver: function (v) { this.setProperty("river", v, true); this._draw(); return this; },
		setOpen: function (v) { this.setProperty("open", v, true); this._draw(true); return this; },
		setSelected: function (v) { this.setProperty("selected", v, true); this._mark(); return this; },
		setQuery: function (v) { this.setProperty("query", v, true); this._mark(); return this; },

		onAfterRendering: function () {
			var that = this, el = this.getDomRef();
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._draw(); }); }
			el.addEventListener("mouseleave", function () { that._hideCard(); });
			el.addEventListener("scroll", function () { that._hideCard(); });
			this._draw();
		},
		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } },

		/* the columns: each one is the children of the node opened in the one before */
		_columns: function () {
			var R = this.getRiver() || {}, O = this.getOpen() || {}, cols = [], dom = {};
			(R.domains || []).forEach(function (d) { dom[d.key] = d; });
			var node = function (kind, x, extra) { return Object.assign({ id: kind + ":" + x.key, kind: kind, key: x.key, name: x.name, card: x.card || [] }, extra); };
			cols.push([{ id: "c:core", kind: "c", key: "core", name: (R.core || {}).title, sub: (R.core || {}).sub, color: BRAND, icon: "sap-icon://overview-chart", card: [] }]);
			var maxD = Math.max.apply(null, (R.domains || []).map(function (d) { return d.golden || 0; }).concat([1]));
			cols.push((R.domains || []).map(function (d) { return node("d", d, { color: d.color, icon: d.icon, sub: d.count, bar: (d.golden || 0) / maxD, live: d.live }); }));
			if (O.d) {
				var rs = (R.repos || []).filter(function (r) { return r.domain === O.d; }), maxR = Math.max.apply(null, rs.map(function (r) { return r.golden || 0; }).concat([1]));
				cols.push(rs.map(function (r) { return node("r", r, { color: (dom[r.domain] || {}).color, icon: "sap-icon://database", sub: r.count, bar: (r.golden || 0) / maxR, live: r.live }); }));
			}
			if (O.d && O.r) {
				var gs = (R.records || []).filter(function (g) { return g.repo === O.r; }).map(function (g) {
					return node("g", g, { color: (dom[g.domain] || {}).color, icon: "sap-icon://customer", sub: g.key, bar: g.quality === null || g.quality === undefined ? null : g.quality / 100 });
				});
				if (gs.length && R.more && R.more.count > 0) { gs.push({ id: "m:more", kind: "m", key: "more", name: R.more.text, sub: "", color: BRAND, icon: "sap-icon://table-view", card: [] }); }
				cols.push(gs);
			}
			if (O.d && O.r && O.g) {
				cols.push((R.sourceRecords || []).filter(function (x) { return x.record === O.g; }).map(function (x) {
					return node("x", x, { color: SOURCE, icon: x.icon, sub: x.system || "" });
				}));
			}
			// the opened node of each column, so its children line up with it
			var opened = { c: "c:core", d: O.d && "d:" + O.d, r: O.r && "r:" + O.r, g: O.g && "g:" + O.g };
			return { cols: cols.filter(function (c) { return c.length; }), opened: opened };
		},

		_draw: function (scroll) {
			var el = this.getDomRef(), stage = el && el.querySelector(".repoioTreeStage");
			if (!stage) { return; }
			var C = this._columns(), cols = C.cols, rtl = this.getRtl(), vh = el.clientHeight || 560, vw = el.clientWidth || 900,
				pos = {}, links = [], prev = null, maxY = 0;
			cols.forEach(function (col, ci) {
				var total = col.length * H + (col.length - 1) * GAP, parent = prev && pos[prev],
					want = parent ? parent.y + H / 2 - total / 2 : vh / 2 - total / 2, y = Math.max(PAD, Math.min(want, Math.max(PAD, vh - PAD - total)));
				if (!parent) { y = Math.max(PAD, want); }
				col.forEach(function (n, i) {
					pos[n.id] = { x: PAD + ci * COL, y: y + i * (H + GAP), n: n };
					if (parent) { links.push({ a: prev, b: n.id }); }
				});
				maxY = Math.max(maxY, y + total);
				var kind = col[0].kind;
				prev = C.opened[kind] && pos[C.opened[kind]] ? C.opened[kind] : null;
			});
			var w = Math.max(vw, PAD * 2 + cols.length * COL), h = Math.max(vh, maxY + PAD),
				X = function (x, width) { return rtl ? w - x - (width || 0) : x; }, K = this.getKinds() || {}, out = [];
			this._pos = pos;
			out.push("<svg xmlns='" + NS + "' width='" + w + "' height='" + h + "' class='repoioTreeSvg' direction='ltr'>");
			// the columns' names over them
			cols.forEach(function (col, ci) {
				var name = K[col[0].kind + "Col"] || "";
				if (name) { out.push("<text x='" + X(PAD + ci * COL, W) + "' dx='" + (rtl ? W : 0) + "' y='14' text-anchor='" + (rtl ? "end" : "start") + "' class='repoioTreeColName'>" + esc(name) + "</text>"); }
			});
			links.forEach(function (l) {
				// from the parent's outer edge to the child's inner edge (mirrored in RTL)
				var A = pos[l.a], B = pos[l.b], x1 = rtl ? X(A.x, W) : A.x + W, x2 = rtl ? X(B.x, W) + W : B.x, y1 = A.y + H / 2, y2 = B.y + H / 2,
					m = (x1 + x2) / 2;
				out.push("<path d='M" + x1 + " " + y1 + " C" + m + " " + y1 + " " + m + " " + y2 + " " + x2 + " " + y2 + "' class='repoioTreeLink' data-a='" + esc(l.a) + "' data-b='" + esc(l.b) + "'/>");
			});
			Object.keys(pos).forEach(function (id) {
				var P = pos[id], n = P.n, x = X(P.x, W), y = P.y, g = glyph(n.icon), isOpen = C.opened[n.kind] === id,
					tx = rtl ? x + W - 40 : x + 40, anc = rtl ? "end" : "start";
				out.push("<g class='repoioTreeNode repoioTreeNode-" + n.kind + (isOpen ? " repoioTreeOpen" : "") + (n.live === false ? " repoioTreeDraft" : "") +
					"' data-node='" + esc(id) + "' tabindex='0' role='treeitem' aria-expanded='" + (isOpen ? "true" : "false") + "' aria-label='" + esc(n.name + (n.sub ? ", " + n.sub : "")) +
					"' style='--nc:" + esc(n.color || BRAND) + "'>");
				out.push("<rect x='" + x + "' y='" + y + "' width='" + W + "' height='" + H + "' rx='10' class='repoioTreeBox'/>");
				out.push("<rect x='" + (rtl ? x + W - 4 : x) + "' y='" + (y + 8) + "' width='4' height='" + (H - 16) + "' rx='2' class='repoioTreeEdge'/>");
				if (g) { out.push("<text x='" + (rtl ? x + W - 20 : x + 20) + "' y='" + (y + H / 2 + 6) + "' text-anchor='middle' class='repoioTreeIcon' style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</text>"); }
				out.push("<text x='" + tx + "' y='" + (y + (n.sub ? 21 : H / 2 + 5)) + "' text-anchor='" + anc + "' class='repoioTreeName'>" + esc(cut(n.name, n.kind === "m" ? 28 : 24)) + "</text>");
				if (n.sub) { out.push("<text x='" + tx + "' y='" + (y + 37) + "' text-anchor='" + anc + "' class='repoioTreeSub'>" + esc(cut(n.sub, 28)) + "</text>"); }
				if (n.bar !== null && n.bar !== undefined) {
					var bw = Math.max(2, (W - 52) * n.bar), bx = rtl ? x + W - 40 - bw : x + 40;
					out.push("<rect x='" + (rtl ? x + 12 : x + 40) + "' y='" + (y + H - 7) + "' width='" + (W - 52) + "' height='3' rx='1.5' class='repoioTreeBarBg'/>");
					out.push("<rect x='" + bx + "' y='" + (y + H - 7) + "' width='" + bw + "' height='3' rx='1.5' class='repoioTreeBar'/>");
				}
				if (n.kind !== "x" && n.kind !== "m") { out.push("<text x='" + (rtl ? x + 10 : x + W - 10) + "' y='" + (y + H / 2 + 5) + "' text-anchor='middle' class='repoioTreeChev'>" + (isOpen ? "\u2212" : "+") + "</text>"); }
				out.push("</g>");
			});
			out.push("</svg>");
			stage.innerHTML = out.join("");
			var that = this;
			stage.querySelectorAll(".repoioTreeNode").forEach(function (gEl) {
				var id = gEl.getAttribute("data-node");
				var go = function () { that._hideCard(); that.fireSelect({ key: id }); };
				gEl.addEventListener("click", go);
				gEl.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
				gEl.addEventListener("mouseenter", function () { that._showCard(id); });
				gEl.addEventListener("mouseleave", function () { that._hideCard(); });
			});
			this._mark();
			// the newest column in view
			// (in RTL the start is the right edge, and scrollLeft runs negative)
			if (scroll) { el.scrollTo({ left: rtl ? -w : w, behavior: "smooth" }); }
		},

		/* the opened branch stays strong, the links off it step back; the filter dims what does not match */
		_mark: function () {
			var el = this.getDomRef();
			if (!el) { return; }
			var sel = this.getSelected(), q = (this.getQuery() || "").trim().toLowerCase(), O = this.getOpen() || {},
				on = { "c:core": true };
			if (O.d) { on["d:" + O.d] = true; } if (O.r) { on["r:" + O.r] = true; } if (O.g) { on["g:" + O.g] = true; }
			el.querySelectorAll(".repoioTreeNode").forEach(function (g) {
				var id = g.getAttribute("data-node"), name = (g.getAttribute("aria-label") || "").toLowerCase();
				g.classList.toggle("repoioTreeSel", id === sel);
				g.classList.toggle("repoioTreeDim", !!q && id !== "c:core" && name.indexOf(q) < 0);
			});
			el.querySelectorAll(".repoioTreeLink").forEach(function (l) {
				l.classList.toggle("repoioTreeLinkOn", !!on[l.getAttribute("data-b")] || l.getAttribute("data-b") === sel);
			});
		},

		_showCard: function (id) {
			var el = this.getDomRef(), card = el && el.querySelector(".repoioNetCard"), P = this._pos && this._pos[id], box = el && el.querySelector("[data-node='" + id + "'] .repoioTreeBox");
			if (!card || !P || !box || !P.n.card || !P.n.card.length) { this._hideCard(); return; }
			var n = P.n, g = glyph(n.icon), K = this.getKinds() || {};
			card.innerHTML = "<div class='repoioNetCardHead'><span class='repoioNetCardIcon' style='--nc:" + esc(n.color) + "'>" + (g ? "<span style='font-family:" + esc(g.font) + "'>" + esc(g.ch) + "</span>" : "") +
				"</span><span><span class='repoioNetCardKind'>" + esc(K[n.kind] || "") + "</span><span class='repoioNetCardName'>" + esc(n.name) + "</span></span></div>" +
				"<div class='repoioNetCardRows'>" + n.card.map(function (r) { return "<div><span>" + esc(r.label) + "</span><b>" + esc(r.value) + "</b></div>"; }).join("") + "</div>";
			var b = box.getBoundingClientRect(), o = el.getBoundingClientRect(), x = b.right - o.left + 10 + el.scrollLeft, y = b.top - o.top + el.scrollTop;
			card.style.display = "block";
			if (b.right - o.left + 10 + card.offsetWidth > el.clientWidth - 8) { x = b.left - o.left - card.offsetWidth - 10 + el.scrollLeft; }
			card.style.left = Math.max(8 + el.scrollLeft, x) + "px";
			card.style.top = Math.max(8 + el.scrollTop, Math.min(y, el.scrollTop + el.clientHeight - card.offsetHeight - 8)) + "px";
		},
		_hideCard: function () { var c = this.getDomRef() && this.getDomRef().querySelector(".repoioNetCard"); if (c) { c.style.display = "none"; } }
	});
});
