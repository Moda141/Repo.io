sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/people",
	"sap/ui/core/Fragment",
	"sap/ui/model/Filter",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/Menu",
	"sap/m/MenuItem",
	"repoio/console/util/semantic",
	"repoio/console/util/views"
], function (BaseController, People, Fragment, Filter, MessageToast, MessageBox, Menu, MenuItem, Sem, Views) {
	"use strict";

	var TODAY = "2026-11-12", ME = "", SOON_DAYS = 14,
		KIND = { rest: ["REST", "sap-icon://chain-link"], graphql: ["GraphQL", "sap-icon://overview-chart"], sql: ["SQL", "sap-icon://syntax"], mcp: ["MCP", "sap-icon://da"] },
		TOK = Sem.GROUPS.lifecycle,
		METHOD = { GET: Sem.category("method", "GET"), POST: Sem.category("method", "POST"), QUERY: Sem.category("method", "QUERY"), SQL: Sem.category("method", "SQL"), TOOL: Sem.category("method", "TOOL") };

	var days = function (a, b) { return Math.round((new Date(b) - new Date(a)) / 864e5); };

	/* API management (J16): the inbound side of the Integration hub. Admin-only.
	   Lists come from the admin API in the product; token values and signing secrets never leave the secret store. */
	return BaseController.extend("repoio.console.controller.ApiManagement", {
		onInit: function () {
			// the signed-in user, never a sample name
			sap.ui.require(["repoio/console/util/directory"], function (Directory) { Directory.me().then(function (u) { ME = u; }); });
			this.viewModel().setProperty("/api", { tab: this.store("repoio-api-tab") || "catalog", kind: "all", tq: "", tstate: "all", n: {}, mcp: {},
				f: { cq: "", cdom: "", cst: "all", otype: "all", scope: "all", wq: "", wev: "", wst: "all", mq: "", mkind: "all", uk: "all", near: false, lq: "", lc: "", lk: "all", lr: "all" }, lpage: 1, lsize: 10 });
			this.router().getRoute("apiManagement").attachPatternMatched(this._onMatched, this);
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "apiManagement", button: "apiViews", routes: ["apiManagement", "apiReference"], paths: ["/api/f", "/api/tq"], after: function () { this._catalog(); this._webhooks(); } });
		},

		_onMatched: function () {
			this._vw.enter();
			var that = this, oM = this.getOwnerComponent().getModel("api"), sTab = this.store("repoio-api-tab");
			if (sTab) { this.viewModel().setProperty("/api/tab", sTab); }
			Promise.all([oM.dataLoaded(), this.data().dataLoaded()]).then(function () {
				that._d = oM.getData();
				if (!that._mcp0) { that._mcp0 = JSON.stringify(that._d.mcp.tools); }
				that._refresh();
			});
		},

		_refresh: function () { this._catalog(); this._tokens(); this._apps(); this._webhooks(); this._mcp(); this._usage(); this._lists(); },

		_t: function (o) { return this.lang() === "ar" ? o.ar : o.en; },
		_dom: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return d ? this.domainName(d) : this.text("api.allDomains");
		},
		_person: function (name) { var p = People.get(name); return p ? (this.lang() === "ar" ? name : p.en) : name; },
		_app: function (id) { return (this._d.apps || []).filter(function (a) { return a.id === id; })[0]; },
		_owner: function (id, type) { if (type === "app") { var a = this._app(id); return a ? a.name : id; } return this._person(id); },
		_scopes: function (a) { var that = this; return a.map(function (s) { return that.text("api.scopeShort." + s); }).join(" · "); },

		/* 1. Catalog */
		_catalog: function () {
			var that = this, vm = this.viewModel(), k = vm.getProperty("/api/kind"), f = vm.getProperty("/api/f"), q = (f.cq || "").toLowerCase();
			var rows = this._d.apis.filter(function (a) {
				return (k === "all" || a.kind === k) && (!f.cdom || a.domain === f.cdom || !a.domain) && (f.cst === "all" || a.status === f.cst) &&
					(!q || [a.en, a.ar, a.base, a.version].join(" ").toLowerCase().indexOf(q) > -1);
			}).map(function (a) {
				var dep = a.status === "deprecated";
				return Object.assign({}, a, {
					title: that._t(a), kindText: KIND[a.kind][0], icon: KIND[a.kind][1], domainText: a.domain ? that._dom(a.domain) : that.text("api.allDomains"),
					statusText: dep ? that.text("api.st.deprecatedUntil", [a.sunset]) : that.text("ref.planned", [a.milestone]),
					statusState: dep ? "Warning" : "Information", statusIcon: dep ? "sap-icon://past" : "sap-icon://pending"
				});
			});
			vm.setProperty("/api/apis", rows);
			vm.setProperty("/api/catTitle", this.text("api.catalog.titleN", [rows.length]));
			this.viewModel().setProperty("/api/n/catalog", this._d.apis.length);
			this.viewModel().setProperty("/api/allText", this.text("api.all", [this._d.apis.length]));
		},
		onKind: function () { this._catalog(); },
		onFilter: function () { this._catalog(); this._webhooks(); },

		/* 2. Tokens */
		_tokState: function (t) {
			if (t.status !== "active") { return t.status; }
			if (days(TODAY, t.expires) < 0) { return "expired"; }
			return days(TODAY, t.expires) <= SOON_DAYS ? "expiring" : "active";
		},
		_tokens: function () {
			var that = this, vm = this.viewModel(), q = (vm.getProperty("/api/tq") || "").toLowerCase(), f = vm.getProperty("/api/tstate"), ff = vm.getProperty("/api/f");
			var rows = this._d.tokens.map(function (t) {
				var st = that._tokState(t), left = days(TODAY, t.expires);
				return Object.assign({}, t, {
					st: st, ownerText: that._owner(t.owner, t.ownerType), scopeText: that._scopes(t.scopes),
					createdText: that.text("api.tok.created", [t.created, that._person(t.createdBy)]), createdShort: t.created,
					statusText: st === "expiring" ? that.text("api.st.expiresIn", [left]) : that.text("api.st." + st),
					statusState: TOK[st][0], statusIcon: TOK[st][1], highlight: st === "expiring" ? "Warning" : "None",
					canRevoke: st === "active" || st === "expiring"
				});
			}).filter(function (r) {
				if (f !== "all" && r.st !== f) { return false; }
				if (ff.otype !== "all" && r.ownerType !== ff.otype) { return false; }
				if (ff.scope !== "all" && r.scopes.indexOf(ff.scope) < 0) { return false; }
				var pp = People.get(r.owner);
				return !q || [r.name, r.ownerText, r.owner, pp ? pp.email : "", r.hint].join(" ").toLowerCase().indexOf(q) > -1;
			});
			vm.setProperty("/api/tokens", rows);
			vm.setProperty("/api/tokTitle", this.text("api.tok.titleN", [rows.length]));
			vm.setProperty("/api/n/tokens", this._d.tokens.length);
		},
		onTokSearch: function () { this._tokens(); },
		onRevoke: function (oEvent) {
			var that = this, r = oEvent.getSource().getBindingContext("view").getObject(),
				t = this._d.tokens.filter(function (x) { return x.id === r.id; })[0];
			MessageBox.warning(this.text("api.tok.revokeConfirm", [t.name, r.ownerText]), {
				actions: [this.text("api.a.revoke"), MessageBox.Action.CANCEL], emphasizedAction: this.text("api.a.revoke"),
				onClose: function (a) {
					if (a !== that.text("api.a.revoke")) { return; }
					t.status = "revoked";
					that._tokens();
					MessageToast.show(that.text("api.t.revoked", [t.name]));
				}
			});
		},

		_apps: function () {
			var that = this;
			this.viewModel().setProperty("/api/apps", this._d.apps.map(function (a) {
				var p = a.status === "pending";
				return Object.assign({}, a, {
					grantText: a.roles.join(", ") + " — " + a.domains.map(function (d) { return that._dom(d); }).join("، "),
					approvedText: p ? that.text("api.app.awaiting") : a.approved,
					statusText: that.text(p ? "api.st.pending" : "api.st.active"), statusState: p ? "Warning" : "Success",
					statusIcon: p ? "sap-icon://pending" : "sap-icon://status-positive"
				});
			}));
		},
		/* An app owner has no person card; its avatar shows the app name. */
		onOwnerApp: function (oEvent) {
			MessageToast.show(oEvent.getSource().getTooltip());
		},
		onApproveApp: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("view").getProperty("id"), a = this._app(id);
			a.status = "active"; a.approvedBy = ME; a.approved = TODAY;
			this._apps(); this._lists();
			MessageToast.show(this.text("api.t.appApproved", [a.name]));
		},

		/* 3. Webhooks */
		_webhooks: function () {
			var that = this, vm = this.viewModel(), f = vm.getProperty("/api/f"), q = (f.wq || "").toLowerCase();
			var rows = this._d.webhooks.filter(function (w) {
				return (f.wst === "all" || w.status === f.wst) && (!f.wev || w.events.indexOf(f.wev) > -1) &&
					(!q || [w.name, w.url, w.owner, that._person(w.owner), (People.get(w.owner) || {}).email].join(" ").toLowerCase().indexOf(q) > -1);
			}).map(function (w) {
				var ok = w.lastCode >= 200 && w.lastCode < 300, paused = w.status === "paused";
				return Object.assign({}, w, {
					domainText: that._dom(w.domain), ownerText: that._person(w.owner), eventText: w.events.join(", "),
					lastText: w.last ? w.last.slice(5) + " · " + w.lastCode : that.text("api.wh.never"), lastState: !w.last ? "None" : ok ? "Success" : "Error",
					rateText: w.rate.toFixed(1) + "%",
					statusText: that.text(paused ? "api.st.paused" : "api.st.active"), statusState: paused ? "Error" : "Success",
					statusIcon: paused ? "sap-icon://media-pause" : "sap-icon://status-positive", highlight: paused ? "Error" : "None"
				});
			});
			vm.setProperty("/api/webhooks", rows);
			vm.setProperty("/api/whTitle", this.text("api.wh.titleN", [rows.length]));
			this.viewModel().setProperty("/api/n/webhooks", this._d.webhooks.length);
		},
		_wh: function (oEvent) { var id = oEvent.getSource().getBindingContext("view").getProperty("id"); return this._d.webhooks.filter(function (w) { return w.id === id; })[0]; },
		onTestWebhook: function (oEvent) {
			var w = this._wh(oEvent), ok = w.status !== "paused" && w.rate > 80, code = ok ? 200 : 500;
			w.deliveries.unshift({ at: TODAY + " 13:10", event: w.events[0] + " (test)", code: code, attempts: 1, ms: ok ? 131 : 0 });
			MessageToast.show(this.text(ok ? "api.t.testOk" : "api.t.testFail", [w.name, code]));
		},
		onToggleWebhook: function (oEvent) {
			var w = this._wh(oEvent);
			w.status = w.status === "paused" ? "active" : "paused";
			this._webhooks();
			MessageToast.show(this.text(w.status === "paused" ? "api.t.paused" : "api.t.resumed", [w.name]));
		},
		onWebhookLog: function (oEvent) {
			var that = this, w = this._wh(oEvent);
			this.viewModel().setProperty("/api/log", { title: this.text("api.log.title", [w.name]), rows: w.deliveries.map(function (d) {
				var ok = d.code >= 200 && d.code < 300;
				return Object.assign({}, d, { state: ok ? "Success" : "Error", msText: ok ? d.ms + " ms" : that.text("common.none") });
			}) });
			this._open("apiLogDlg");
		},

		/* 4. MCP exposure */
		_mcp: function () {
			var that = this, m = this._d.mcp, vm = this.viewModel();
			vm.setProperty("/api/mcp/rows", m.tools.map(function (t) { return { id: t.id, write: t.write, show: true, desc: that.text("api.tool." + t.id), grants: Object.assign({}, t.grants) }; }));
			this.onMcpFilter();
			vm.setProperty("/api/mcp/sessions", m.sessions);
			vm.setProperty("/api/mcp/versionText", this.text("api.mcp.version", [m.version, m.changed, this._person(m.changedBy)]));
			vm.setProperty("/api/mcp/dirty", false);
		},
		onMcpChange: function () {
			var rows = this.viewModel().getProperty("/api/mcp/rows"), cur = this._d.mcp.tools;
			this.viewModel().setProperty("/api/mcp/dirty", rows.some(function (r, i) { return JSON.stringify(r.grants) !== JSON.stringify(cur[i].grants); }));
		},
		onMcpReset: function () { this._mcp(); },
		onMcpFilter: function () {
			var vm = this.viewModel(), f = vm.getProperty("/api/f"), q = (f.mq || "").toLowerCase();
			(vm.getProperty("/api/mcp/rows") || []).forEach(function (r) {
				r.show = (f.mkind === "all" || (f.mkind === "write") === r.write) && (!q || (r.id + " " + r.desc).toLowerCase().indexOf(q) > -1);
			});
			// only the tools list is told about the new flags (refresh(true) re-rendered every list on every page)
			vm.setProperty("/api/mcp/rows", (vm.getProperty("/api/mcp/rows") || []).slice());
			var b = this.byId("mcpTable").getBinding("rows");
			if (b) { b.filter(new Filter("show", "EQ", true)); }
		},
		onMcpSave: function () {
			var m = this._d.mcp, rows = this.viewModel().getProperty("/api/mcp/rows");
			m.tools.forEach(function (t, i) { t.grants = Object.assign({}, rows[i].grants); });
			m.version++; m.changed = TODAY; m.changedBy = ME;
			this._mcp();
			MessageToast.show(this.text("api.t.mcpSaved", [m.version]));
		},

		/* 5. Usage and limits */
		_usage: function () {
			var that = this, u = this._d.usage, c = this.colors, rtl = this.isRtl(), pal = [c.brand, c.pos, c.crit, c.info];
			var rows = u.clients.map(function (x) {
				var app = that._app(x.id), total = x.calls.reduce(function (a, b) { return a + b; }, 0), pct = Math.round(x.today / x.limit * 100);
				return {
					id: x.id, isApp: !!app, clientText: app ? app.name : that._person(x.id), totalText: total.toLocaleString("en-US"),
					errText: x.errors.toFixed(1) + "%", errState: x.errors >= 2 ? "Warning" : "None", p95Text: x.p95 + " ms",
					pct: pct, quotaText: x.today.toLocaleString("en-US") + " / " + x.limit.toLocaleString("en-US"),
					quotaState: pct >= 80 ? "Warning" : "Success", quotaHint: pct >= 80 ? that.text("api.use.near", [pct]) : "", highlight: pct >= 80 ? "Warning" : "None"
				};
			});
			this._usageRows = rows;
			this.onUsageFilter();
			this.viewModel().setProperty("/api/clientFilter", [{ key: "", text: this.text("api.f.allClients") }].concat(rows.map(function (r) { return { key: r.id, text: r.clientText }; })));
			this._calls(true);
			this.byId("apiChart").setOption({
				animation: false, color: pal,
				grid: { left: rtl ? 12 : 44, right: rtl ? 44 : 12, top: 30, bottom: 22 },
				legend: { top: 0, itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11, color: c.label } },
				tooltip: { trigger: "axis" },
				xAxis: { type: "category", inverse: rtl, data: u.days, axisTick: { show: false }, axisLabel: { fontSize: 10, color: c.label }, axisLine: { lineStyle: { color: c.grid } } },
				yAxis: { type: "value", position: rtl ? "right" : "left", splitLine: { lineStyle: { color: c.grid } }, axisLabel: { fontSize: 10, color: c.label } },
				series: u.clients.map(function (x, i) { return { name: rows[i].clientText, type: "line", smooth: false, symbolSize: 5, data: x.calls }; })
			});
		},

		onUsageFilter: function () {
			var vm = this.viewModel(), f = vm.getProperty("/api/f");
			vm.setProperty("/api/usage", (this._usageRows || []).filter(function (r) {
				return (f.uk === "all" || (f.uk === "app") === r.isApp) && (!f.near || r.pct >= 80);
			}));
		},

		/* Call log: metadata of each call (who, what, result, timing), never payloads. */
		_result: function (code) { return code < 300 ? "ok" : code === 403 || code === 401 ? "denied" : code === 429 ? "limited" : "error"; },
		_calls: function (bReset) {
			var that = this, vm = this.viewModel(), f = vm.getProperty("/api/f"), q = (f.lq || "").toLowerCase(),
				RES = Sem.GROUPS.outcome;
			var rows = (this._d.usage.log || []).filter(function (c) {
				return (!f.lc || c.client === f.lc) && (f.lk === "all" || c.kind === f.lk) && (f.lr === "all" || that._result(c.code) === f.lr) &&
					(!q || [c.p, c.req, c.token, c.code].join(" ").toLowerCase().indexOf(q) > -1);
			}).map(function (c) {
				var r = that._result(c.code), app = that._app(c.client);
				return Object.assign({}, c, {
					isApp: !!app, clientText: app ? app.name : that._person(c.client), kindText: KIND[c.kind][0], mState: METHOD[c.m] || "None",
					codeText: c.code + " · " + that.text("api.log." + r), codeState: RES[r][0], codeIcon: RES[r][1],
					note: r === "ok" ? "" : that.text("api.log.note." + c.code), highlight: r === "ok" ? "None" : RES[r][0],
					msText: c.ms ? c.ms + " ms" : that.text("common.none"), rowsText: c.code < 300 ? c.rows.toLocaleString("en-US") : that.text("common.none")
				});
			});
			this._callRows = rows;
			if (bReset) { vm.setProperty("/api/lpage", 1); }
			vm.setProperty("/api/callCount", rows.length);
			vm.setProperty("/api/callTitle", this.text("api.log.titleN", [rows.length]));
			this._callSlice();
		},
		_callSlice: function () {
			var vm = this.viewModel(), p = vm.getProperty("/api/lpage"), n = vm.getProperty("/api/lsize");
			vm.setProperty("/api/calls", (this._callRows || []).slice((p - 1) * n, p * n));
		},
		onLogPage: function (oEvent) {
			var vm = this.viewModel();
			vm.setProperty("/api/lpage", oEvent.getParameter("page"));
			vm.setProperty("/api/lsize", oEvent.getParameter("pageSize"));
			this._callSlice();
		},
		onLogFilter: function () { this._calls(true); },
		onClientLog: function (oEvent) {
			this._openLog(oEvent.getSource().getBindingContext("view").getProperty("id"));
		},
		onAllLog: function () { this._openLog(""); },
		_openLog: function (sClient) {
			var vm = this.viewModel(), app = sClient && this._app(sClient);
			vm.setProperty("/api/f/lc", sClient);
			vm.setProperty("/api/f/lq", ""); vm.setProperty("/api/f/lk", "all"); vm.setProperty("/api/f/lr", "all");
			vm.setProperty("/api/callDlgTitle", sClient ? this.text("api.log.dlgFor", [app ? app.name : this._person(sClient)]) : this.text("api.log.title"));
			this._calls(true);
			this._open("apiCallDlg");
		},
		onLogExport: function () { MessageToast.show(this.text("api.t.logExport", [this.viewModel().getProperty("/api/callCount")])); },

		/* Picker lists for the dialogs and filters. */
		_lists: function () {
			var that = this, vm = this.viewModel(), doms = (this.data().getProperty("/domains") || []).map(function (d) { return { key: d.id, text: that.domainName(d) }; });
			vm.setProperty("/api/domainItems", [{ key: "", text: this.text("api.allDomains") }].concat(doms));
			vm.setProperty("/api/domainPick", doms);
			vm.setProperty("/api/domainFilter", [{ key: "", text: this.text("api.f.allDomains") }].concat(doms));
			vm.setProperty("/api/eventFilter", [{ key: "", text: this.text("api.f.allEvents") }].concat(this._d.events.map(function (e) { return { key: e, text: e }; })));
			vm.setProperty("/api/eventItems", this._d.events.map(function (e) { return { key: e }; }));
			// API grants go to the platform's users (GET /users/directory)
			if (!vm.getProperty("/api/userItems")) { vm.setProperty("/api/userItems", []); }  // kept while the directory is read again
			sap.ui.require(["repoio/console/util/directory"], function (Directory) {
				Directory.items(that.lang() === "ar").then(function (items) {
					vm.setProperty("/api/userItems", items.map(function (i) {
						return { key: i.key, text: i.text, sub: i.key, icon: "sap-icon://employee", search: [i.key, i.text, i.sub].join(" ").toLowerCase() };
					}));
				});
			});
			vm.setProperty("/api/appItems", this._d.apps.filter(function (a) { return a.status === "active"; }).map(function (a) {
				return { key: a.id, text: a.name, sub: a.clientId, icon: "sap-icon://it-system", search: [a.name, a.clientId, a.id].join(" ").toLowerCase() };
			}));
		},

		onTab: function (oEvent) { this.store("repoio-api-tab", oEvent.getParameter("key")); },

		/* Dialogs */
		_open: function (sId) {
			var that = this, v = this.getView();
			var go = function () { v.byId(sId).open(); };
			if (this._frag) { go(); return; }
			Fragment.load({ id: v.getId(), name: "repoio.console.fragment.ApiDialogs", controller: this }).then(function (a) {
				that._frag = a;
				a.forEach(function (d) { v.addDependent(d); });
				["apiTokOwner", "apiWhOwner"].forEach(function (id) { that._ownerFilter(v.byId(id)); });
				go();
			});
		},
		onDlgClose: function (oEvent) {
			var p = oEvent.getSource();
			while (p && !p.close) { p = p.getParent(); }
			if (p) { p.close(); }
		},

		onNewToken: function () {
			this.viewModel().setProperty("/api/d", { ownerType: "user", owner: "", name: "", scopes: { read: true, sql: false, mcp: false }, days: "90", valid: false, grantHint: "" });
			this.onDlgOwnerType();
			this._open("apiTokDlg");
		},
		/* Owner pickers: type a name (Arabic or English) or an email; only a picked suggestion sets the owner. */
		_ownerFilter: function (oInput) {
			if (oInput._repoioFilter) { return; }
			oInput._repoioFilter = true;
			oInput.setFilterFunction(function (sTerm, oItem) {
				var o = oItem.getBindingContext("view").getObject(), q = (sTerm || "").toLowerCase().trim();
				return !q || o.search.indexOf(q) > -1;
			});
		},
		onOwnerType: function (oEvent) {
			var oIn = oEvent.getSource(), k = oIn.data("dlg"), vm = this.viewModel();
			this._ownerFilter(oIn);
			vm.setProperty("/api/" + k + "/owner", "");
			vm.setProperty("/api/" + k + "/ownerState", oEvent.getParameter("value") ? "Warning" : "None");
			if (k === "d") { this.onDlgCheck(); } else { this.onWhCheck(); }
		},
		onOwnerPick: function (oEvent) {
			var oIn = oEvent.getSource(), k = oIn.data("dlg"), vm = this.viewModel(), it = oEvent.getParameter("selectedItem");
			if (!it) { return; }
			vm.setProperty("/api/" + k + "/owner", it.getKey());
			vm.setProperty("/api/" + k + "/ownerQ", it.getText());
			vm.setProperty("/api/" + k + "/ownerState", "None");
			if (k === "d") { this.onDlgCheck(); } else { this.onWhCheck(); }
		},
		onDlgOwnerType: function () {
			var vm = this.viewModel(), t = vm.getProperty("/api/d/ownerType");
			vm.setProperty("/api/d/owners", vm.getProperty(t === "app" ? "/api/appItems" : "/api/userItems"));
			vm.setProperty("/api/d/owner", "");
			vm.setProperty("/api/d/ownerQ", "");
			vm.setProperty("/api/d/ownerState", "None");
			this.onDlgCheck();
		},
		onDlgCheck: function () {
			var vm = this.viewModel(), d = vm.getProperty("/api/d"), sc = d.scopes;
			vm.setProperty("/api/d/valid", !!d.owner && !!(d.name || "").trim() && (sc.read || sc.sql || sc.mcp));
			vm.setProperty("/api/d/grantHint", d.owner ? this.text("api.tok.grantHint", [this._owner(d.owner, d.ownerType)]) : "");
		},
		onGenerate: function () {
			var vm = this.viewModel(), d = vm.getProperty("/api/d"), a = new Uint8Array(20), hex = "";
			(window.crypto || window.msCrypto).getRandomValues(a);
			a.forEach(function (b) { hex += ("0" + b.toString(16)).slice(-2); });
			var exp = new Date(TODAY); exp.setDate(exp.getDate() + Number(d.days));
			var scopes = ["read", "sql", "mcp"].filter(function (s) { return d.scopes[s]; });
			this._d.tokens.unshift({ id: "tok-" + Date.now(), name: d.name.trim(), owner: d.owner, ownerType: d.ownerType, scopes: scopes, created: TODAY, createdBy: ME,
				expires: exp.toISOString().slice(0, 10), lastUsed: this.text("api.tok.neverUsed"), hint: "rpio_…" + hex.slice(-4), status: "active" });
			this.byId("apiTokDlg").close();
			vm.setProperty("/api/shown", { value: "rpio_pat_" + hex, meta: this.text("api.shown.meta", [this._owner(d.owner, d.ownerType), this._scopes(scopes), exp.toISOString().slice(0, 10)]) });
			this._tokens();
			this._open("apiShownDlg");
		},
		onCopyToken: function () {
			var v = this.viewModel().getProperty("/api/shown/value"), that = this;
			try { navigator.clipboard.writeText(v).then(function () { MessageToast.show(that.text("api.t.copied")); }, function () { MessageToast.show(that.text("api.t.copyFail")); }); } catch (e) { MessageToast.show(this.text("api.t.copyFail")); }
		},
		onShownClose: function () {
			this.viewModel().setProperty("/api/shown", { value: "", meta: "" }); // the value is gone for good
			this.byId("apiShownDlg").close();
		},

		onNewWebhook: function () {
			var vm = this.viewModel();
			vm.setProperty("/api/w", { name: "", owner: "", ownerQ: "", ownerState: "None", url: "", events: [], domain: "", valid: false, owners: vm.getProperty("/api/userItems") });
			this._open("apiWhDlg");
		},
		onWhCheck: function () {
			var vm = this.viewModel(), w = vm.getProperty("/api/w");
			vm.setProperty("/api/w/valid", !!(w.name || "").trim() && !!w.owner && !!(w.url || "").trim() && w.events.length > 0);
		},
		onCreateWebhook: function () {
			var w = this.viewModel().getProperty("/api/w");
			this._d.webhooks.push({ id: "wh-" + Date.now(), name: w.name.trim(), owner: w.owner, url: w.url.trim(), events: w.events.slice(), domain: w.domain, status: "active", last: "", lastCode: 0, rate: 100, deliveries: [] });
			this.byId("apiWhDlg").close();
			this._webhooks();
			MessageToast.show(this.text("api.t.whCreated", [w.name.trim()]));
		},

		onNewApp: function () {
			this.viewModel().setProperty("/api/a", { name: "", clientId: "", domains: [], valid: false });
			this._open("apiAppDlg");
		},
		onAppCheck: function () {
			var vm = this.viewModel(), a = vm.getProperty("/api/a");
			vm.setProperty("/api/a/valid", !!(a.name || "").trim() && !!(a.clientId || "").trim() && a.domains.length > 0);
		},
		onRegisterApp: function () {
			var a = this.viewModel().getProperty("/api/a");
			this._d.apps.push({ id: "app-" + Date.now(), name: a.name.trim(), clientId: a.clientId.trim(), roles: ["Requester"], domains: a.domains.slice(), approvedBy: "", approved: "", status: "pending" });
			this.byId("apiAppDlg").close();
			this._apps();
			MessageToast.show(this.text("api.t.appRegistered", [a.name.trim()]));
		},

		/* Catalog rows open the full API reference; the SQL endpoint (JDBC, not HTTP) keeps the connection-details dialog. */
		onReference: function () { this.router().navTo("apiReference", {}); },
		onSpec: function (oEvent) {
			var that = this, a = oEvent.getSource().getBindingContext("view").getObject(),
				DOC = { "golden-customer": "golden-records", "golden-vendor": "golden-records", "golden-product": "golden-records", "golden-customer-v0": "customer-lookup-v0", graphql: "graphql", sql: "sql", mcp: "mcp" };
			if (DOC[a.id]) { this.router().navTo("apiReference", { api: DOC[a.id] }); return; }
			this._specApi = a;
			this.viewModel().setProperty("/api/spec", {
				title: a.title, base: a.base, statusText: a.statusText, statusState: a.statusState, statusIcon: a.statusIcon,
				meta: a.kindText + " · " + a.version + " · " + a.domainText,
				sunsetText: a.status === "deprecated" ? this.text("api.spec.sunset", [a.sunset]) : "",
				ops: a.ops.map(function (o) { return { m: o.m, p: o.p, summary: that._t(o), state: METHOD[o.m] || "None" }; })
			});
			this._open("apiSpecDlg");
		},
		onDownloadSpec: function (oEvent) {
			var ctx = oEvent.getSource().getBindingContext("view"), a = ctx && ctx.getProperty("ops") ? ctx.getObject() : this._specApi;
			MessageToast.show(this.text("api.t.download", [a.id + "-" + a.version + ".openapi.json"]));
		},
		onTry: function () { MessageToast.show(this.text("api.t.try")); },

		/* Row "…" menu (SAP BTP cockpit pattern): the row's actions, run with the row as the source. */
		onRowMenu: function (oEvent) {
			var that = this, btn = oEvent.getSource(), o = btn.getBindingContext("view").getObject(), kind = btn.data("menu"), ev = { getSource: function () { return btn; } };
			var item = function (key, icon, fn, enabled) {
				return new MenuItem({ text: that.text(key), icon: icon, enabled: enabled !== false, press: function () { fn.call(that, ev); } });
			};
			var items = {
				api: [item("api.a.spec", "sap-icon://document-text", this.onSpec), item("api.a.download", "sap-icon://download", this.onDownloadSpec)],
				token: [item("api.a.revoke", "sap-icon://cancel", this.onRevoke, !!o.canRevoke)],
				app: [item("api.a.approve", "sap-icon://accept", this.onApproveApp, o.status === "pending")],
				webhook: [item("api.a.test", "sap-icon://paper-plane", this.onTestWebhook), item("api.a.log", "sap-icon://list", this.onWebhookLog),
					item(o.status === "paused" ? "api.a.resume" : "api.a.pause", o.status === "paused" ? "sap-icon://media-play" : "sap-icon://media-pause", this.onToggleWebhook)]
			}[kind] || [];
			var oMenu = new Menu({ items: items, closed: function () { setTimeout(function () { oMenu.destroy(); }, 0); }  /* after the item's press, which fires after closed */ });
			this.getView().addDependent(oMenu);
			oMenu.openBy(btn);
		},
		onToConnections: function () { this.router().navTo("connections", {}); }
	});
});
