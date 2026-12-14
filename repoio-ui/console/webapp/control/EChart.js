/*
 * EChart — OpenUI5 wrapper for Apache ECharts (README §7.2: third-party libraries
 * live inside a custom control and follow the UI5 rendering/destroy lifecycle).
 */
sap.ui.define([
	"sap/ui/core/Control",
	"sap/ui/core/ResizeHandler",
	"repoio/console/thirdparty/echarts.min"
], function (Control, ResizeHandler) {
	"use strict";

	var echartsLib = window.echarts;

	return Control.extend("repoio.console.control.EChart", {
		metadata: {
			properties: {
				option: { type: "object" },
				height: { type: "sap.ui.core.CSSSize", defaultValue: "14rem" },
				width: { type: "sap.ui.core.CSSSize", defaultValue: "100%" },
				ariaLabel: { type: "string", defaultValue: "" }
			},
			events: {
				select: { parameters: { name: { type: "string" }, dataIndex: { type: "int" }, seriesName: { type: "string" }, data: { type: "any" } } }
			}
		},

		renderer: {
			apiVersion: 2,
			render: function (oRm, oControl) {
				oRm.openStart("div", oControl);
				oRm.class("repoioChart");
				oRm.style("height", oControl.getHeight());
				oRm.style("width", oControl.getWidth());
				oRm.attr("role", "img");
				if (oControl.getAriaLabel()) { oRm.attr("aria-label", oControl.getAriaLabel()); }
				oRm.openEnd();
				oRm.close("div");
			}
		},

		/* A chart with nothing to draw (no series, empty series, or a pie whose values are all zero) says so in words
		   instead of showing an empty frame or a grey ring. */
		_isEmpty: function (o) {
			var series = [].concat(o.series || []);
			var val = function (v) { return v && typeof v === "object" ? (Array.isArray(v) ? v[v.length - 1] : v.value) : v; };
			return !series.length || series.every(function (x) {
				var d = x.data || [];
				if (!d.length) { return true; }
				return x.type === "pie" && d.every(function (v) { var n = val(v); return n === null || n === undefined || n === 0 || n === "-"; });
			});
		},
		_empty: function () {
			var m = this.getModel("i18n"), t = (m && m.getProperty("chart.noData")) || "";
			return { title: { text: t, left: "center", top: "middle", textStyle: { fontSize: 13, fontWeight: "normal", color: "#6a6d70" } }, series: [] };
		},
		/* Charts use the console font stack (72 with the Arabic font, css/style.css) unless an option sets its own. */
		_withFont: function (o) {
			if (o && !o.graphic && this._isEmpty(o)) { o = this._empty(); }
			if (!o || (o.textStyle && o.textStyle.fontFamily)) { return o; }
			var f = "";
			try { f = getComputedStyle(document.documentElement).getPropertyValue("--sapFontFamily").trim(); } catch (e) { /* no styles yet */ }
			return Object.assign({}, o, { textStyle: Object.assign({}, o.textStyle, { fontFamily: f || "\"72\", \"Repoio Arabic\", Arial, sans-serif" }) });
		},

		setOption: function (oOption) {
			// the same chart again (a page shown again, a background read with the same data) is not drawn again
			var sig = null;
			try { sig = JSON.stringify(oOption); } catch (e) { sig = null; }
			if (sig !== null && sig === this._sig && this._chart) { return this; }
			this._sig = sig;
			this.setProperty("option", oOption, true);
			if (this._chart && oOption) { this._chart.setOption(this._withFont(oOption), true); }
			return this;
		},

		onBeforeRendering: function () {
			this._sig = null;
			this._dispose();
		},

		onAfterRendering: function () {
			var oDom = this.getDomRef();
			if (!oDom || !echartsLib) { return; }
			this._chart = echartsLib.init(oDom, null, { renderer: "svg" });
			if (this.getOption()) { this._chart.setOption(this._withFont(this.getOption()), true); }
			this._chart.on("click", function (e) {
				this.fireSelect({ name: e.name, dataIndex: e.dataIndex, seriesName: e.seriesName, data: e.data });
			}.bind(this));
			// one redraw once the size settles, not one per step of a resize (side navigation, window drag)
			this._resizeId = ResizeHandler.register(this, function () {
				clearTimeout(this._resizeTimer);
				this._resizeTimer = setTimeout(function () {
					var d = this.getDomRef();
					if (!this._chart || !d) { return; }
					var w = d.clientWidth, h = d.clientHeight;
					if (w === this._w && h === this._h) { return; }
					this._w = w; this._h = h;
					this._chart.resize();
				}.bind(this), 150);
			}.bind(this));
		},

		_dispose: function () {
			clearTimeout(this._resizeTimer);
			if (this._resizeId) { ResizeHandler.deregister(this._resizeId); this._resizeId = null; }
			if (this._chart) { this._chart.dispose(); this._chart = null; }
		},

		exit: function () {
			this._dispose();
		}
	});
});
