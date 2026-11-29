sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains"
], function (BaseController, JSONModel, api, Domains) {
	"use strict";
	return BaseController.extend("repoio.console.controller.Home", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ domains: [], uploads: [] }), "hm");
			this.router().getRoute("home").attachPatternMatched(this.onRefresh, this);
			// The session may arrive after the first route match: refresh once the user is known
			this.getOwnerComponent().getModel("view").bindProperty("/me").attachChange(this.onRefresh, this);
		},
		_m: function () { return this.getView().getModel("hm"); },
		onRefresh: function () {
			var that = this, m = this._m(), me = this.getOwnerComponent().getModel("view").getProperty("/me");
			if (!me || !me.user) { return; }
			var roles = me.roles || [], name = me.user.displayName || me.user.username;
			m.setProperty("/welcome", this.text("p.home.welcome", [name]));
			m.setProperty("/canUpload", roles.indexOf("STEWARD") > -1 || roles.indexOf("ADMIN") > -1);
			m.setProperty("/busy", true);
			var reqs = [
				api.get("api/v1/changeRequests", { waitingForMe: true }).catch(function () { return []; }),
				api.get("api/v1/changeRequests", { mine: true }).catch(function () { return []; })
			];
			var stats = api.DOMAINS.map(function (d) { return api.get("api/v1/goldenRecords/" + d + "/stats").catch(function (e) { return { error: e }; }); });
			Promise.all(reqs.concat(stats)).then(function (r) {
				m.setProperty("/waiting", (r[0] || []).length);
				m.setProperty("/mine", (r[1] || []).filter(function (c) { return ["Draft", "Submitted", "In approval", "Approved"].indexOf(c.state) > -1; }).length);
				var q = 0, pairs = 0, noStore = false;
				m.setProperty("/domains", api.DOMAINS.map(function (d, i) {
					var s = r[2 + i] || {};
					if (s.error) { noStore = noStore || s.error.code === "golden_store_unavailable"; s = {}; }
					q += s.quarantined || 0; pairs += s.openPairs || 0;
					var avg = s.avgQuality;
					return { domain: d, title: that.text("nav." + Domains.navKey(d)), icon: Domains.icon(d), total: that.fmt.num(s.total || 0),
						active: that.fmt.num(s.active || 0), raw: that.fmt.num(s.rawRecords || 0),
						quality: avg === null || avg === undefined ? "—" : Math.round(avg * 100), qualityUnit: avg === null || avg === undefined ? "" : "%",
						qualityState: avg >= 0.8 ? "Success" : avg >= 0.6 ? "Warning" : avg ? "Error" : "None",
						lastChange: s.lastChange ? String(s.lastChange).slice(0, 16) : "—" };
				}));
				m.setProperty("/quarantined", q);
				m.setProperty("/openPairs", pairs);
				m.setProperty("/storeNote", noStore ? that.text("p.gr.noStore") : "");
			}).finally(function () { m.setProperty("/busy", false); });
			if (m.getProperty("/canUpload")) {
				api.get("ingest/v1/batches").then(function (list) {
					m.setProperty("/uploads", (list || []).slice(0, 5).map(function (b) {
						return { file: b.file_name || b.channel, at: (b.submitted_at || "").replace("T", " ").slice(0, 16),
							desc: that.text("nav." + Domains.navKey(b.domain)) + " · " + that.text("p.jobs.result", [b.total_rows, b.accepted_rows, b.rejected_rows]) };
					}));
				}).catch(function () { m.setProperty("/uploads", []); });
			}
		},
		onNew: function () { this.router().navTo("catalog", {}); },
		onWaiting: function () { this.router().navTo("openRequests", { "?query": { tab: "waiting" } }); },
		onMine: function () { this.router().navTo("openRequests", { "?query": { tab: "mine" } }); },
		onJobs: function () { this.router().navTo("jobs", {}); },
		onDomain: function (oEvent) { this.router().navTo("goldenEntity", { domain: oEvent.getSource().getBindingContext("hm").getProperty("domain") + "s" }); }
	});
});
