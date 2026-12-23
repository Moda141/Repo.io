sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"repoio/console/util/semantic",
	"repoio/console/util/streams"
], function (BaseController, MessageToast, MessageBox, Sem, Streams) {
	"use strict";

	var STATUS = Sem.GROUPS.service, EVERY = 20000, // as often as the job reports
		MANY = 10000, LONG = 600; // waiting records, or seconds to catch up, shown as a warning

	/* Streams (J10 step 1): one mastering stream per domain; what waits, its last batch, its speed and what it held. */
	return BaseController.extend("repoio.console.controller.Streams", {
		onInit: function () {
			this.viewModel().setProperty("/st", { rows: [], kpis: [], titleN: "" });
			this.router().getRoute("streams").attachPatternMatched(this._onMatched, this);
			this.router().attachRouteMatched(function (e) { this._away = e.getParameter("name") !== "streams";
				if (this._away) { clearTimeout(this._next); } }, this);
		},
		onExit: function () { clearTimeout(this._next); },
		_onMatched: function () { this._away = false; this.loading(this._read()); },
		/* Reads, draws, and reads again while the page is open; a failed read keeps what is shown and is said once */
		_read: function () {
			var that = this;
			if (this._reading) { return this._reading; }
			clearTimeout(this._next);
			this._reading = Streams.read().then(function (list) { that._failed = false; that._build(list); return true; }, function (e) {
				if (!that._failed) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); }
				that._failed = true;
				return false;
			}).then(function (ok) {
				that._reading = null;
				if (!that._away) { that._next = setTimeout(function () { that._read(); }, EVERY); }
				return ok;
			});
			return this._reading;
		},

		_since: function (iso) { return Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); },
		_ago: function (iso) {
			var min = this._since(iso);
			return min < 1 ? this.text("st.justNow") : min < 60 ? this.text("st.minAgo", [min]) : this.text("st.hAgo", [Math.floor(min / 60), min % 60]);
		},
		_dur: function (iso) {
			var min = this._since(iso);
			return min < 60 ? this.text("st.durM", [min]) : this.text("st.durH", [Math.floor(min / 60), min % 60]);
		},
		_catchUp: function (s) {
			if (!s.waiting) { return this.text("st.upToDate"); }
			return !s.catchUp ? "" : s.catchUp < 60 ? this.text("st.catchS") : s.catchUp < 3600 ? this.text("st.catchM", [Math.round(s.catchUp / 60)])
				: this.text("st.catchH", [Math.floor(s.catchUp / 3600), Math.round((s.catchUp % 3600) / 60)]);
		},
		_row: function (s) {
			var T = this.text.bind(this), num = this.fmt.num, st = STATUS[s.status], slow = s.waiting >= MANY || s.catchUp >= LONG;
			return Object.assign({}, s, {
				title: this.lang() === "ar" ? s.name[0] : s.name[1], flowText: s.from + " \u2192 " + s.to,
				statusText: T("st.status." + s.status), statusState: st[0], statusIcon: st[1],
				statusTip: s.status === "running" ? T("st.since", [this._dur(s.startedAt)]) : T("st.lastReport", [this._ago(s.reportedAt)]) + (s.status === "failed" ? " \u00b7 " + s.error : ""),
				stages: s.stages.map(function (k, i) {
					return { first: i === 0, state: k.state, text: T("st.stage." + k.key), tip: T("st.stage." + k.key) + ": " + T("st.state." + k.state) };
				}),
				waitingText: num(s.waiting), waitingState: s.status !== "running" && s.waiting ? "Error" : slow ? "Warning" : "None", catchText: this._catchUp(s),
				batchText: s.batchAt ? this._ago(s.batchAt) : T("st.noBatch"), batchSub: s.busy ? T("st.busy") : s.records ? T("st.batchOf", [num(s.records)]) : "",
				rateText: s.rate ? T("st.rate", [num(Math.round(s.rate))]) : "", heldText: s.held === null || s.held === undefined ? "" : num(s.held), heldHourText: T("st.dlqHour", [num(s.heldLastHour)]),
				highlight: s.status === "failed" ? "Error" : s.status === "stopped" || slow ? "Warning" : "None"
			});
		},
		_build: function (list) {
			var vm = this.viewModel(), rows = list.map(this._row, this);
			vm.setProperty("/st/rows", rows);
			vm.setProperty("/st/titleN", this.text("st.titleN", [rows.length]));
			vm.setProperty("/st/kpis", rows.length ? this._kpis(rows) : []);
			this._chart(rows);
		},
		_kpis: function (rows) {
			var T = this.text.bind(this), num = this.fmt.num, running = rows.filter(function (r) { return r.status === "running"; }).length,
				most = rows.reduce(function (m, r) { return r.waiting > m.waiting ? r : m; }, rows[0]), held = rows.reduce(function (n, r) { return n + (r.held || 0); }, 0),
				last = rows.reduce(function (m, r) { return r.batchAt > m.batchAt ? r : m; }, rows[0]);
			return [
				{ label: T("st.k.running"), value: running + " / " + rows.length, unit: "", state: running < rows.length ? "Error" : "Success", hint: T("st.k.runningHint") },
				{ label: T("st.k.maxLag"), value: num(most.waiting), unit: T("st.records"), state: most.waitingState, hint: most.waiting ? most.title + (most.catchText ? " \u00b7 " + most.catchText : "") : T("st.upToDate") },
				{ label: T("st.k.dlq"), value: num(held), unit: T("st.records"), state: "None", hint: T("st.k.dlqHint") },
				{ label: T("st.k.lastBatch"), value: last.batchAt ? last.batchText : "-", unit: "", state: "None", hint: last.batchAt ? last.title + (last.batchSub ? " \u00b7 " + last.batchSub : "") : T("st.noBatch") }
			];
		},
		_chart: function (rows) {
			var c = this.colors, rtl = this.isRtl(), ago = [];
			for (var m = 55; m > 0; m -= 5) { ago.push("-" + m); }
			this.byId("stChart").setOption(!rows.length ? { series: [] } : {
				animation: false, color: [c.brand, c.info, c.crit, c.neg],
				grid: { left: rtl ? 12 : 52, right: rtl ? 52 : 12, top: 28, bottom: 40 },
				legend: { top: 0, itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11, color: c.label } },
				tooltip: { trigger: "axis" },
				xAxis: { type: "category", inverse: rtl, name: this.text("st.axisMin"), nameLocation: "middle", nameGap: 22, nameTextStyle: { fontSize: 10, color: c.label },
					data: ago.concat([this.text("st.now")]), axisTick: { show: false }, axisLabel: { fontSize: 10, color: c.label }, axisLine: { lineStyle: { color: c.grid } } },
				yAxis: { type: "value", minInterval: 1, position: rtl ? "right" : "left", splitLine: { lineStyle: { color: c.grid } }, axisLabel: { fontSize: 10, color: c.label } },
				series: rows.map(function (r) { return { name: r.title, type: "line", symbolSize: 4, data: r.history }; })
			});
		},

		/* The switch always shows the page you are on: snap back to "streams" before leaving, since this view stays cached. */
		onSwitch: function (oEvent) {
			var k = oEvent.getParameter("item").getKey();
			oEvent.getSource().setSelectedKey("streams");
			if (k === "runs") { this.router().navTo("jobs"); }
		},
		onRefresh: function () {
			var that = this;
			this._failed = false;
			this._read().then(function (ok) { if (ok) { MessageToast.show(that.text("st.refreshed")); } });
		},
		/* The domain's latest pull or upload; the runs are read only when asked for */
		onOpenRuns: function (oEvent) {
			var that = this, d = oEvent.getSource().getBindingContext("view").getProperty("domain"), oM = this.getOwnerComponent().getModel("runs");
			oM.dataLoaded().then(function () {
				var run = oM.getProperty("/runs").filter(function (r) { return r.job.indexOf(d + "_") === 0; }).sort(function (a, b) { return a.start < b.start ? 1 : -1; })[0];
				if (run) { that.router().navTo("jobRun", { runId: run.id }); } else { MessageToast.show(that.text("st.noRun")); }
			});
		},
		onOpenDlq: function () { this.navKey("quarantine"); }
	});
});
