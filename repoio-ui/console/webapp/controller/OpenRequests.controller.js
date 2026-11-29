sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains",
	"repoio/console/util/requests"
], function (BaseController, JSONModel, api, Domains, Req) {
	"use strict";
	return BaseController.extend("repoio.console.controller.OpenRequests", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ all: [], shown: [], domains: [], states: [] }), "or");
			this.router().getRoute("openRequests").attachPatternMatched(this._matched, this);
		},
		_m: function () { return this.getView().getModel("or"); },
		_matched: function (oEvent) {
			var q = oEvent.getParameter("arguments")["?query"] || {}, that = this, m = this._m();
			m.setProperty("/domains", [{ key: "", text: this.text("p.all") }].concat(api.DOMAINS.map(function (d) { return { key: d, text: that.text("nav." + Domains.navKey(d)) }; })));
			m.setProperty("/states", [{ key: "", text: this.text("p.all") }].concat(Req.STATES.map(function (s) { return { key: s, text: that.text("p.crState." + s.replace(" ", "")) }; })));
			m.setProperty("/tab", q.tab || m.getProperty("/tab") || "all");
			if (q.state !== undefined) { m.setProperty("/state", q.state); }
			this.onRefresh();
		},
		onRefresh: function () {
			var that = this, m = this._m(), tab = m.getProperty("/tab");
			m.setProperty("/busy", true);
			api.get("api/v1/changeRequests", { domain: m.getProperty("/domain"), state: m.getProperty("/state"), mine: tab === "mine" || undefined,
				waitingForMe: tab === "waiting" || undefined }).then(function (list) {
				m.setProperty("/all", (list || []).map(function (cr) { return Req.row(that, cr); }));
				m.setProperty("/error", "");
				that.onFilter();
			}).catch(function (e) { m.setProperty("/all", []); m.setProperty("/shown", []); m.setProperty("/error", api.message(e, that.lang() === "ar")); })
				.finally(function () { m.setProperty("/busy", false); });
		},
		onFilter: function () {
			var m = this._m(), q = (m.getProperty("/q") || "").trim().toLowerCase(), all = m.getProperty("/all") || [];
			var shown = !q ? all : all.filter(function (r) {
				return [r.crNumber, r.subject, r.masterId, r.requesterName].join(" ").toLowerCase().indexOf(q) > -1;
			});
			m.setProperty("/shown", shown);
			m.setProperty("/summary", this.text("p.or.summary", [shown.length]));
		},
		onOpen: function (oEvent) { this.router().navTo("request", { id: oEvent.getSource().getBindingContext("or").getProperty("id") }); },
		onNew: function () { this.router().navTo("catalog", {}); }
	});
});
