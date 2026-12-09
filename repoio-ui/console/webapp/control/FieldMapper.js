/*
 * FieldMapper — Datasphere-style field mapping for the Write-back step: template fields on one side,
 * target-system fields (the write-back allowlist) on the other, curved lines between mapped pairs.
 * Two views of the same mapping (switch in the bar):
 * - Table (default): one row per target field, its source chosen from a searchable list; no lines to follow, and only the
 *   target fields are listed however many source columns there are.
 * - Lines: the source column of each mapped field sits on the same row as its field, so the lines run straight and never
 *   cross; the source columns not used are folded under "Other columns"; hovering a field lights its line only. Map by
 *   dragging a source column onto a field, or by clicking one then the other.
 * One scroll for the whole mapper (column heads stay on top). Filter All / Mapped / Unmapped and search. Pure OpenUI5
 * control (no library).
 *
 * mapping = { <targetField>: <templateField> | { src, fx: { type, arg, src2 } } } — a target takes one template
 * field, optionally transformed (constant, combine, truncate, upper case, trim, default); a template field may
 * feed several targets. Only allowlisted target fields exist here, so nothing else can be written.
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/IconPool",
	"sap/ui/core/ResizeHandler"
], function (Control, IconPool, ResizeHandler) {
	"use strict";

	var esc = function (s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
	var icon = function (src, cls) {
		var i = IconPool.getIconInfo(src);
		return i ? "<span class=\"" + (cls || "fmGlyph") + "\" aria-hidden=\"true\" style=\"font-family:'" + esc(i.fontFamily) + "'\">" + esc(i.content) + "</span>" : "";
	};
	var srcOf = function (v) { return typeof v === "string" ? v : (v && v.src) || ""; };
	var typeMark = function (t) {
		if (t === "decimal" || t === "integer" || t === "number") { return "<span class=\"fmType\">1.23</span>"; }
		if (t === "date") { return icon("sap-icon://calendar", "fmType fmGlyph"); }
		if (t === "code") { return icon("sap-icon://list", "fmType fmGlyph"); }
		return "<span class=\"fmType\">AA</span>";
	};

	return Control.extend("repoio.console.control.FieldMapper", {
		metadata: {
			properties: {
				source: { type: "object", defaultValue: [] },      // [{ name, label, type, key, req }]
				target: { type: "object", defaultValue: [] },      // [{ name, type, key, codeList }]
				mapping: { type: "object", defaultValue: {} },
				editable: { type: "boolean", defaultValue: true },
				/* "table" (default) or "lines" */
				view: { type: "string", defaultValue: "table" },
				texts: { type: "object", defaultValue: {} }        // all, mapped, unmapped, search, src, tgt, unmap, valueMap, key, auto, hint
			},
			events: {
				change: { parameters: { mapping: { type: "object" } } },
				/* fx button on a target field: the owner opens its transformation editor. */
				transform: { parameters: { target: { type: "string" }, domRef: { type: "object" } } }
			}
		},

		init: function () { this._filter = "all"; this._pick = null; this._q = ""; },

		/* A text from the owner's texts, else the console's i18n, else the given English */
		_t: function (k, i18nKey, dflt) {
			var T = this.getTexts() || {}, m = this.getModel && this.getModel("i18n"), rb = m && m.getResourceBundle && m.getResourceBundle();
			if (T[k]) { return T[k]; }
			if (rb && i18nKey && rb.hasText && rb.hasText(i18nKey)) { return rb.getText(i18nKey); }
			return dflt;
		},

		renderer: {
			apiVersion: 2,
			render: function (oRm, c) {
				var T = c.getTexts(), map = c.getMapping() || {}, used = {}, ed = c.getEditable(), view = c.getView() === "lines" ? "lines" : "table",
					sources = c.getSource() || [], targets = c.getTarget() || [], byName = {};
				Object.keys(map).forEach(function (k) { if (srcOf(map[k])) { (used[srcOf(map[k])] = used[srcOf(map[k])] || []).push(k); } });
				sources.forEach(function (f) { byName[f.name] = f; });
				var fxText = T.fx || {}, mappedCount = Object.keys(map).length;
				var fxLabel = function (m) { var fx = m && m.fx; return fx ? (fxText[fx.type] || fx.type) + (fx.arg ? ": " + fx.arg : "") + (fx.src2 ? " + " + fx.src2 : "") : ""; };
				oRm.openStart("div", c).class("repoioMapper").class("fmView-" + view).openEnd();
				var seg = ["all", "mapped", "unmapped"].map(function (k) {
					return "<button type=\"button\" class=\"fmSeg" + (c._filter === k ? " fmOn" : "") + "\" data-f=\"" + k + "\" aria-pressed=\"" + (c._filter === k) + "\">" + esc(T[k]) + "</button>";
				}).join("");
				var views = [["table", "sap-icon://table-view", c._t("viewTable", "fd.map.viewTable", "Table")], ["lines", "sap-icon://chain-link", c._t("viewLines", "fd.map.viewLines", "Lines")]].map(function (v) {
					return "<button type=\"button\" class=\"fmSeg fmViewBtn" + (view === v[0] ? " fmOn" : "") + "\" data-view=\"" + v[0] + "\" aria-pressed=\"" + (view === v[0]) + "\" title=\"" + esc(v[2]) + "\">" +
						icon(v[1]) + "<span>" + esc(v[2]) + "</span></button>";
				}).join("");
				var bar = "<div class=\"fmBar\"><div class=\"fmSegs\" role=\"group\">" + seg + "</div><span class=\"fmCount\">" +
					esc(T.count ? T.count.replace("{0}", mappedCount).replace("{1}", targets.length) : "") + "</span>" +
					"<div class=\"fmSegs fmViews\" role=\"group\">" + views + "</div>" +
					(ed ? "<button type=\"button\" class=\"fmAuto\">" + icon("sap-icon://synchronize") + esc(T.auto) + "</button>" : "") + "</div>";
				var tgtName = function (f) {
					return typeMark(f.type) + "<span class=\"fmName\" dir=\"ltr\">" + esc(f.name) + (f.maxLen ? "<small>≤" + f.maxLen + "</small>" : "") + "</span>" +
						(f.req ? "<span class=\"fmReq\" title=\"" + esc(c._t("required", "fd.map.required", "Required")) + "\">*</span>" : "") +
						(f.key ? icon("sap-icon://key", "fmKey fmGlyph") : "");
				};
				var tools = function (f, m) {
					return (m && m.fx ? "<span class=\"fmFx\" dir=\"ltr\">" + esc(fxLabel(m)) + "</span>" : "") +
						(ed ? "<button type=\"button\" class=\"fmFxBtn" + (m && m.fx ? " fmFxOn" : "") + "\" data-name=\"" + esc(f.name) + "\" title=\"" + esc(T.fxTip || "fx") + "\">fx</button>" : "") +
						(f.codeList ? "<span class=\"fmVm\" title=\"" + esc(T.valueMap) + "\">" + icon("sap-icon://value-help") + "</span>" : "") +
						(m && ed ? "<button type=\"button\" class=\"fmUnmap\" data-name=\"" + esc(f.name) + "\" title=\"" + esc(T.unmap) + "\" aria-label=\"" + esc(T.unmap + " " + f.name) + "\">" + icon("sap-icon://decline") + "</button>" : "");
				};
				var search = "<div class=\"fmSearch\"><input type=\"search\" class=\"fmQ\" value=\"" + esc(c._q) + "\" placeholder=\"" + esc(T.search) + "\" aria-label=\"" + esc(T.search) + "\">" + icon("sap-icon://search") + "</div>";
				var html = bar;

				if (view === "table") {
					// one row per target field: what it is, where it comes from, its transformation and state
					var dl = c.getId() + "-src";
					html += search + "<datalist id=\"" + esc(dl) + "\">" + sources.map(function (f) {
						return "<option value=\"" + esc(f.name) + "\">" + esc(f.label && f.label !== f.name ? f.label : "") + "</option>";
					}).join("") + "</datalist>";
					html += "<div class=\"fmBody\"><div class=\"fmTbl\" role=\"table\"><div class=\"fmTr fmTh\" role=\"row\"><span role=\"columnheader\">" + icon("sap-icon://table-view") + esc(T.tgt) + " (" + targets.length + ")</span>" +
						"<span></span><span role=\"columnheader\">" + icon("sap-icon://table-view") + esc(T.src) + " (" + sources.length + ")</span><span></span><span role=\"columnheader\" class=\"fmStCol\"></span></div>";
					html += targets.map(function (f) {
						var m = map[f.name], s0 = srcOf(m), sf = byName[s0], fx = m && m.fx && !s0;
						var state = m ? "<span class=\"fmSt fmStOk\" title=\"" + esc(T.mapped) + "\">" + icon("sap-icon://accept") + "</span>"
							: f.req ? "<span class=\"fmSt fmStReq\">" + icon("sap-icon://alert") + esc(c._t("required", "fd.map.required", "Required")) + "</span>" : "<span class=\"fmSt\">—</span>";
						var pick = fx ? "<span class=\"fmConst\" dir=\"ltr\">" + esc(fxLabel(m)) + "</span>"
							: "<input class=\"fmPickIn\" list=\"" + esc(dl) + "\" data-name=\"" + esc(f.name) + "\" value=\"" + esc(s0) + "\" dir=\"ltr\"" + (ed ? "" : " disabled") +
								" placeholder=\"" + esc(c._t("pick", "fd.map.pick", "Choose a source column")) + "\" aria-label=\"" + esc(f.name) + "\" title=\"" + esc(sf ? sf.label + " · " + sf.name : s0) + "\">";
						return "<div class=\"fmTr" + (m ? " fmUsed" : "") + (!m && f.req ? " fmMissing" : "") + "\" role=\"row\" data-name=\"" + esc(f.name) + "\" data-src=\"" + esc(s0) + "\">" +
							"<span class=\"fmTd fmTdTgt\">" + tgtName(f) + "</span><span class=\"fmTd fmArrow\" aria-hidden=\"true\">⟵</span>" +
							"<span class=\"fmTd fmTdSrc\">" + pick + (sf ? "<small class=\"fmSrcLabel\">" + esc(sf.label !== sf.name ? sf.label : "") + "</small>" : "") + "</span>" +
							"<span class=\"fmTd fmTdTools\">" + tools(f, m) + "</span><span class=\"fmTd fmStCol\">" + state + "</span></div>";
					}).join("") + "</div></div>";
				} else {
					// lines: the mapped source columns in the order of their fields (straight lines); a source feeding several
					// fields keeps a row free for each; the others folded under "Other columns"
					var order = targets.filter(function (f) { return srcOf(map[f.name]) && byName[srcOf(map[f.name])]; }).concat(targets.filter(function (f) { return !(srcOf(map[f.name]) && byName[srcOf(map[f.name])]); })),
						seen = {}, left = [], rest = sources.filter(function (f) { return !used[f.name]; });
					var srcItem = function (f) {
						return "<div class=\"fmItem" + (used[f.name] ? " fmUsed" : "") + (c._pick === f.name ? " fmPick" : "") + "\" role=\"listitem\" tabindex=\"0\" data-side=\"src\" data-name=\"" + esc(f.name) + "\"" +
							(ed ? " draggable=\"true\"" : "") + " title=\"" + esc(f.label + " · " + f.name) + "\"><span class=\"fmGrip\">⋮</span>" + typeMark(f.type) +
							"<span class=\"fmName\">" + esc(f.label || f.name) + (f.label && f.label !== f.name ? "<small>" + esc(f.name) + "</small>" : "") + "</span>" + (f.key ? icon("sap-icon://key", "fmKey fmGlyph") : "") + "</div>";
					};
					order.forEach(function (f) {
						var s0 = srcOf(map[f.name]);
						if (s0 && byName[s0]) {
							if (seen[s0]) { left.push("<div class=\"fmItem fmSpacer\" aria-hidden=\"true\"></div>"); return; }
							seen[s0] = true;
							left.push(srcItem(byName[s0]));
						}
					});
					var more = rest.length ? "<details class=\"fmMore\"" + (c._moreOpen || c._filter === "unmapped" ? " open" : "") + "><summary>" +
						esc(c._t("others", "fd.map.others", "Other columns ({0})").replace("{0}", rest.length)) + "</summary>" + rest.map(srcItem).join("") + "</details>" : "";
					var tgt = order.map(function (f) {
						var m = map[f.name];
						return "<div class=\"fmItem" + (m ? " fmUsed" : "") + (!m && f.req ? " fmMissing" : "") + "\" role=\"listitem\" tabindex=\"0\" data-side=\"tgt\" data-name=\"" + esc(f.name) + "\" title=\"" +
							esc(f.name + (m ? " ← " + (srcOf(m) || fxLabel(m)) : "")) + "\"><span class=\"fmGrip\">⋮</span>" + tgtName(f) + tools(f, m) + "</div>";
					});
					var head = function (side, title, n) {
						return "<div class=\"fmColHead\">" + icon("sap-icon://table-view") + "<span class=\"fmColTitle\">" + esc(title) + " (" + n + ")</span></div>";
					};
					html += search + "<div class=\"fmBody\"><div class=\"fmCols\"><svg class=\"fmSvg\" aria-hidden=\"true\"></svg>" +
						"<div class=\"fmCol fmCol-src\">" + head("src", T.src, sources.length) + "<div class=\"fmList\" role=\"list\">" + left.join("") + more + "</div></div>" +
						"<div class=\"fmGap\"></div>" +
						"<div class=\"fmCol fmCol-tgt\">" + head("tgt", T.tgt, targets.length) + "<div class=\"fmList\" role=\"list\">" + tgt.join("") + "</div></div></div></div>" +
						(ed ? "<div class=\"fmHint\">" + esc(T.hint) + "</div>" : "");
				}
				oRm.unsafeHtml(html);
				oRm.close("div");
			}
		},

		onAfterRendering: function () {
			var d = this.getDomRef(), that = this;
			if (!d) { return; }
			this._applyFilter();
			if (this._boundEl === d) { setTimeout(function () { that._lines(); }, 0); return; }
			this._boundEl = d; // bind once per DOM element (re-rendering may replace it)
			d.addEventListener("click", this._onClick.bind(this));
			d.addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("fmItem")) { e.preventDefault(); that._onItem(e.target); } });
			d.addEventListener("input", function (e) { if (e.target.classList.contains("fmQ")) { that._q = e.target.value; that._applyFilter(); } });
			// table view: a source typed or picked from the list maps the field; emptied, unmaps it
			d.addEventListener("change", function (e) {
				var t = e.target;
				if (!t.classList || !t.classList.contains("fmPickIn")) { return; }
				var v = String(t.value || "").trim(), tgt = t.getAttribute("data-name"), src = that.getSource() || [],
					hit = src.filter(function (f) { return f.name === v; })[0] || src.filter(function (f) { return f.name.toLowerCase() === v.toLowerCase() || String(f.label || "").toLowerCase() === v.toLowerCase(); })[0];
				if (!v) { var m = Object.assign({}, that.getMapping()); delete m[tgt]; that._set(m); return; }
				if (hit) { that._map(tgt, hit.name); } else { t.classList.add("fmBad"); }
			});
			d.addEventListener("toggle", function (e) { if (e.target.classList && e.target.classList.contains("fmMore")) { that._moreOpen = e.target.open; that._lines(); } }, true);
			// lines view: hovering a field or a source column lights its lines only
			d.addEventListener("mouseover", function (e) {
				var it = e.target.closest && e.target.closest(".fmItem[data-name]"), svg = d.querySelector(".fmSvg");
				if (!svg) { return; }
				var side = it && it.getAttribute("data-side"), name = it && it.getAttribute("data-name"), any = false;
				svg.querySelectorAll("[data-t]").forEach(function (p) {
					var hot = !!it && (side === "src" ? p.getAttribute("data-s") === name : p.getAttribute("data-t") === name);
					p.classList.toggle("fmHot", hot);
					any = any || hot;
				});
				svg.classList.toggle("fmDim", any);
			});
			d.addEventListener("dragstart", function (e) {
				var it = e.target.closest && e.target.closest(".fmItem[data-side=src]");
				if (it) { e.dataTransfer.setData("text/plain", it.getAttribute("data-name")); e.dataTransfer.effectAllowed = "link"; }
			});
			d.addEventListener("dragover", function (e) { var it = e.target.closest && e.target.closest(".fmItem[data-side=tgt]"); if (it) { e.preventDefault(); it.classList.add("fmOver"); } });
			d.addEventListener("dragleave", function (e) { var it = e.target.closest && e.target.closest(".fmItem[data-side=tgt]"); if (it) { it.classList.remove("fmOver"); } });
			d.addEventListener("drop", function (e) {
				var it = e.target.closest && e.target.closest(".fmItem[data-side=tgt]");
				if (it) { e.preventDefault(); that._map(it.getAttribute("data-name"), e.dataTransfer.getData("text/plain")); }
			});
			if (!this._rh) { this._rh = ResizeHandler.register(this, function () { that._lines(); }); }
			setTimeout(function () { that._lines(); }, 0);
		},

		_onClick: function (e) {
			var t = e.target, s = t.closest(".fmSeg"), u = t.closest(".fmUnmap"), it = t.closest(".fmItem");
			var vb = t.closest(".fmViewBtn");
			if (vb) { this.setView(vb.getAttribute("data-view")); return; }
			if (s) { this._filter = s.getAttribute("data-f"); this.invalidate(); return; }
			var fxb = t.closest(".fmFxBtn");
			if (fxb) { e.stopPropagation(); this.fireTransform({ target: fxb.getAttribute("data-name"), domRef: fxb }); return; }
			if (t.closest(".fmAuto")) { this.autoMap(); return; }
			if (u) { e.stopPropagation(); var m = Object.assign({}, this.getMapping()); delete m[u.getAttribute("data-name")]; this._set(m); return; }
			if (it) { this._onItem(it); }
		},
		/* Click a template field, then a target field (keyboard-friendly alternative to drag and drop). */
		_onItem: function (it) {
			if (!this.getEditable()) { return; }
			var side = it.getAttribute("data-side"), name = it.getAttribute("data-name");
			if (side === "src") { this._pick = this._pick === name ? null : name; this.invalidate(); return; }
			if (this._pick) { var p = this._pick; this._pick = null; this._map(name, p); }
		},
		_map: function (tgt, src) {
			if (!this.getEditable() || !src || !tgt) { return; }
			var m = Object.assign({}, this.getMapping()), old = m[tgt];
			m[tgt] = old && old.fx ? { src: src, fx: old.fx } : src; // re-mapping keeps the target's transformation
			this._set(m);
		},
		_set: function (m) { this.setProperty("mapping", m); this.fireChange({ mapping: m }); },

		/* Auto-map: the allowlist's suggested template field first, then equal names. */
		autoMap: function () {
			var src = this.getSource() || [], names = {}, m = Object.assign({}, this.getMapping());
			src.forEach(function (f) { names[f.name] = true; names[f.name.replace(/_/g, "").toLowerCase()] = f.name; });
			(this.getTarget() || []).forEach(function (t) {
				if (m[t.name]) { return; }
				if (t.src && names[t.src] === true) { m[t.name] = t.src; return; }
				var hit = names[t.name.replace(/_/g, "").toLowerCase()];
				if (typeof hit === "string") { m[t.name] = hit; }
			});
			this._set(m);
		},

		_applyFilter: function () {
			var d = this.getDomRef(); if (!d) { return; }
			var f = this._filter, q = (this._q || "").toLowerCase(), more = d.querySelector(".fmMore");
			var keep = function (el, used) { return (f === "all" || (f === "mapped" ? used : !used)) && (!q || el.textContent.toLowerCase().indexOf(q) > -1 ||
				(el.getAttribute("data-name") || "").toLowerCase().indexOf(q) > -1 || (el.getAttribute("data-src") || "").toLowerCase().indexOf(q) > -1); };
			d.querySelectorAll(".fmTr:not(.fmTh)").forEach(function (r) { r.style.display = keep(r, r.classList.contains("fmUsed")) ? "" : "none"; });
			var hit = false;
			d.querySelectorAll(".fmCol .fmItem:not(.fmSpacer)").forEach(function (it) {
				var show = keep(it, it.classList.contains("fmUsed"));
				it.style.display = show ? "" : "none";
				if (show && q && more && more.contains(it)) { hit = true; }
			});
			// a search that finds a column among the others opens them; a filter that hides a pair hides its spacer too
			if (hit && more && !more.open) { more.open = true; }
			if (f !== "all" || q) { d.querySelectorAll(".fmSpacer").forEach(function (sp) { sp.style.display = "none"; }); }
			this._lines();
		},

		/* Curved lines between visible mapped pairs, measured from the DOM (works in LTR and RTL). */
		_lines: function () {
			var d = this.getDomRef(); if (!d) { return; }
			var box = d.querySelector(".fmCols"), svg = d.querySelector(".fmSvg"); if (!box || !svg) { return; }
			var B = box.getBoundingClientRect(), map = this.getMapping() || {}, out = [];
			svg.setAttribute("width", B.width); svg.setAttribute("height", B.height);
			var find = function (side, name) {
				var el = box.querySelector(".fmItem[data-side=" + side + "][data-name=\"" + CSS.escape(name) + "\"]");
				return el && el.style.display !== "none" && el.offsetParent !== null ? el.getBoundingClientRect() : null;
			};
			Object.keys(map).forEach(function (t) {
				if (!srcOf(map[t])) { return; } // constants have no source line
				var a = find("src", srcOf(map[t])), b = find("tgt", t); if (!a || !b) { return; }
				var ltr = a.left < b.left;
				var x1 = (ltr ? a.right : a.left) - B.left, y1 = a.top + a.height / 2 - B.top, x2 = (ltr ? b.left : b.right) - B.left, y2 = b.top + b.height / 2 - B.top;
				var dx = (x2 - x1) / 2;
				var attrs = " data-s=\"" + esc(srcOf(map[t])) + "\" data-t=\"" + esc(t) + "\"";
				out.push("<path d=\"M" + x1 + " " + y1 + " C" + (x1 + dx) + " " + y1 + " " + (x2 - dx) + " " + y2 + " " + x2 + " " + y2 + "\" class=\"fmLine\"" + attrs + " />" +
					"<circle cx=\"" + x2 + "\" cy=\"" + y2 + "\" r=\"3.5\" class=\"fmDot\"" + attrs + " />");
			});
			svg.innerHTML = out.join("");
		},

		exit: function () { if (this._rh) { ResizeHandler.deregister(this._rh); this._rh = null; } }
	});
});
