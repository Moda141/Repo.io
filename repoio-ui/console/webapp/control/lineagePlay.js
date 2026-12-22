/* The journey drawn on a ColumnLineage (openspec/changes/customer-journey-lineage §Play), applied to the control's own
   DOM so a step never re-lays the cards out: the cards not yet in the journey fade, the step's cards light, dots flow
   along the step's links, and the golden record's values are those of that moment, a changed value with its old one
   struck through beside it. play = null puts everything back as today. */
sap.ui.define([], function () {
	"use strict";

	var NS = "http://www.w3.org/2000/svg";

	function cssEsc(s) { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/"/g, "\\\""); }

	function apply(c) {
		var dom = c.getDomRef(), p = c.getPlay();
		if (!dom) { return; }
		var stage = dom.querySelector(".repoioLinStage"), svg = dom.querySelector(".repoioLinEdges");
		if (!stage) { return; }
		dom.classList.toggle("repoioLinPlaying", !!p);
		var shown = {}, lit = {};
		((p && p.shown) || []).forEach(function (k) { shown[k] = true; });
		((p && p.lit) || []).forEach(function (k) { lit[k] = true; });
		stage.querySelectorAll("[data-node]").forEach(function (el) {
			var k = el.getAttribute("data-node");
			el.classList.toggle("repoioLinAhead", !!p && !shown[k]);
			el.classList.toggle("repoioLinLit", !!p && !!lit[k]);
		});
		// links: those of cards not yet in the journey fade with them; the step's links carry flowing dots
		if (svg) {
			svg.querySelectorAll("path[data-f]").forEach(function (e) {
				e.classList.toggle("repoioLinAhead", !!p && !(shown[e.getAttribute("data-f")] && shown[e.getAttribute("data-t")]));
			});
			var old = svg.querySelector("g.repoioLinFlow");
			if (old) { old.parentNode.removeChild(old); }
			if (p && (p.flow || []).length && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
				var g = document.createElementNS(NS, "g");
				g.setAttribute("class", "repoioLinFlow");
				// a line goes straight from card to card and names the step it goes through: into and out of the step are one line
				var lines = [];
				p.flow.forEach(function (f) {
					var F = cssEsc(f[0]), T = cssEsc(f[1]);
					svg.querySelectorAll("path.repoioLinEdge[data-f=\"" + F + "\"][data-t=\"" + T + "\"], path.repoioLinEdge[data-f=\"" + F + "\"][data-via=\"" + T +
						"\"], path.repoioLinEdge[data-via=\"" + F + "\"][data-t=\"" + T + "\"]").forEach(function (l) {
						var shownBoth = !p.shown || (shown[l.getAttribute("data-f")] && shown[l.getAttribute("data-t")]);
						if (shownBoth && lines.indexOf(l) < 0 && lines.length < 12) { lines.push(l); }
					});
				});
				lines.forEach(function (path, i) {
					for (var j = 0; j < 3; j++) {
						var dot = document.createElementNS(NS, "circle"), mo = document.createElementNS(NS, "animateMotion");
						dot.setAttribute("r", j ? "3" : "4.5");
						mo.setAttribute("dur", "1.4s"); mo.setAttribute("repeatCount", "indefinite");
						mo.setAttribute("begin", "-" + (i * 0.12 + j * 0.22) + "s"); mo.setAttribute("path", path.getAttribute("d"));
						dot.appendChild(mo); g.appendChild(dot);
					}
				});
				svg.appendChild(g);
			}
		}
		// the golden record's values at that moment
		var home = stage.querySelector(".repoioLinHome");
		if (!home) { return; }
		var now = (c.getValues() || {})[(c.getNodes().filter(function (n) { return n.home; })[0] || {}).key] || {};
		home.querySelectorAll(".repoioLinCol[data-col]").forEach(function (row) {
			var col = row.getAttribute("data-col"), name = row.querySelector(".repoioLinColName"), val = name && name.querySelector(".repoioLinVal");
			if (!name) { return; }
			var v = p ? (p.values || {})[col] : now[col], ch = p && (p.changed || {})[col];
			if (!val && (v || ch)) { val = document.createElement("span"); val.className = "repoioLinVal"; name.appendChild(val); }
			if (!val) { return; }
			val.textContent = "";
			row.classList.toggle("repoioLinColChanged", !!ch);
			if (ch) {
				var s = document.createElement("s"); s.className = "repoioLinOld"; s.textContent = ch.old || "\u2014";
				var b = document.createElement("bdi"); b.className = "repoioLinNew"; b.textContent = ch.new || "\u2014";
				val.appendChild(s); val.appendChild(document.createTextNode(c._rtl() ? " \u2190 " : " \u2192 ")); val.appendChild(b);
			} else {
				var t = document.createElement("bdi"); t.textContent = v || ""; val.appendChild(t);
			}
		});
	}

	return { apply: apply };
});
