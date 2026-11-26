sap.ui.define([
	"repoio/proto/controller/BaseController",
	"repoio/proto/util/templates",
	"repoio/proto/util/requests",
	"sap/ui/model/json/JSONModel"
], function (BaseController, Tpl, Req, JSONModel) {
	"use strict";

	var DIMS = ["domains", "types", "status", "sla", "systems", "requesters"],
		EMPTY = function () { return { domains: [], types: [], status: [], sla: [], systems: [], requesters: [] }; },
		SLA = { onTrack: ["Success", "sap-icon://time-entry-request"], dueSoon: ["Warning", "sap-icon://alarm"], overdue: ["Error", "sap-icon://alert"], none: ["None", ""] },
		TABS = ["all", "forMe", "mine", "attention", "applying", "closed"];

	/* Open change requests (J4). In the product the change request API returns the requests of the caller's granted domains,
	   with each request's workflow step, holder and SLA computed by the workflow service; the page shows them. */
	return BaseController.extend("repoio.proto.controller.OpenRequests", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ tab: "all", q: "", f: EMPTY(), sort: "sla", rows: [], opts: {}, active: 0 }), "or");
			this.router().getRoute("openRequests").attachPatternMatched(this._onMatched, this);
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_D: function () { return this.getOwnerComponent().getModel("requests").getData(); },
		_onMatched: function (oEvent) {
			var that = this, q = ((oEvent.getParameter("arguments") || {})["?query"]) || {}, C = this.getOwnerComponent();
			Promise.all([C.getModel("templates").dataLoaded(), C.getModel("workflows").dataLoaded(), C.getModel("requests").dataLoaded(), this.data().dataLoaded(), C.bundleReady]).then(function () {
				if (q.tab && TABS.indexOf(q.tab) >= 0) { that.getView().getModel("or").setProperty("/tab", q.tab); }
				that._apply();
			});
		},
		_domain: function (id) { return (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0]; },
		_sysName: function (k) { return (this._T().systemNames || {})[k] || k; },
		/* One request, with everything the list and the filters look at */
		_view: function (r) {
			var T = this._T(), D = this._D(), ar = this.lang() === "ar", t = Req.template(T, r.template) || {},
				wf = (T.workflows || []).filter(function (w) { return w.id === r.workflow; })[0] || { id: r.workflow, writeback: "" },
				steps = Req.steps(D, t, wf), s = steps[r.step] || {}, h = Req.holder(r, steps), sla = Req.sla(r, steps, D.now), me = T.me;
			return { r: r, t: t, wf: wf, steps: steps, step: s, holder: h, sla: sla,
				forMe: h.person === me && ["inApproval", "conflict", "failed"].indexOf(r.status) >= 0 && !(r.requester === me && r.status === "inApproval"),
				mine: r.requester === me, attention: Req.attention(r, sla), sod: h.person === me && r.requester === me && r.status === "inApproval",
				target: t.target || wf.writeback, ar: ar };
		},
		_stepText: function (v) {
			var s = v.step, r = v.r, ar = v.ar;
			switch (r.status) {
				case "sentBack": return this.text("or.step.sentBack");
				case "applying": return s.kind === "writeback" ? this.text("or.step.writing", [this._sysName(s.system)]) : this.text("cr.step.apply");
				case "waiting": return this.text("or.step.waiting", [this._sysName(s.system)]);
				case "conflict": return this.text("or.step.conflict", [this._sysName(s.system)]);
				case "failed": return this.text("or.step.failed", [this._sysName(s.system)]);
				case "inApproval": return s.kind ? (ar ? s.ar : s.en) + " · " + this.text("or.stepOf", [r.step + 1, v.steps.length]) : "";
				default: return r.closed ? this.text("or.closedAt", [r.closed]) : "";
			}
		},
		_slaText: function (v) {
			var T = this.text.bind(this), sla = v.sla;
			if (sla.state === "none") { return v.r.status === "waiting" ? this.text("or.sla.paused") : Req.isOpen(v.r) ? this.text("or.sla.system") : ""; }
			return sla.state === "overdue" ? this.text("or.sla.over", [Req.dur(-sla.left, T)]) : this.text("or.sla.left", [Req.dur(sla.left, T)]);
		},
		_match: function (v, except, noTab) {
			var m = this.getView().getModel("or"), f = m.getProperty("/f"), tab = m.getProperty("/tab"), q = (m.getProperty("/q") || "").trim().toLowerCase(), r = v.r;
			if (!noTab) {
				if (tab === "closed") { if (Req.isOpen(r)) { return false; } }
				else if (!Req.isOpen(r)) { return false; }
				if (tab === "forMe" && !v.forMe) { return false; }
				if (tab === "mine" && !v.mine) { return false; }
				if (tab === "attention" && !v.attention) { return false; }
				if (tab === "applying" && ["applying", "waiting"].indexOf(r.status) < 0) { return false; }
			}
			if (q && [r.id, r.name, r.nameEn, r.record, r.template, v.t.en, v.t.ar].join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			var keys = { domains: v.t.domain, types: v.t.type, status: r.status, sla: v.sla.state, systems: v.target, requesters: r.requester };
			return DIMS.every(function (d) { return d === except || !f[d].length || f[d].indexOf(keys[d]) > -1; });
		},
		_apply: function () {
			var that = this, T = this._T(), D = this._D(), m = this.getView().getModel("or"), ar = this.lang() === "ar", f = m.getProperty("/f"),
				num = function (n) { return n.toLocaleString(ar ? "ar-EG" : "en-US"); };
			// What the change request API returns for this user: the requests of the granted domains
			var all = D.requests.filter(function (r) { var t = Req.template(T, r.template); return t && T.grants.indexOf(t.domain) >= 0; }).map(function (r) { return that._view(r); });
			this._all = all;
			var open = all.filter(function (v) { return Req.isOpen(v.r); }), base = all.filter(function (v) { return that._match(v, null, true); }),
				count = function (tab) {
					return base.filter(function (v) {
						if (tab === "closed") { return !Req.isOpen(v.r); }
						if (!Req.isOpen(v.r)) { return false; }
						return tab === "all" || (tab === "forMe" && v.forMe) || (tab === "mine" && v.mine) || (tab === "attention" && v.attention) || (tab === "applying" && ["applying", "waiting"].indexOf(v.r.status) >= 0);
					}).length;
				};
			var tabs = {}; TABS.forEach(function (k) { tabs[k] = that.text("or.tab." + k, [count(k)]); });
			m.setProperty("/tabs", tabs);
			m.setProperty("/tabHint", this.text("or.tabHint." + m.getProperty("/tab")));
			var over = open.filter(function (v) { return v.sla.state === "overdue"; }).length,
				wb = open.filter(function (v) { return ["conflict", "failed", "waiting"].indexOf(v.r.status) >= 0; }).length,
				forMe = open.filter(function (v) { return v.forMe; }).length;
			m.setProperty("/kpis", [
				{ tab: "all", label: this.text("or.k.open"), value: num(open.length), state: "None", sub: this.text("or.k.openSub", [T.grants.length]) },
				{ tab: "forMe", label: this.text("or.k.forMe"), value: num(forMe), state: forMe ? "Information" : "None", sub: this.text("or.k.forMeSub") },
				{ tab: "attention", label: this.text("or.k.overdue"), value: num(over), state: over ? "Error" : "Success", sub: this.text("or.k.overdueSub") },
				{ tab: "applying", label: this.text("or.k.wb"), value: num(wb), state: wb ? "Warning" : "Success", sub: this.text("or.k.wbSub") }
			]);
			m.setProperty("/summary", this.text("or.summary", [open.length, forMe, over]));
			var people = {}, sys = {};
			all.forEach(function (v) { people[v.r.requester] = that.personLabel(v.r.requester); if (v.target) { sys[v.target] = that._sysName(v.target); } });
			m.setProperty("/opts", {
				domains: T.grants.map(function (g) { var d = that._domain(g); return { key: g, text: d ? that.domainName(d) : g }; }),
				types: T.types.map(function (x) { return { key: x.key, text: that.text("ts.type." + x.key) }; }),
				status: Object.keys(Req.STATUS).filter(function (k) { return k !== "wbCancelled" || all.some(function (v) { return v.r.status === k; }); }).map(function (k) { return { key: k, text: that.text("cr.st." + k) }; }),
				sla: ["onTrack", "dueSoon", "overdue"].map(function (k) { return { key: k, text: that.text("or.slaState." + k) }; }),
				systems: Object.keys(sys).map(function (k) { return { key: k, text: sys[k] }; }),
				requesters: Object.keys(people).map(function (k) { return { key: k, text: people[k] }; })
			});
			var n = DIMS.reduce(function (a, d) { return a + f[d].length; }, 0);
			m.setProperty("/active", n);
			m.setProperty("/clearText", this.text("md.clear", [n]));
			var sort = m.getProperty("/sort"), rank = { overdue: 0, dueSoon: 1, onTrack: 2, none: 3 };
			var rows = all.filter(function (v) { return that._match(v); });
			rows.sort(function (a, b) {
				if (sort === "newest") { return a.r.submitted < b.r.submitted ? 1 : -1; }
				if (sort === "oldest") { return a.r.submitted > b.r.submitted ? 1 : -1; }
				var x = (a.attention ? 0 : 1) - (b.attention ? 0 : 1);
				if (x) { return x; }
				x = rank[a.sla.state] - rank[b.sla.state];
				return x || ((a.sla.left || 0) - (b.sla.left || 0));
			});
			m.setProperty("/rows", rows.map(function (v) {
				var r = v.r, st = Req.STATUS[r.status], d = that._domain(v.t.domain), type = T.types.filter(function (x) { return x.key === v.t.type; })[0] || {}, ss = SLA[v.sla.state];
				return {
					id: r.id, name: ar ? r.name : (r.nameEn || r.name), recordText: r.record || "", high: r.priority === "high",
					tplText: ar ? v.t.ar : v.t.en, typeIcon: type.icon, whereText: (d ? that.domainName(d) : v.t.domain) + (v.target ? " · " + that._sysName(v.target) : ""),
					statusText: that.text("cr.st." + r.status), statusState: st[0], statusIcon: st[1], stepText: that._stepText(v),
					holder: v.holder.person || "", holderSub: v.holder.delegated ? that.text("or.slaOwner", [that.personLabel(v.holder.slaOwner)]) : v.holder.kind === "system" && Req.isOpen(r) ? that.text("or.withSystem") : "",
					sodText: v.sod ? that.text("or.sod") : "",
					slaText: that._slaText(v), slaState: ss[0], slaIcon: ss[1], slaSub: v.sla.due ? that.text("or.due", [v.sla.due]) : "",
					submitted: r.submitted, requester: r.requester,
					highlight: r.status === "conflict" || r.status === "failed" || v.sla.state === "overdue" ? "Error" : v.sla.state === "dueSoon" || r.status === "waiting" || r.status === "sentBack" ? "Warning" : v.forMe ? "Information" : "None"
				};
			}));
			m.setProperty("/title", this.text("or.count", [rows.length]));
			m.setProperty("/noData", this.text("or.none." + m.getProperty("/tab")));
		},
		onTab: function () { this._apply(); },
		onFilter: function () { this._apply(); },
		onKpi: function (oEvent) { this.getView().getModel("or").setProperty("/tab", oEvent.getSource().getParent().data("tab")); this._apply(); },
		onClear: function () { this.getView().getModel("or").setProperty("/f", EMPTY()); this._apply(); },
		onOpen: function (oEvent) { this.router().navTo("request", { id: oEvent.getSource().getBindingContext("or").getProperty("id") }); },
		onNew: function () { this.router().navTo("catalog"); }
	});
});
