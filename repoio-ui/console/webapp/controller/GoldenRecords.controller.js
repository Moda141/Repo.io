sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains"
], function (BaseController, JSONModel, api, Domains) {
	"use strict";
	var PAGE = 50;
	/* Golden records of one domain (J2), from GET /api/v1/goldenRecords/{domain}. Nothing here is sample data: an
	   empty lakehouse shows an empty table that says how records arrive. */
	return BaseController.extend("repoio.console.controller.GoldenRecords", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ items: [], kpis: [] }), "gl");
			var R = this.router();
			R.getRoute("goldenEntity").attachPatternMatched(this._matched, this);
			R.getRoute("goldenRecords").attachPatternMatched(this._matched, this);
		},
		_m: function () { return this.getView().getModel("gl"); },
		_matched: function (oEvent) {
			var a = oEvent.getParameter("arguments"), d = api.domainOfRoute(a.domain || a.repo), m = this._m(), q = (a["?query"] || {});
			this._domain = d;
			m.setData({ domain: d, title: this.text("nav." + Domains.navKey(d)), icon: Domains.icon(d), q: q.q || "", status: q.status || "",
				items: [], kpis: [], busy: true, error: "", offset: 0, hasMore: false, total: 0,
				nameLabel: this.text("p.f." + Domains.nameField(d)), col1Label: this.text("p.f." + Domains.leaf(Domains.listColumns(d)[0])),
				col2Label: this.text("p.f." + Domains.leaf(Domains.listColumns(d)[1])), noData: this.text("p.gr.noData." + (d === "customer" ? "customer" : "excel")),
				countText: "" });
			this._load(false);
			this._stats();
		},
		onRefresh: function () { this._load(false); this._stats(); },
		onSearch: function () { this._load(false); },
		onMore: function () { this._load(true); },
		_stats: function () {
			var that = this, m = this._m();
			api.get("api/v1/goldenRecords/" + this._domain + "/stats").then(function (s) {
				m.setProperty("/kpis", [
					{ label: that.text("p.gr.k.total"), value: that.fmt.num(s.total), state: "None" },
					{ label: that.text("p.gr.k.active"), value: that.fmt.num(s.active), state: "Success" },
					{ label: that.text("p.gr.k.quality"), value: s.avgQuality === null ? "—" : that.fmt.num(Math.round(s.avgQuality * 100)) + "%",
						state: s.avgQuality === null ? "None" : s.avgQuality >= 0.8 ? "Success" : s.avgQuality >= 0.6 ? "Warning" : "Error" },
					{ label: that.text("p.gr.k.openPairs"), value: that.fmt.num(s.openPairs), state: s.openPairs ? "Warning" : "None" },
					{ label: that.text("p.gr.k.quarantined"), value: that.fmt.num(s.quarantined), state: s.quarantined ? "Error" : "None" }
				]);
			}).catch(function () { m.setProperty("/kpis", []); });
		},
		_load: function (bMore) {
			var that = this, m = this._m(), d = this._domain, off = bMore ? m.getProperty("/offset") + PAGE : 0;
			m.setProperty("/busy", true);
			api.get("api/v1/goldenRecords/" + d, { q: m.getProperty("/q"), status: m.getProperty("/status"), offset: off, limit: PAGE }).then(function (r) {
				var rows = (r.items || []).map(function (x) { return that._row(x); });
				m.setProperty("/items", bMore ? m.getProperty("/items").concat(rows) : rows);
				m.setProperty("/offset", off);
				m.setProperty("/total", r.total);
				m.setProperty("/hasMore", off + rows.length < r.total);
				m.setProperty("/countText", that.text("p.gr.count", [that.fmt.num(r.total)]));
				m.setProperty("/error", "");
			}).catch(function (e) {
				m.setProperty("/items", []);
				m.setProperty("/countText", "");
				m.setProperty("/error", e.code === "golden_store_unavailable" ? that.text("p.gr.noStore") : api.message(e, that.lang() === "ar"));
			}).finally(function () { m.setProperty("/busy", false); });
		},
		_row: function (x) {
			var d = this._domain, cols = Domains.listColumns(d), name = Domains.nameField(d), q = x.qualityScore;
			return { masterId: x.masterId, name: x[name], nameEn: x[name + "En"] || "", col1: Domains.value(x, cols[0]), col2: Domains.value(x, cols[1]),
				quality: q === null || q === undefined ? "—" : Math.round(q * 100), qualityState: q >= 0.8 ? "Success" : q >= 0.6 ? "Warning" : "Error",
				sourceCount: (x.sourceKeys || []).length, status: x.status, statusText: this.text("p.gr." + (x.status === "Active" ? "active" : "deactivated")),
				changedAt: (x.changedAt || "").replace("T", " ").slice(0, 16) };
		},
		onOpen: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("gl").getProperty("masterId");
			this.router().navTo("goldenRecord", { repo: this._domain + "s", id: id });
		},
		onCreate: function () { this.router().navTo("newRequest", { id: this._domain, "?query": { type: "Create" } }); }
	});
});
