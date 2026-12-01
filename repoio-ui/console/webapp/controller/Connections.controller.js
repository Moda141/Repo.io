sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/people",
	"sap/ui/core/Fragment",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/ui/layout/form/SimpleForm",
	"sap/ui/core/Title",
	"sap/m/Label",
	"sap/m/Input",
	"sap/m/Select",
	"sap/m/Switch",
	"sap/m/Text",
	"sap/m/VBox",
	"sap/ui/core/Item",
	"sap/m/Title",
	"sap/m/Toolbar",
	"sap/m/ToolbarSpacer",
	"sap/m/Button",
	"sap/ui/core/Icon",
	"sap/ui/layout/Grid"
], function (BaseController, people, Fragment, MessageToast, MessageBox, SimpleForm, CoreTitle, Label, Input, Select, Switch, Text, VBox, Item,
	MTitle, Toolbar, ToolbarSpacer, Button, Icon, Grid) {
	"use strict";

	/* The four agreed source types. Features drive both the filter panel and the ingestion section. */
	var TYPES = [
		{ key: "hana", name: "SAP S/4HANA", icon: "sap-icon://it-host", logo: "img/logos/sap.png", logoH: "2.5rem", source: "sap", categories: ["onprem", "cloud"], features: ["pull", "writeback", "profiling"] },
		{ key: "c4c", name: "SAP Cloud for Customer", icon: "sap-icon://cloud", logo: "img/logos/sap.png", logoH: "2.5rem", source: "sap", categories: ["cloud"], features: ["push", "pull", "writeback", "profiling"] },
		{ key: "mssql", name: "Microsoft SQL Server", icon: "sap-icon://database", logo: "img/logos/sqlserver.png", logoH: "4rem", source: "nonsap", categories: ["onprem"], features: ["pull", "profiling"] },
		{ key: "rest", name: "REST API (custom)", icon: "sap-icon://internet-browser", logo: "img/logos/rest-api.png", logoH: "3.75rem", source: "nonsap", categories: ["cloud", "onprem"], features: ["pull", "writeback", "profiling"] },
		{ key: "file", name: "CSV / Excel", icon: "sap-icon://excel-attachment", logo: "img/logos/csv-xls.png", logoH: "3.5rem", source: "nonsap", categories: ["file"], features: ["upload", "profiling"] }
	];
	var FACETS = {
		features: ["pull", "push", "upload", "writeback", "profiling"],
		categories: ["cloud", "onprem", "file"],
		sources: ["sap", "nonsap"]
	};
	var SCHEDULES = ["hourly", "daily_0130", "daily_0200", "weekly"];
	// The pull DAG a connection type starts with Run now (ADR-0005 ids; only the C4C customer pull exists today)
	var PULL_DAG = { c4c: "customer__customer-master__sync__c4c_customer_pull" };

	/* Step 2 property sheets, one per type: sections of fields. `when` hides a field until its condition holds. */
	var opts = function (prefix, keys) { return keys.map(function (k) { return { k: k, t: prefix + k }; }); };
	var CREDENTIAL_HINT = "cp.secretHint";
	var PROPS = {
		/* ADR-0007: S/4HANA is read through delta-enabled CDS views exposed by ODP over OData, with a read-only
		   communication user. No direct database access. */
		hana: [
			{ t: "cp.sec.details", f: [
				{ k: "category", kind: "select", o: opts("conn.cat.", ["onprem", "cloud"]), d: "onprem" },
				{ k: "odataUrl", kind: "text", req: true, ph: "https://s4.example.local:44300" },
				{ k: "sapClient", kind: "text", req: true, ph: "100" },
				{ k: "views", kind: "text", req: true, ph: "Business Partner, Product", hint: "cp.viewsHint" } ] },
			{ t: "cp.sec.security", f: [
				{ k: "ssl", kind: "switch", d: true },
				{ k: "verify", kind: "switch", d: true, when: function (v) { return v.ssl; } } ] },
			{ t: "cp.sec.credentials", f: [
				{ k: "auth", kind: "select", o: opts("cp.auth.", ["basic", "x509"]), d: "basic" },
				{ k: "user", kind: "text", req: true, hint: "cp.commUserHint", when: function (v) { return v.auth === "basic"; } },
				{ k: "password", kind: "password", req: true, hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "basic"; } },
				{ k: "cert", kind: "text", req: true, ph: "kv://repoio/s4-client-cert", hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "x509"; } } ] },
			{ t: "cp.sec.ingestion", f: [
				{ k: "mode", kind: "select", o: opts("cp.mode.", ["odp"]), d: "odp" },
				{ k: "schedule", kind: "select", o: opts("cp.schedule.", SCHEDULES), d: "daily_0130" },
				{ k: "writeback", kind: "switch", d: false, hint: "cp.writebackHint" } ] }
		],
		c4c: [
			{ t: "cp.sec.details", f: [
				{ k: "url", kind: "text", req: true, ph: "https://myXXXXXX.crm.ondemand.com" },
				{ k: "service", kind: "select", o: opts("cp.service.", ["c4codataapi", "custom"]), d: "c4codataapi" },
				{ k: "servicePath", kind: "text", req: true, ph: "/sap/c4c/odata/cust/v1/...", when: function (v) { return v.service === "custom"; } } ] },
			{ t: "cp.sec.credentials", f: [
				{ k: "auth", kind: "select", o: opts("cp.auth.", ["oauth", "basic"]), d: "oauth" },
				{ k: "clientId", kind: "text", req: true, when: function (v) { return v.auth === "oauth"; } },
				{ k: "clientSecret", kind: "password", req: true, hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "oauth"; } },
				{ k: "user", kind: "text", req: true, when: function (v) { return v.auth === "basic"; } },
				{ k: "password", kind: "password", req: true, hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "basic"; } } ] },
			{ t: "cp.sec.ingestion", f: [
				{ k: "mode", kind: "select", o: opts("cp.mode.", ["push_pull", "pull"]), d: "push_pull" },
				{ k: "schedule", kind: "select", o: opts("cp.schedule.", SCHEDULES), d: "daily_0200" },
				{ k: "writeback", kind: "switch", d: false, hint: "cp.writebackHint" } ] }
		],
		mssql: [
			{ t: "cp.sec.details", f: [
				{ k: "server", kind: "text", req: true, ph: "sql-host.example.local" },
				{ k: "port", kind: "number", req: true, d: "1433" },
				{ k: "database", kind: "text", req: true },
				{ k: "version", kind: "select", o: opts("cp.version.", ["2016", "2017", "2019", "2022"]), d: "2019" } ] },
			{ t: "cp.sec.security", f: [
				{ k: "ssl", kind: "switch", d: true },
				{ k: "verify", kind: "switch", d: true, when: function (v) { return v.ssl; } } ] },
			{ t: "cp.sec.credentials", f: [
				{ k: "auth", kind: "select", o: opts("cp.auth.", ["sql", "windows"]), d: "sql" },
				{ k: "user", kind: "text", req: true },
				{ k: "password", kind: "password", req: true, hint: CREDENTIAL_HINT } ] },
			{ t: "cp.sec.ingestion", f: [
				{ k: "mode", kind: "select", o: opts("cp.mode.", ["pull"]), d: "pull" },
				/* ADR-0008: Change Tracking; a rowversion column only for a table where it cannot be enabled. */
				{ k: "cdc", kind: "select", o: opts("cp.cdc.", ["ct", "rowversion"]), d: "ct", hint: "cp.cdcHint" },
				{ k: "tsColumn", kind: "text", req: true, ph: "RowVer", when: function (v) { return v.cdc === "rowversion"; } },
				{ k: "schedule", kind: "select", o: opts("cp.schedule.", SCHEDULES), d: "daily_0200" } ] }
		],
		/* ADR-0016: any system with a REST API and no dedicated connector. Configuration only: no scripting. */
		rest: [
			{ t: "cp.sec.endpoint", f: [
				{ k: "baseUrl", kind: "text", req: true, ph: "https://api.example.com/v2" },
				{ k: "openapi", kind: "text", ph: "https://api.example.com/v2/openapi.json" },
				{ k: "timeout", kind: "number", req: true, d: "30" },
				{ k: "rateLimit", kind: "number", req: true, d: "120", hint: "cp.rateLimitHint" } ] },
			{ t: "cp.sec.security", f: [
				{ k: "verify", kind: "switch", d: true },
				{ k: "mtls", kind: "switch", d: false },
				{ k: "cert", kind: "text", req: true, ph: "kv://repoio/rest-client-cert", hint: CREDENTIAL_HINT, when: function (v) { return v.mtls; } } ] },
			{ t: "cp.sec.credentials", f: [
				{ k: "auth", kind: "select", o: opts("cp.auth.", ["oauthcc", "apikey", "bearer", "basic"]), d: "oauthcc" },
				{ k: "tokenUrl", kind: "text", req: true, ph: "https://login.example.com/oauth2/token", when: function (v) { return v.auth === "oauthcc"; } },
				{ k: "clientId", kind: "text", req: true, when: function (v) { return v.auth === "oauthcc"; } },
				{ k: "clientSecret", kind: "password", req: true, hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "oauthcc"; } },
				{ k: "scope", kind: "text", ph: "customers.read customers.write", when: function (v) { return v.auth === "oauthcc"; } },
				{ k: "apiKeyHeader", kind: "text", req: true, d: "X-API-Key", when: function (v) { return v.auth === "apikey"; } },
				{ k: "apiKey", kind: "password", req: true, hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "apikey"; } },
				{ k: "token", kind: "password", req: true, hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "bearer"; } },
				{ k: "user", kind: "text", req: true, when: function (v) { return v.auth === "basic"; } },
				{ k: "password", kind: "password", req: true, hint: CREDENTIAL_HINT, when: function (v) { return v.auth === "basic"; } } ] },
			{ t: "cp.sec.health", f: [
				{ k: "healthPath", kind: "text", req: true, d: "/health" },
				{ k: "healthStatus", kind: "number", req: true, d: "200" } ] },
			{ t: "cp.sec.resources", resources: true, f: [] },
			{ t: "cp.sec.ingestion", f: [
				{ k: "mode", kind: "select", o: opts("cp.mode.", ["pull"]), d: "pull" },
				{ k: "schedule", kind: "select", o: opts("cp.schedule.", SCHEDULES), d: "daily_0200" },
				{ k: "writeback", kind: "switch", d: false, hint: "cp.writebackHint" } ] }
		],
		file: [
			{ t: "cp.sec.file", f: [
				{ k: "format", kind: "select", o: opts("cp.format.", ["csv", "xlsx"]), d: "csv" },
				{ k: "delimiter", kind: "select", o: opts("cp.delimiter.", ["comma", "semicolon", "tab", "pipe"]), d: "comma", when: function (v) { return v.format === "csv"; } },
				{ k: "encoding", kind: "select", o: opts("cp.encoding.", ["utf8", "cp1256"]), d: "utf8", when: function (v) { return v.format === "csv"; } },
				{ k: "sheet", kind: "text", ph: "Sheet1", when: function (v) { return v.format === "xlsx"; } },
				{ k: "header", kind: "switch", d: true },
				{ k: "dateFormat", kind: "select", o: opts("cp.dateFormat.", ["iso", "dmy"]), d: "iso" } ] },
			{ t: "cp.sec.upload", f: [
				{ k: "method", kind: "select", o: opts("cp.method.", ["console", "sftp"]), d: "console" },
				{ k: "folder", kind: "text", req: true, ph: "/inbound/customers", when: function (v) { return v.method === "sftp"; } },
				{ k: "maxSize", kind: "select", o: opts("cp.maxSize.", ["10", "50", "100"]), d: "50" } ] }
		]
	};

	/* SAP Datasphere "Connections" layout + "Create Connection" three-step dialog (J9). */
	return BaseController.extend("repoio.console.controller.Connections", {
		onInit: function () {
			var self = this; // the signed-in user, never a sample name
			sap.ui.require(["repoio/console/util/directory"], function (Directory) { Directory.me().then(function (u) { self._me = u; }); });
			this.viewModel().setProperty("/lang", this.lang());
			this.viewModel().setProperty("/conn", { items: [], count: 0, selected: 0, canPause: false, canResume: false });
			this.router().getRoute("connections").attachPatternMatched(this._onMatched, this);
		},

		_onMatched: function (oEvent) {
			var that = this, sConn = oEvent.getParameter("arguments").conn;
			this.data().dataLoaded().then(function () {
				if (!that._all) { that._all = JSON.parse(JSON.stringify(that.data().getProperty("/connections"))); }
				that._refresh();
				// Deep link from a failed run (e.g. AUTH_TOKEN_EXPIRED): open that connection to fix it.
				var e = sConn && that._entry(sConn);
				if (e) { that._openDialog(e); that.router().navTo("connections", {}, true); }
			});
		},

		_type: function (k) { return TYPES.filter(function (t) { return t.key === k; })[0]; },

		/* Table rows, derived from the registry entries. */
		_refresh: function () {
			var that = this, q = (this._q || "").toLowerCase(), ar = this.lang() === "ar";
			var rows = this._all.map(function (c) {
				var t = that._type(c.type), p = c.props, feats = [];
				if (p.mode === "push_pull") { feats.push("push", "pull"); } else if (p.mode === "pull") { feats.push("pull"); }
				if (c.type === "file") { feats.push("upload"); }
				if (p.writeback) { feats.push("writeback"); }
				var cat = c.type === "hana" ? p.category : t.categories[0];
				return Object.assign({}, c, {
					title: ar ? c.name : c.nameEn, logo: t.logo, icon: t.icon, typeText: t.name,
					categoryText: that.text("conn.cat." + cat),
					featureText: feats.map(function (f) { return that.text("conn.feat." + f); }).join(" · "),
					stateText: that.text("conn.state." + c.state),
					stateState: c.state === "active" ? "Success" : c.state === "paused" ? "None" : c.state === "deprecated" ? "Warning" : "Error",
					stateIcon: c.state === "active" ? "sap-icon://sys-enter-2" : c.state === "paused" ? "sap-icon://pause" : c.state === "deprecated" ? "sap-icon://past" : "sap-icon://error"
				});
			}).filter(function (r) { return !q || [r.title, r.id, r.typeText, r.owner].join(" ").toLowerCase().indexOf(q) > -1; });
			this._rows = rows.sort(function (a, b) { return a.changed < b.changed ? 1 : a.changed > b.changed ? -1 : 0; });
			this.viewModel().setProperty("/conn/count", rows.length);
			this.viewModel().setProperty("/conn/page", 1);
			if (!this.viewModel().getProperty("/conn/size")) { this.viewModel().setProperty("/conn/size", 25); }
			this._slice();
			this.byId("connTable").removeSelections(true);
			this.onSelect();
		},

		/* One page of connections (Previous / Next instead of "More"). */
		_slice: function () {
			var vm = this.viewModel(), p = vm.getProperty("/conn/page"), n = vm.getProperty("/conn/size");
			vm.setProperty("/conn/items", (this._rows || []).slice((p - 1) * n, p * n));
		},
		onPage: function (oEvent) {
			var vm = this.viewModel();
			vm.setProperty("/conn/page", oEvent.getParameter("page"));
			vm.setProperty("/conn/size", oEvent.getParameter("pageSize"));
			this._slice();
			this.byId("connTable").removeSelections(true);
			this.onSelect();
		},

		onSearch: function (e) { this._q = e.getParameter("newValue"); this._refresh(); },

		_selected: function () {
			return this.byId("connTable").getSelectedItems().map(function (i) { return i.getBindingContext("view").getObject(); });
		},
		onSelect: function () {
			var s = this._selected(), V = this.viewModel();
			V.setProperty("/conn/selected", s.length);
			V.setProperty("/conn/canPause", s.length > 0 && s.some(function (c) { return c.state === "active" && c.type !== "file"; }));
			V.setProperty("/conn/canResume", s.length > 0 && s.some(function (c) { return c.state === "paused"; }));
			V.setProperty("/conn/canUpload", s.length === 1 && s[0].type === "file" && s[0].state === "active");
			V.setProperty("/conn/canRun", s.length === 1 && !!PULL_DAG[s[0].type] && s[0].state === "active");
		},
		_entry: function (id) { return this._all.filter(function (c) { return c.id === id; })[0]; },

		/* CSV / Excel connection: upload a file with a Datasphere-style data preview and column mapping. */
		/* Run now: starts the connection's pull in Airflow (openspec/changes/console-run-now) */
		onRunNow: function () {
			var that = this, c = this._selected()[0];
			sap.ui.require(["repoio/console/util/jobRuns", "repoio/console/util/live"], function (R, Live) {
				R.runNow(that, PULL_DAG[c.type], c.title || c.name || c.id, function () {
					setTimeout(function () { Live.reload("runs"); }, 4000);
				});
			});
		},
		onUpload: function () {
			var that = this, c = this._entry(this._selected()[0].id);
			sap.ui.require(["repoio/console/util/ImportDialog", "repoio/console/util/live"], function (ImportDialog, Live) {
				that.data().dataLoaded().then(function () { ImportDialog.open(that, c, function () {
					var now = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
					c.lastSync = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
					c.syncState = "Success";
					Live.reload("sync");
					that._refresh();
				}); });
			});
		},

		onPause: function () { this._setState("active", "paused", "conn.paused"); },
		onResume: function () { this._setState("paused", "active", "conn.resumed"); },
		_setState: function (from, to, msg) {
			var that = this, n = 0;
			this._selected().forEach(function (c) { var e = that._entry(c.id); if (e.state === from && e.type !== "file") { e.state = to; n++; } });
			MessageToast.show(this.text(msg, [n]));
			this._refresh();
		},

		/* What uses a connection: deployed or draft sync flows, and workflows whose Write-back Task targets it. */
		_usedBy: function (c) {
			var that = this, ar = this.lang() === "ar", out = [],
				flows = (this.getOwnerComponent().getModel("sync").getProperty("/flows") || []),
				wfs = (this.getOwnerComponent().getModel("workflows").getProperty("/workflows") || []),
				WB = { c4c: "C4C_PROD", erp: "S4_HANA" };
			flows.filter(function (f) { return f.conn === c.id; }).forEach(function (f) {
				out.push({ kind: "flow", id: f.id, title: ar ? f.ar : f.en, icon: "sap-icon://synchronize", kindText: that.text("cd.kind.flow"),
					statusText: that.text("ds.st." + f.status), statusState: f.status === "draft" ? "None" : "Information" });
			});
			wfs.filter(function (w) { return WB[w.writeback] === c.id && w.status !== "retired"; }).forEach(function (w) {
				out.push({ kind: "workflow", id: w.id, title: ar ? w.ar : w.en, icon: "sap-icon://workflow-tasks", kindText: that.text("cd.kind.workflow"),
					statusText: that.text("wl.st." + w.status), statusState: w.status === "published" ? "Success" : "None" });
			});
			return out;
		},

		onDelete: function () {
			var that = this, sel = this._selected(),
				used = sel.map(function (c) { return { c: c, u: that._usedBy(c) }; }).filter(function (x) { return x.u.length; });
			if (used.length) {
				var dep = this.text("cd.deprecate");
				MessageBox.error(this.text("cd.deleteBlocked"), {
					title: this.text("common.delete"),
					details: used.map(function (x) { return "<strong>" + x.c.title + "</strong>: " + x.u.map(function (u) { return u.title; }).join(", "); }).join("<br/>"),
					actions: [dep, MessageBox.Action.CANCEL], emphasizedAction: dep,
					onClose: function (a) {
						if (a !== dep) { return; }
						used.forEach(function (x) { that._deprecate(that._entry(x.c.id)); });
						MessageToast.show(that.text("cd.deprecated", [used.length]));
						that._refresh();
					}
				});
				return;
			}
			MessageBox.warning(this.text("conn.deleteConfirm", [sel.length]), {
				title: this.text("common.delete"),
				actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL], emphasizedAction: MessageBox.Action.DELETE,
				onClose: function (a) {
					if (a !== MessageBox.Action.DELETE) { return; }
					var ids = sel.map(function (c) { return c.id; });
					that._all = that._all.filter(function (c) { return ids.indexOf(c.id) < 0; });
					MessageToast.show(that.text("conn.deleted", [ids.length]));
					that._refresh();
				}
			});
		},

		_deprecate: function (e) {
			e.state = "deprecated";
			(e.history = e.history || []).unshift({ at: new Date().toISOString().slice(0, 16).replace("T", " "), who: this._me || "", what: "deprecated", detail: "" });
		},

		/* Validate: what the backend health check would report (reachability, auth, features). */
		onValidate: function () { this._validate(this._selected()[0]); },
		_validate: function (c) {
			var t = this._type(c.type), that = this;
			if (c.type === "file") { MessageBox.information(this.text("conn.validateFile"), { title: c.title }); return; }
			var lines = [this.text("conn.v.reach"), this.text("conn.v.auth")];
			if (c.type === "rest") {
				var p = c.props;
				lines = [this.text("conn.v.reach"), this.text("conn.v.authScheme", [this.text("cp.auth." + p.auth)]), this.text("conn.v.tls"),
					this.text("conn.v.health", [p.healthPath, p.healthStatus])];
				(p.resources || []).forEach(function (r) {
					var cols = r.columns || ["id", "name", "updated_at"];
					lines.push(that.text("conn.v.resource", [r.name, r.path, cols.length, cols.slice(0, 5).join(", ") + (cols.length > 5 ? "…" : "")]));
					if (p.writeback && r.wbMethod) { lines.push(that.text("conn.v.resourceWb", [r.name, r.wbMethod + " " + r.wbPath])); }
				});
				MessageBox.success(this.text("conn.valid", [c.title]), { title: this.text("dsp.validate"), details: lines.map(function (l) { return "• " + l; }).join("<br/>") });
				return;
			}
			if (c.props.ssl || c.type === "c4c") { lines.push(this.text("conn.v.tls")); }
			t.features.filter(function (f) { return f !== "profiling"; }).forEach(function (f) {
				var on = f === "writeback" ? !!c.props.writeback : f === "push" ? c.props.mode === "push_pull" : true;
				lines.push(that.text("conn.feat." + f) + ": " + that.text(on ? "conn.v.available" : "conn.v.off"));
			});
			MessageBox.success(this.text("conn.valid", [c.title]), { title: this.text("dsp.validate"), details: lines.map(function (l) { return "• " + l; }).join("<br/>") });
		},

		/* ---------- Create / edit dialog ---------- */
		onCreate: function () { this._openDialog(null); },
		onEditSelected: function () { this._openDialog(this._entry(this._selected()[0].id)); },
		onOpen: function (e) { this._openDetail(e.getSource().getBindingContext("view").getProperty("id")); },

		/* ---------- Connection details (overview, used by, history) ---------- */
		_openDetail: function (sId) {
			var that = this, row = this._rows.filter(function (r) { return r.id === sId; })[0], e = this._entry(sId), p = e.props || {}, h = e.health || {},
				ar = this.lang() === "ar", used = this._usedBy(row), file = e.type === "file";
			var endpoint = p.url || p.baseUrl || p.odataUrl || (p.host ? p.host + ":" + p.port : "") || (p.server ? p.server + ":" + p.port + " / " + p.database : "") || p.folder || this.text("cd.none");
			var secretKey = { oauth: "clientSecret", oauthcc: "clientSecret", apikey: "apiKey", bearer: "token", basic: "password", x509: "cert", sql: "password", windows: "password" }[p.auth];
			this.viewModel().setProperty("/cd", {
				id: e.id, type: e.type, title: row.title, icon: row.icon, typeText: row.typeText, owner: e.owner, featureText: row.featureText,
				stateText: row.stateText, stateState: row.stateState, stateIcon: row.stateIcon, tab: "overview", endpoint: endpoint,
				authText: p.auth ? this.text("cp.auth." + p.auth) : this.text("cd.none"),
				secretRef: secretKey ? "kv://repoio/connections/" + e.id.toLowerCase() + "/" + secretKey + "  ••••" : this.text("cd.none"),
				healthText: file ? this.text("cd.health.na") : h.ok ? this.text("cd.health.ok", [h.ms, h.checked]) : this.text("cd.health.fail", [h.error || "", h.checked]),
				healthState: file ? "None" : h.ok ? "Success" : "Error", healthIcon: file ? "" : h.ok ? "sap-icon://sys-enter-2" : "sap-icon://error",
				deprecatedText: e.state === "deprecated" ? this.text("cd.deprecatedNote") : "",
				resources: (p.resources || []).map(function (r) {
					return { name: r.name, path: "GET " + r.path + "  →  " + r.records, entity: that.domainName((that.data().getProperty("/domains") || []).filter(function (d) { return d.id === r.entity; })[0]),
						wb: r.wbMethod ? r.wbMethod + " " + r.wbPath : "", cols: (r.columns || []).length };
				}),
				usedBy: used, usedCount: used.length,
				history: (e.history || []).map(function (x) {
					return { at: x.at, who: x.who, text: that.text("cd.h." + x.what, [x.detail]) };
				})
			});
			var v = this.getView();
			var open = function () { v.byId("connDetailDlg").open(); };
			if (this._cdDlg) { open(); return; }
			Fragment.load({ id: v.getId(), name: "repoio.console.fragment.ConnDetails", controller: this }).then(function (d) {
				that._cdDlg = d; v.addDependent(d); open();
			});
		},
		onDetailClose: function () { this.byId("connDetailDlg").close(); },
		onDetailEdit: function () {
			var id = this.viewModel().getProperty("/cd/id");
			this.byId("connDetailDlg").close();
			this._openDialog(this._entry(id));
		},
		onDetailValidate: function () {
			var id = this.viewModel().getProperty("/cd/id");
			this._validate(this._rows.filter(function (r) { return r.id === id; })[0]);
		},
		onUsedByOpen: function (oEvent) {
			var u = oEvent.getSource().getBindingContext("view").getObject();
			this.byId("connDetailDlg").close();
			if (u.kind === "flow") { this.router().navTo("dataSyncFlow", { id: u.id }); } else { this.router().navTo("workflows"); }
		},

		_openDialog: function (entry) {
			var that = this, ar = this.lang() === "ar";
			var wiz = {
				edit: !!entry, step: 1, q: "", sortDesc: false, type: entry ? entry.type : "", typeObj: entry ? this._type(entry.type) : {},
				props: entry ? JSON.parse(JSON.stringify(entry.props)) : {}, propsValid: false,
				bizName: entry ? (ar ? entry.name : entry.nameEn) : "", techName: entry ? entry.id : "", techTouched: !!entry,
				owner: entry ? entry.owner : "", desc: entry ? (ar ? entry.descAr : entry.desc) : "",
				people: []  // the platform's users, filled below (util/directory)
			};
			sap.ui.require(["repoio/console/util/directory"], function (Directory) {
				Promise.all([Directory.items(ar), Directory.me()]).then(function (r) {
					that.viewModel().setProperty("/wiz/people", r[0].map(function (u) { return { key: u.key, text: u.text }; }));
					if (!entry && !that.viewModel().getProperty("/wiz/owner")) { that.viewModel().setProperty("/wiz/owner", r[1]); }
				});
			});
			this._sel = { features: {}, categories: {}, sources: {} };
			this.viewModel().setProperty("/wiz", wiz);
			this._editId = entry ? entry.id : null;
			this._applyTypes();
			this._validateName();
			var open = function (oDialog) {
				var oWiz = that.byId("connWizard");
				oWiz.discardProgress(that.byId("stepType"));
				oDialog.open();
				if (entry) { that._buildProps(); oWiz.nextStep(); that.viewModel().setProperty("/wiz/step", 2); }
			};
			if (this._dialog) { open(this._dialog); return; }
			Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.CreateConnection", controller: this }).then(function (oDialog) {
				that._dialog = oDialog;
				that.getView().addDependent(oDialog);
				open(oDialog);
			});
		},

		/* Step 1: type tiles filtered by the facets (OR inside a facet, AND across facets), like Datasphere. */
		_applyTypes: function () {
			var that = this, V = this.viewModel(), q = (V.getProperty("/wiz/q") || "").toLowerCase(), sel = this._sel;
			var has = function (t, facet, v) { return facet === "features" ? t.features.indexOf(v) > -1 : facet === "categories" ? t.categories.indexOf(v) > -1 : t.source === v; };
			var match = function (t, skip) {
				if (q && t.name.toLowerCase().indexOf(q) < 0) { return false; }
				return Object.keys(sel).every(function (f) {
					var vals = Object.keys(sel[f]);
					return f === skip || !vals.length || vals.some(function (v) { return has(t, f, v); });
				});
			};
			var types = TYPES.filter(function (t) { return match(t); }).slice()
				.sort(function (a, b) { return (a.name < b.name ? -1 : 1) * (V.getProperty("/wiz/sortDesc") ? -1 : 1); });
			var facets = {};
			Object.keys(FACETS).forEach(function (f) {
				facets[f] = FACETS[f].map(function (v) {
					return { key: v, text: that.text((f === "categories" ? "conn.cat." : f === "sources" ? "conn.src." : "conn.feat.") + v),
						selected: !!sel[f][v], count: TYPES.filter(function (t) { return match(t, f) && has(t, f, v); }).length };
				});
			});
			V.setProperty("/wiz/types", types);
			V.setProperty("/wiz/facets", facets);
			V.setProperty("/wiz/activeFilters", Object.keys(sel).reduce(function (n, f) { return n + Object.keys(sel[f]).length; }, 0));
		},
		onTypeSearch: function () { this._applyTypes(); },
		onTypeSort: function () { this.viewModel().setProperty("/wiz/sortDesc", !this.viewModel().getProperty("/wiz/sortDesc")); this._applyTypes(); },
		onTypeFacet: function (e) {
			var sel = this._sel[e.getSource().data("facet")];
			e.getParameter("listItems").forEach(function (li) {
				var v = li.getBindingContext("view").getProperty("key");
				if (li.getSelected()) { sel[v] = true; } else { delete sel[v]; }
			});
			this._applyTypes();
		},
		onClearTypeFilters: function () { this._sel = { features: {}, categories: {}, sources: {} }; this._applyTypes(); },
		onTypePick: function (e) {
			var item = e.getParameter("listItem"), k = item.getBindingContext("view").getProperty("key"), V = this.viewModel();
			if (k !== V.getProperty("/wiz/type")) { V.setProperty("/wiz/props", {}); }
			V.setProperty("/wiz/type", k);
			V.setProperty("/wiz/typeObj", this._type(k));
		},

		/* Step 2: build the property sheet for the chosen type. */
		_buildProps: function () {
			var that = this, V = this.viewModel(), type = V.getProperty("/wiz/type"), props = V.getProperty("/wiz/props"), box = this.byId("propsBox");
			box.destroyItems();
			var head = new VBox().addStyleClass("sapUiSmallMarginBottom");
			head.addItem(new Text({ text: this.text("conn.propsIntro", [this._type(type).name]) }));
			box.addItem(head);
			this._fields = [];
			PROPS[type].forEach(function (sec) {
				sec.f.forEach(function (f) { if (props[f.k] === undefined && f.d !== undefined) { props[f.k] = f.d; } });
			});
			V.setProperty("/wiz/props", props);
			PROPS[type].forEach(function (sec) {
				if (sec.resources) { box.addItem(that._resourcesBlock()); return; }
				var form = new SimpleForm({ editable: true, layout: "ColumnLayout", columnsM: 1, columnsL: 1, columnsXL: 1, labelSpanL: 4, labelSpanM: 4 });
				form.addContent(new CoreTitle({ text: that.text(sec.t) }));
				sec.f.forEach(function (f) {
					/* Editing: a stored secret is never shown; leaving the field empty keeps it. */
					if (V.getProperty("/wiz/edit") && f.kind === "password") { f = Object.assign({}, f, { req: false, ph: that.text("cp.keepSecret") }); }
					var path = "view>/wiz/props/" + f.k, ctl, lbl = new Label({ text: that.text("cp." + f.k), required: !!f.req });
					if (f.kind === "select") {
						ctl = new Select({ selectedKey: "{" + path + "}", width: "100%", change: that._onPropChange.bind(that) });
						f.o.forEach(function (o) { ctl.addItem(new Item({ key: o.k, text: that.text(o.t) })); });
					} else if (f.kind === "switch") {
						ctl = new Switch({ state: "{" + path + "}", type: "AcceptReject", change: that._onPropChange.bind(that) });
					} else {
						ctl = new Input({ value: "{" + path + "}", type: f.kind === "password" ? "Password" : f.kind === "number" ? "Number" : "Text",
							placeholder: f.ph || "", liveChange: that._onPropChange.bind(that), valueLiveUpdate: true,
							// URLs, paths, IDs and headers read left to right in both languages
							textDirection: f.ltr || /^(https?:|\/|kv:)/.test(f.ph || "") || ["baseUrl", "openapi", "tokenUrl", "healthPath", "clientId", "scope", "apiKeyHeader", "url", "host", "server", "servicePath", "folder"].indexOf(f.k) > -1 ? "LTR" : "Inherit" });
					}
					lbl.setLabelFor(ctl);
					form.addContent(lbl);
					form.addContent(ctl);
					var hint = f.hint ? new Text({ text: that.text(f.hint) }).addStyleClass("repoioFieldHint") : null, hintLbl = null;
					if (hint) { hintLbl = new Label({ text: "" }); form.addContent(hintLbl); form.addContent(hint); }
					that._fields.push({ def: f, label: lbl, ctl: ctl, hint: hint, hintLbl: hintLbl });
				});
				box.addItem(form);
			});
			this._checkProps();
		},
		/* REST API resources (ADR-0016 §2): each is a GET path, a records path, a key, the entity it feeds, paging, an
		   "updated since" parameter and, optionally, how a change is written back. */
		_resourcesBlock: function () {
			var that = this, V = this.viewModel(), props = V.getProperty("/wiz/props"), wrap = new VBox().addStyleClass("repoioRestRes"), doms = (this.data().getProperty("/domains") || []);
			if (!props.resources) { props.resources = [{ name: "", path: "", records: "$.data[*]", key: "id", entity: "", paging: "cursor", pageParam: "cursor", updated: "updated_since", wbMethod: "", wbPath: "" }]; }
			var rebuild = function () { var i = that.byId("propsBox").indexOfItem(wrap); that.byId("propsBox").removeItem(wrap); wrap.destroy(); that.byId("propsBox").insertItem(that._resourcesBlock(), i); that._checkProps(); };
			var inp = function (r, k, ph, w) { return new Input({ value: r[k] || "", placeholder: ph || "", width: w || "100%", valueLiveUpdate: true, textDirection: "LTR", liveChange: function (e) { r[k] = e.getParameter("value"); that._checkProps(); } }); };
			var sel = function (r, k, items, re) { var c = new Select({ selectedKey: r[k] || "", width: "100%", change: function (e) { r[k] = e.getSource().getSelectedKey(); if (re) { rebuild(); } else { that._checkProps(); } } }); items.forEach(function (o) { c.addItem(new Item({ key: o[0], text: o[1] })); }); return c; };
			var cell = function (label, ctl, req) { return new VBox({ items: [new Label({ text: label, required: !!req, labelFor: ctl }), ctl] }).addStyleClass("repoioRestCell"); };
			wrap.addItem(new MTitle({ text: this.text("cp.sec.resources"), level: "H4" }));
			wrap.addItem(new Text({ text: this.text("cp.resourcesHint") }).addStyleClass("repoioFieldHint"));
			props.resources.forEach(function (r, i) {
				var g = new Grid({ defaultSpan: "XL4 L4 M6 S12", hSpacing: 1, vSpacing: 0.25 });
				g.addContent(cell(that.text("cp.res.name"), inp(r, "name", "customers"), true));
				g.addContent(cell(that.text("cp.res.path"), inp(r, "path", "/v2/customers"), true));
				g.addContent(cell(that.text("cp.res.entity"), sel(r, "entity", [["", ""]].concat(doms.map(function (d) { return [d.id, that.domainName(d)]; }))), true));
				g.addContent(cell(that.text("cp.res.records"), inp(r, "records", "$.data[*]"), true));
				g.addContent(cell(that.text("cp.res.key"), inp(r, "key", "id"), true));
				g.addContent(cell(that.text("cp.res.updated"), inp(r, "updated", "updated_since")));
				g.addContent(cell(that.text("cp.res.paging"), sel(r, "paging", ["none", "page", "offset", "cursor", "link"].map(function (k) { return [k, that.text("cp.paging." + k)]; }), true)));
				if (r.paging && r.paging !== "none" && r.paging !== "link") { g.addContent(cell(that.text("cp.res.pageParam"), inp(r, "pageParam", r.paging === "offset" ? "offset" : r.paging === "page" ? "page" : "cursor"))); }
				if (props.writeback) {
					g.addContent(cell(that.text("cp.res.wbMethod"), sel(r, "wbMethod", [["", that.text("cp.res.wbNone")], ["PATCH", "PATCH"], ["PUT", "PUT"], ["POST", "POST"]], true)));
					if (r.wbMethod) {
						g.addContent(cell(that.text("cp.res.wbPath"), inp(r, "wbPath", "/v2/customers/{sourceKey}"), true));
						g.addContent(cell(that.text("cp.res.wbCheck"), new Switch({ state: r.readFirst !== false, type: "AcceptReject", change: function (e) { r.readFirst = e.getParameter("state"); } })));
					}
				}
				var head = new Toolbar({ style: "Clear", content: [
					new Icon({ src: "sap-icon://table-view" }), new Text({ text: r.name || that.text("cp.res.new", [i + 1]) }).addStyleClass("repoioRestResName"), new ToolbarSpacer(),
					new Button({ icon: "sap-icon://delete", type: "Transparent", tooltip: that.text("cp.res.remove"), enabled: props.resources.length > 1,
						press: function () { props.resources.splice(i, 1); rebuild(); } })
				] });
				wrap.addItem(new VBox({ items: [head, g] }).addStyleClass("repoioRestResCard"));
			});
			wrap.addItem(new Button({ text: this.text("cp.res.add"), icon: "sap-icon://add", type: "Transparent", press: function () {
				props.resources.push({ name: "", path: "", records: "$.data[*]", key: "id", entity: "", paging: "cursor", pageParam: "cursor", updated: "updated_since", wbMethod: "", wbPath: "" });
				rebuild();
			} }));
			return wrap;
		},
		_onPropChange: function (e) {
			var V = this.viewModel(), src = e.getSource();
			if (V.getProperty("/wiz/type") === "rest" && src.getMetadata().getName() === "sap.m.Switch" && src.getBinding("state") && src.getBinding("state").getPath() === "/wiz/props/writeback") { this._buildProps(); return; }
			this._checkProps();
		},
		_checkProps: function () {
			var V = this.viewModel(), v = V.getProperty("/wiz/props"), ok = true, that = this;
			(this._fields || []).forEach(function (x) {
				var vis = !x.def.when || x.def.when(v);
				x.label.setVisible(vis); x.ctl.setVisible(vis); if (x.hint) { x.hint.setVisible(vis); x.hintLbl.setVisible(vis); }
				if (vis && x.def.req) {
					var val = String(v[x.def.k] === undefined ? "" : v[x.def.k]).trim();
					var isUrl = ["url", "baseUrl", "tokenUrl"].indexOf(x.def.k) > -1;
					var bad = !val || (isUrl && !/^https:\/\/.+/.test(val)) || (x.def.kind === "number" && !/^\d{2,5}$/.test(val));
					if (bad) { ok = false; }
					if (x.ctl.setValueState) {
						x.ctl.setValueState(bad && val ? "Error" : "None");
						x.ctl.setValueStateText(isUrl ? that.text("conn.err.url") : that.text("conn.err.invalid"));
					}
				}
			});
			// REST resources: name, a path starting with "/", a JSONPath, a key and an entity; a write-back path when a method is set
			if (V.getProperty("/wiz/type") === "rest") {
				var rs = v.resources || [];
				if (!rs.length || rs.some(function (r) { return !r.name || !/^\//.test(r.path || "") || !/^\$/.test(r.records || "") || !r.key || !r.entity || (v.writeback && r.wbMethod && !/^\//.test(r.wbPath || "")); })) { ok = false; }
			}
			V.setProperty("/wiz/propsValid", ok);
		},

		/* Step 3: business name drives the technical name until the user edits it. */
		onNameChange: function () {
			var V = this.viewModel();
			if (!V.getProperty("/wiz/techTouched")) {
				var t = (V.getProperty("/wiz/bizName") || "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
				V.setProperty("/wiz/techName", t);
			}
			this._validateName();
		},
		onTechChange: function () {
			var V = this.viewModel();
			V.setProperty("/wiz/techTouched", true);
			V.setProperty("/wiz/techName", (V.getProperty("/wiz/techName") || "").toUpperCase());
			this._validateName();
		},
		_validateName: function () {
			var V = this.viewModel(), biz = (V.getProperty("/wiz/bizName") || "").trim(), tech = V.getProperty("/wiz/techName") || "", that = this;
			var taken = !V.getProperty("/wiz/edit") && (this._all || []).some(function (c) { return c.id === tech; });
			var techOk = /^[A-Z][A-Z0-9_]{2,39}$/.test(tech) && !taken;
			V.setProperty("/wiz/techState", !tech ? "None" : techOk ? "Success" : "Error");
			V.setProperty("/wiz/techStateText", taken ? that.text("conn.err.taken") : that.text("conn.err.tech"));
			V.setProperty("/wiz/bizNameErr", false);
			V.setProperty("/wiz/nameValid", !!biz && techOk);
		},

		onNext: function () {
			var V = this.viewModel(), step = V.getProperty("/wiz/step"), oWiz = this.byId("connWizard");
			if (step === 1) { this._buildProps(); }
			oWiz.nextStep();
			V.setProperty("/wiz/step", step + 1);
			if (step + 1 === 3) { this._validateName(); }
		},
		onPrev: function () {
			var V = this.viewModel();
			this.byId("connWizard").previousStep();
			V.setProperty("/wiz/step", V.getProperty("/wiz/step") - 1);
		},
		onCancel: function () { this._dialog.close(); },
		onDialogClosed: function () { this.viewModel().setProperty("/wiz/step", 1); },

		onFinish: function () {
			var V = this.viewModel(), w = V.getProperty("/wiz"), ar = this.lang() === "ar", now = "2026-11-08 " + new Date().toTimeString().slice(0, 5);
			var props = JSON.parse(JSON.stringify(w.props));
			["password", "clientSecret", "apiKey", "token"].forEach(function (k) { if (props[k]) { props[k] = "kv://repoio/connections/" + w.techName + "/" + k; } });
			if (w.edit) {
				var e = this._entry(this._editId);
				["password", "clientSecret", "apiKey", "token"].forEach(function (k) { if (!props[k] && e.props[k]) { props[k] = e.props[k]; } });
				e.props = props; e.owner = w.owner; e.changed = now;
				if (ar) { e.name = w.bizName; e.descAr = w.desc; } else { e.nameEn = w.bizName; e.desc = w.desc; }
				MessageToast.show(this.text("conn.saved", [w.bizName]));
			} else {
				this._all.push({ id: w.techName, name: w.bizName, nameEn: w.bizName, type: w.type, owner: w.owner, changed: now,
					state: "active", lastSync: "—", syncState: "None", props: props, desc: w.desc, descAr: w.desc });
				MessageToast.show(this.text("conn.created", [w.bizName]));
			}
			this._dialog.close();
			this._refresh();
		}
	});
});
