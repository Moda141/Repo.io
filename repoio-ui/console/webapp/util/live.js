sap.ui.define([
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/sensitive",
	"repoio/console/util/settle"
], function (JSONModel, api, Sens, Settle) {
	"use strict";
	/* The console's data layer (M4). The approved prototype's pages read shared models (data, golden, requests, users, …);
	   here those models are filled from the platform's APIs, in the shapes the pages expect, and nothing else: no sample
	   values (CLAUDE.md rule 2). A model's dataLoaded() waits for its API calls, so a page renders once the data is there.
	   Values a backend does not provide yet stay empty and the page shows its empty state. */

	var DOMAINS = api.DOMAINS,
		PLURAL = function (d) { return d + "s"; },
		ICON = { customer: "sap-icon://customer", vendor: "sap-icon://supplier", product: "sap-icon://product", author: "sap-icon://employee-pane",
			employee: "sap-icon://employee", store: "sap-icon://retail-store" },
		COLOR = { customer: "#0070F2", vendor: "#C35500", product: "#7858FF", author: "#188918", employee: "#D20A0A", store: "#0F828F" },
		NAME = { customer: ["العملاء", "Customer"], vendor: ["الموردون", "Vendor"], product: ["المنتجات", "Product"],
			employee: ["الموظفون", "Employee"] },
		NAME_FIELD = { product: "title" },
		SOURCE_NAMES = { c4c: "SAP C4C", excel: "Excel", steward: "Change request", erp: "SAP ERP", s4: "SAP S/4HANA" },
		SOURCE_TYPES = { c4c: "OData v2 (pull)", excel: "CSV / Excel upload", steward: "Change request", erp: "SAP ERP", s4: "OData (pull)" },
		STALE_MS = 15000;

	/* Empty shapes: every list empty, every lookup empty — what the pages read before (or without) data */
	var SHAPES = {
data: function () { return { domains: [], repos: {}, sources: {}, connections: [], lastRun: {}, trend: [], target: null, ontology: { nameEn: "", nameAr: "", prefix: "", ns: "", versions: [], concepts: [], relations: [], records: [], links: [] }, workflow: { templates: [], rules: [] } }; },
		golden: function () { return { repos: {} }; },
		/* Attribute labels per repository, from the domain schemas (GET /api/v1/schemas/{domain}?resolved=true) */
		rules: function () {
			return Promise.all([C.bundleReady].concat(DOMAINS.map(function (d) { return api.get("api/v1/schemas/" + d, { resolved: true }).catch(function () { return null; }); })))
				.then(function (r) {
					var B = r[0], cols = {}, label = function (k) { return B.hasText("p.f." + k) ? B.getText("p.f." + k) : k; };
					DOMAINS.forEach(function (d, i) {
						var sc = r[i + 1], out = [];
						if (!sc) { return; }
						Object.keys(sc.properties || {}).forEach(function (k) {
							var p = sc.properties[k];
							if (p.type === "object" && p.properties) {
								Object.keys(p.properties).forEach(function (c) { out.push({ col: snake(c), en: label(c), ar: label(c), group: k, path: k + "." + c }); });
							} else { out.push({ col: snake(k), en: label(k), ar: label(k), path: k, readOnly: !!p.readOnly, cls: p["x-repoio-classification"] || "" }); }
						});
						cols[repoName(d)] = out;
					});
					setData("rules", { repoColumns: cols });
				});
		},
		home: function () { return { completeness: { value: null, target: null, deviation: null, weeks: [] }, openItems: { open: 0, total: 0, rows: [] },
			changeRequests: [], changeRequestsTotal: 0, mergeCandidates: [], mergeCandidatesTotal: 0, pipelines: [], stewardNotes: [], owner: {},
			runDays: [], todayRuns: [], recent: [], attention: [], links: [], actions: [], steps: [] }; },
		requests: function () { return { now: nowText(), flows: {}, requests: [] }; },
		users: function () { return { now: nowText(), sync: {}, org: { id: "org", units: [] }, permissions: [], roles: [], unitRoles: {}, employees: [], users: [],
			history: [], sod: [], reviews: [], navAccess: {}, sensitiveAccess: {} }; },
		templates: function () { return { me: "", grants: DOMAINS.map(PLURAL), refLists: {}, workflows: [], starters: {}, systems: {}, systemNames: {}, scope: {},
			schema: {}, widgets: {}, types: [], identifiers: [], scopeSystems: [], templates: [] }; },
		feeds: function () { return { now: nowText(), lastVisit: nowText(), me: "", follows: { domains: [], records: [] }, saved: [], events: [], notifications: [] }; },
		runs: function () { return { now: nowText(), jobs: [], runs: [], streams: [], streamsAlert: { dlqPerHour: null } }; },
		// batch: the review list's "select eligible" helper (pairs at or above minProb, at most max per batch); a list setting, not a match rule
		stewardship: function () { return { me: "", slaDays: 3, batch: { minProb: 0.95, max: 50 }, prior: null, weights: {}, training: { since: 0 }, pairs: [], requests: [], second: [], decided: [], rules: [], quarantine: [] }; },
		admin: function () { return { now: nowText(), system: { auth: {}, mail: {}, regional: { language: "ar", timezone: "Africa/Cairo" }, retention: {}, dataQuality: { repoTargets: [] }, customProps: [] }, announcements: [], audit: [] }; },
		workflows: function () { return { workflows: [] }; },
		analytics: function () { return { reports: [], alp: {}, story: {}, broadcasts: [] }; },
sync: function () { return { flows: [], source: {}, entities: {}, catalog: {}, containers: {}, entitiesByDomain: {}, catalogues: {} }; },
		api: function () { return { apis: [], apps: [], tokens: [], webhooks: [], events: [], mcp: { version: 0, changed: "", changedBy: "", roles: [], tools: [], sessions: [] }, usage: { days: [], clients: [], log: [] } }; },
		apidocs: function () { return { docs: [] }; },
		rules: function () { return { methods: {}, samples: [], models: [], checkCatalog: [], repoColumns: {}, rules: [], preview: {} }; },
		optimise: function () { return { bands: [], costs: {}, thresholds: {}, blocking: {}, stewards: [], clusters: [], approvals: {} }; },
		tables: function () { return { terms: {}, tables: {} }; },
		dq: function () { return { now: nowText(), days: [], dims: [], checks: [], presets: [], refLists: [], pythonTemplate: "", allowedPackages: [], tests: [], alertRules: [], alerts: [] }; },
		refdata: function () { return { me: "", systemNames: {}, lists: [] }; }
	};

	function pad(n) { return (n < 10 ? "0" : "") + n; }
	function nowText() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
	function day(iso) { return iso ? String(iso).slice(0, 10) : ""; }
	function minute(iso) { return iso ? String(iso).replace("T", " ").slice(0, 16) : ""; }
	function snake(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(); }
	function sourceOf(key) { return key ? String(key).split(":")[0] : ""; }
/* The repository of a domain the pages show: the one a published model is assigned to, else the domain's first */
	function repoName(d) {
		var repos = (C && C.getModel("data").getProperty("/repos")) || {}, keys = Object.keys(repos).filter(function (k) { return repos[k].domainKey === d; });
		return keys.filter(function (k) { return repos[k].modelId; })[0] || keys[0] || "";
	}
	/* The record key of a domain's name: its published model's name attribute (ADR-0028), else the contract's. A contract
	   column comes back under its JSON name, an attribute of the repository's own under its technical name. */
	function nameField(d) {
		var repo = C && C.getModel("data").getProperty("/repos/" + repoName(d)), m = repo && repo.modelApi,
			a = m && (m.attributes || []).filter(function (x) { return x.type === "name"; })[0];
		if (!a) { return NAME_FIELD[d] || "name"; }
		return a.name.replace(/_([a-z0-9])/g, function (_x, c) { return c.toUpperCase(); });
	}
	function arUi() { return sap.ui.getCore().getConfiguration().getLanguage().indexOf("ar") === 0; }  // as BaseController.lang()
	// quality scores are percentages (0–100) from the stream; one decimal
	function pct(x) { return x === null || x === undefined ? null : Math.round(x * 10) / 10; }
	function qState(q) { return q === null ? "None" : q >= 90 ? "Success" : q >= 75 ? "Warning" : "Error"; }

	/* A source table's page entry (columns, profile, sample) from the source-tables API */
	var tableOwner = function () { return ""; };
	function tableEntry(D, d, t, owner) {
		var sys = t.sourceSystem, cols = t.columns || [], prof = t.profiled || 0, at = t.lastReceived ? local(t.lastReceived) : "";
		return {
			storage: "lake", usage: "relational", delta: sys === "c4c", deltaTable: "raw." + d, owner: owner, steward: "", sensitivity:
				cols.some(function (c) { return c.sensitivity !== "none"; }) ? "confidential" : "internal", retention: "kept",
			descEn: (t.rowsRead || 0) + " rows read in " + (t.batches || 0) + " runs, " + (t.rowsRejected || 0) + " rejected; " + (t.records || 0) +
				" records (" + (t.rows || 0) + " versions) in raw." + d + ". Empty values per column are counted on the latest " + prof + " records.",
			descAr: "قُرئ " + (t.rowsRead || 0) + " صفًا في " + (t.batches || 0) + " تشغيلًا، ورُفض " + (t.rowsRejected || 0) + "؛ في raw." + d + " " + (t.records || 0) +
				" سجلًا (" + (t.rows || 0) + " نسخة). القيم الفارغة لكل عمود محسوبة على آخر " + prof + " سجلًا.", descUpdated: at,
			terms: [], associations: [], errors: [], trend: [], dims: [],
			columns: cols.map(function (c) {
				// key: the record's key column (C4C ObjectID); the other fields are as the source sent them
				return { key: sys === "c4c" && c.field === "ObjectID", en: c.field, ar: c.field, name: c.field, type: "Text", notNull: false, pii: c.sensitivity !== "none",
					semantic: "none", nullPct: c.filled === null || c.filled === undefined ? 0 : 100 - c.filled,
					usedIn: (c.mappedTo || []).map(function (m) { var k = m.split(".")[0]; return { repo: (D.repos[k] || {}).name || k, repoId: k, attr: m.split(".")[1] }; }) };
			}),
			sample: (t.sample || []).map(function (row) { var o = {}; cols.forEach(function (c) { o[c.field] = row[c.field] === undefined ? null : row[c.field]; }); return o; })
		};
	}

	var C, state = {}, me = null;

	/* A background read that brings the same data changes nothing: setting it again would make every bound table on
	   every open page re-render (the lag on each navigation), so the model is left as it is and no "loaded" goes out. */
	/* compared with what the model holds now (not with the last read): a model reloaded from its manifest file in
	   between is set again */
	function same(a, b) {
		try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
	}
	function setData(name, patch) {
		var m = C.getModel(name), d = m.getData() || {}, cur = {}, next = {};
		// "now" (the read's clock, for ages) changes on every read: it alone is not a change of the data
		Object.keys(patch).forEach(function (k) { if (k !== "now") { cur[k] = d[k]; next[k] = patch[k]; } });
		if (same(cur, next)) {
			if ("now" in patch && d.now !== patch.now) { m.setProperty("/now", patch.now); }
			return;
		}
		(state[name] || (state[name] = {})).changed = true;
		m.setData(Object.assign(m.getData() || {}, patch));
		m.__readVersion = (m.__readVersion || 0) + 1;  // pages that copy the model rebuild only when this moves
	}

	/* ---------------- loaders: one per model, each fills the prototype's shape from the APIs ---------------- */
	var LOAD = {
		data: function () {
			return Promise.all([api.get("api/v1/repositories"), Promise.all(DOMAINS.map(function (d) {
				return api.get("api/v1/goldenRecords/" + d + "/stats").catch(function () { return null; });
			})), api.get("api/v1/models").catch(function () { return []; }), api.get("api/v1/flows").catch(function () { return []; }),
				api.get("ingest/v1/batches").catch(function () { return []; }),
				api.get("api/v1/connections").catch(function () { return []; }), api.get("api/v1/jobs").catch(function () { return []; })]).then(function (r) {
				var repos = {}, byDomain = {}, models = {}, flows = {}, lastRun = {};
				(r[2] || []).forEach(function (m) { models[m.id] = m; });
				(r[3] || []).forEach(function (f) { (flows[f.repositoryId] = flows[f.repositoryId] || []).push(f); });
				(r[4] || []).forEach(function (b) { var k = b.domain + ":" + b.source_system; if (!lastRun[k]) { lastRun[k] = b; } });
				(r[0] || []).forEach(function (x) {
					var active = x.status === "active", s = active ? r[1][DOMAINS.indexOf(x.domain)] || {} : {}, q = pct(s.avgQuality), m = models[x.modelId],
						draft = (r[2] || []).filter(function (y) { return y.repositoryId === x.id && y.status === "draft"; })[0], fl = flows[x.id] || [];
					byDomain[x.domain] = (byDomain[x.domain] || []).concat([x.name]);
					repos[x.name] = { id: x.name, apiId: x.id, domainKey: x.domain, domainId: PLURAL(x.domain), domainName: NAME[x.domain][0], name: x.displayName || x.name, nameAr: x.displayNameAr,
						code: x.name.toUpperCase().replace(/-/g, "_"), status: active ? "Deployed" : "Draft", statusKey: active ? "deployed" : "draft",
						healthState: !active ? "None" : s.quarantined ? "Warning" : "Success", healthKey: !active ? "draft" : s.quarantined ? "attention" : "healthy",
						owners: (x.owners && x.owners.length ? x.owners : x.owner ? [x.owner] : []).map(function (o) { return { name: o, initials: initials(o) }; }), tags: [], modelId: x.modelId, model: m ? m.name + " v" + m.version : draft ? draft.name + " v" + draft.version + " · draft" : "—",
						modelApi: m || null, draftModel: draft || null, desc: x.description || "", descAr: x.description || "",
						golden: s.total || 0, quality: q, qualityState: qState(q), deployed: m ? day(m.publishedAt) : "",
						sourceIds: fl.map(function (f) { return f.sourceSystem; }), flows: fl,
						cap: 0, pipes: fl.length, flow: [], goldenRecords: [], idPrefix: x.idPrefix,
						// one row per sync flow: its priority in the model and its last ingest batch (quality and the golden
						// records it feeds are not counted per source yet: shown as unknown, not invented)
						sourceRows: fl.map(function (f, i) {
							var sys = f.sourceSystem, b = lastRun[x.domain + ":" + sys], prio = ((m || draft || {}).sourcePriority || []).indexOf(sys),
								st = !b ? "None" : b.status === "failed" ? "Error" : b.status === "published" ? (b.rejected_rows ? "Warning" : "Success") : "Information";
							return { id: sys, name: SOURCE_NAMES[sys] || sys, host: f.name || "", type: SOURCE_TYPES[sys] || sys, priority: prio > -1 ? prio + 1 : i + 1,
								tables: 1, rows: b ? b.accepted_rows || 0 : null, quality: null, qualityState: "None", contributes: null, goldenCount: s.total || 0,
								pending: f.status !== "deployed" || !b, sync: b ? minute(b.finished_at || b.submitted_at) : "", state: st };
						}), lastChange: minute(s.lastChange), stats: s, created: day(x.createdAt) };
				});
				var domains = DOMAINS.map(function (d, i) {
					var s = r[1][i] || {}, q = pct(s.avgQuality), names = byDomain[d] || [], live = names.filter(function (n) { return repos[n].modelId; });
					return { id: PLURAL(d), key: d, name: NAME[d][0], en: NAME[d][1], nameEn: NAME[d][1], color: COLOR[d], icon: ICON[d], desc: "", descEn: "", owner: "",
						team: "", teamAr: "", updated: day(s.lastChange), repos: names, repoCount: names.length, golden: live.length ? s.total || 0 : 0, quality: live.length ? q : null,
						qualityState: qState(live.length ? q : null),
						sourceCount: names.reduce(function (a, n) { return a + repos[n].sourceIds.length; }, 0),
						statusCounts: { deployed: live.length, draft: names.length - live.length, archived: 0 },
						repoNames: names.map(function (n) { return { id: n, name: repos[n].name, healthState: repos[n].healthState, healthKey: repos[n].healthKey, golden: repos[n].golden }; }) };
				});
				// a source keeps the tables the tables loader found until that loader runs again
				var sources = {}, had = function (k) { return C.getModel("data").getProperty("/sources/" + k + "/tables") || []; };
				Object.keys(SOURCE_NAMES).forEach(function (k) { sources[k] = { id: k, name: SOURCE_NAMES[k], type: SOURCE_TYPES[k] || k, tables: had(k), schemas: had(k).length ? 1 : 0 }; });
				(r[4] || []).forEach(function (b) { if (!sources[b.source_system]) { sources[b.source_system] = { id: b.source_system, name: b.source_system, tables: had(b.source_system), schemas: 0 }; } });
				// each source's last sync and its state: its newest ingest batch (the list comes newest first)
				(r[4] || []).forEach(function (b) {
					var src = sources[b.source_system];
					if (src && !src.sync) {
						src.sync = minute(b.finished_at || b.submitted_at);
						src.state = b.status === "failed" ? "Error" : b.status === "published" ? (b.rejected_rows ? "Warning" : "Success") : "Information";
					}
				});
				var c4c = (r[4] || []).filter(function (b) { return b.channel === "pull"; })[0], upl = (r[4] || []).filter(function (b) { return b.channel === "upload"; })[0];
				// The two channels that exist before the connections hub (M9): console uploads (CSV / Excel) and the SAP C4C pull
				var connections = [
					{ id: "FILE_UPLOADS", name: "رفع ملفات CSV / Excel", nameEn: "CSV / Excel uploads", type: "file", owner: "", changed: "", state: "active",
						lastSync: upl ? minute(upl.submitted_at) : "", syncState: upl ? (upl.status === "failed" ? "Error" : "Success") : "None",
						props: { format: "csv", delimiter: "comma", encoding: "utf8", header: true, method: "console", maxSize: "100" },
						desc: "Source records uploaded from the console, kept as they are: every column under its own name. Map them to a model in Data sync.",
						descAr: "سجلات مصدر تُرفع من الواجهة كما هي: كل عمود باسمه. اربطها بنموذج في مزامنة البيانات.", health: { checked: "", ok: true, ms: 0 }, history: [] }
				];
				// SAP C4C connections made in Connections (ADR-0030): settings from the registry, never a secret; the
				// state follows the pull DAG's schedule in Airflow, the health its last check (a test or a pull)
				var dags = r[6] || [];
				(r[5] || []).forEach(function (cn) {
					var dag = dags.filter(function (j) { return j.domain === cn.domain && (j.tags || []).indexOf("source:" + cn.kind) > -1; })[0];
					connections.push({ id: cn.domain === "customer" ? "C4C" : "C4C_" + cn.domain.toUpperCase(), apiId: cn.id, name: cn.name, nameEn: cn.name, type: cn.kind, domain: cn.domain, owner: cn.createdBy,
						changed: local(cn.updatedAt), state: dag && dag.paused ? "paused" : "active", dagId: dag ? dag.dagId : "",
						lastSync: c4c ? minute(c4c.submitted_at) : "", syncState: c4c ? (c4c.status === "failed" ? "Error" : c4c.status === "running" ? "Warning" : "Success") : "None",
						props: { url: cn.baseUrl, auth: "basic", pageSize: String(cn.pageSize), mode: "pull", hasCredentials: cn.hasCredentials, credentialsAt: local(cn.credentialsUpdatedAt) },
						desc: "", descAr: "", health: { checked: cn.lastCheckAt ? local(cn.lastCheckAt) : "", ok: cn.lastCheckOk, ms: 0, error: cn.lastCheckDetail || "", by: cn.lastCheckBy || "" },
						history: [] });
				});
				setData("data", { domains: domains, repos: repos, sources: sources, connections: connections, lastRun: lastRun });
			});
		},
		/* Source tables (Domain management → Tables): each source system's records as ingest stored them in raw.<domain>,
		   from GET /domains/{d}/source-tables: counts, fields, how full each is, where it is mapped and a sample. They are
		   added to their data source in the data model, and the table page reads them from here. */
		tables: function () {
			return C.getModel("data").dataLoaded().then(function () {
				// every domain: a source lands in raw before any repository exists (openspec/changes/raw-before-repository)
				var M = C.getModel("data"), D = M.getData(), out = {}, domains = DOMAINS.slice();
				return Promise.all(domains.map(function (d) { return api.get("api/v1/domains/" + d + "/source-tables").catch(function () { return []; }); })
					.concat([api.get("ingest/v1/batches").catch(function () { return []; }), api.get("api/v1/connections").catch(function () { return []; })])).then(function (r) {
					// the owner of a source table: the person who made its connection, else who uploaded it last
					var batches = r[domains.length] || [], conns = r[domains.length + 1] || [],
						ownerOf = tableOwner = function (d, sys) {
							var c = conns.filter(function (x) { return x.kind === sys && x.domain === d; })[0];
							if (c && c.createdBy) { return c.createdBy; }
							var b = batches.filter(function (x) { return x.domain === d && x.source_system === sys && x.submitted_by && x.submitted_by !== "airflow"; })[0];
							return b ? b.submitted_by : "";
						};
					Object.keys(D.sources).forEach(function (k) { D.sources[k].tables = []; });
					domains.forEach(function (d, i) {
						(r[i] || []).forEach(function (t) {
							var sys = t.sourceSystem, src = D.sources[sys] || (D.sources[sys] = { id: sys, name: SOURCE_NAMES[sys] || sys, type: SOURCE_TYPES[sys] || sys, tables: [], schemas: 0 }),
								cols = t.columns || [], prof = t.profiled || 0,
								used = Object.keys(D.repos).filter(function (k) { return D.repos[k].domainKey === d && D.repos[k].sourceIds.indexOf(sys) > -1; }),
								at = t.lastReceived ? local(t.lastReceived) : "";
							src.tables.push({ id: d, schema: "raw", name: (sys === "c4c" ? "CorporateAccountCollection" : SOURCE_NAMES[sys] || sys) + " → raw." + d,
								// no quality score until data quality tests run on the table: empty, never derived
								rows: t.records || 0, cols: cols.length, quality: null, qualityState: "None", profiled: at,
								usedIn: used.map(function (k) { return { id: k, name: D.repos[k].name }; }) });
							src.schemas = 1;
							out[sys + ".raw." + d] = tableEntry(D, d, t, ownerOf(d, sys));
						});
					});
					M.refresh(true);
					setData("tables", { terms: {}, tables: out });
				});
			});
		},
		/* Data sync (openspec/changes/model-driven-mastering): flows from the API in the prototype's shape. A source object is
		   "<domain>.<source system>"; its fields are the ones ingest saw; a domain's target fields are its model's attributes. */
		sync: function () {
			var catalogs = {};
			return C.getModel("data").dataLoaded().then(function () {
				var D = C.getModel("data").getData(), domains = DOMAINS.filter(function (d) { return Object.keys(D.repos).some(function (k) { return D.repos[k].domainKey === d; }); });
				return Promise.all([Promise.all(domains.map(function (d) { return api.get("api/v1/domains/" + d + "/attributes").catch(function () { return null; }); })),
					Promise.all(domains.map(function (d) { return api.get("api/v1/domains/" + d + "/source-fields").catch(function () { return []; }); }))]).then(function (r) {
					var source = {}, entities = {}, catalog = { C4C: [], FILE_UPLOADS: [] }, byDomain = {}, flows = [];
					domains.forEach(function (d, i) {
						// a domain's target fields are its repository's own attributes (ADR-0028)
						var cat = r[0][i], repo = D.repos[repoName(d)] || {}, m = repo.draftModel || repo.modelApi;
						catalogs[d] = cat;
						entities[d] = (m ? m.attributes || [] : []).map(function (a) {
							return { name: a.name, type: a.type, key: false, req: a.type === "name" || (m.required || []).indexOf(a.name) > -1,
								codeList: a.type === "code", label: (arUi() ? a.ar || a.en : a.en || a.ar) || a.name };
						});
						byDomain[PLURAL(d)] = [d];
						(r[1][i] || []).forEach(function (f) {
							var obj = d + "." + f.sourceSystem;
							if (!source[obj]) { source[obj] = []; (f.sourceSystem === "c4c" ? catalog.C4C : catalog.FILE_UPLOADS).push(obj); }
							source[obj].push({ name: f.field, label: f.field, type: "string", key: false, sample: f.sample || "" });
						});
					});
					Object.keys(D.repos).forEach(function (k) {
						(D.repos[k].flows || []).forEach(function (f) {
							var obj = f.domain + "." + f.sourceSystem, b = (D.lastRun || {})[f.domain + ":" + f.sourceSystem];
							flows.push({ id: f.id, apiId: f.id, en: f.name, ar: f.name, conn: f.sourceSystem === "c4c" ? "C4C" : "FILE_UPLOADS", container: f.sourceSystem === "c4c" ? "c4codataapi" : "uploads",
								repo: k, status: f.status === "deployed" ? "deployed" : f.deployedAt ? "changed" : "draft", interval: f.sourceSystem === "c4c" ? "15m" : "upload", owner: f.createdBy,
								changed: minute(f.updatedAt), job: "", lastRun: b ? minute(b.submitted_at) : "",
								lastState: b ? (b.status === "failed" ? "failed" : b.status === "running" ? "running" : b.rejected_rows ? "succeededWithFailures" : "succeeded") : "",
								objects: [{ id: obj, source: obj, entity: f.domain, load: f.sourceSystem === "c4c" ? "delta" : "initial", truncate: false, projection: true,
									// the flow's saved filters (p1-trial): kept through edits and deploy
									filters: (f.filters || []).map(function (x) { return { col: x.col, op: x.op, val: x.val, val2: x.val2 || "" }; }),
									mapping: Object.assign({}, f.mapping), last: {}, rows: b ? b.total_rows : null, keyField: f.keyField }] });
						});
					});
					setData("sync", { flows: flows, source: source, entities: entities, catalog: catalog, entitiesByDomain: byDomain, catalogues: catalogs,
						containers: { C4C: [["c4codataapi", "OData v2"]], FILE_UPLOADS: [["uploads", "Console uploads"]] } });
				});
			});
		},
		golden: function () {
			return Promise.all([C.getModel("data").dataLoaded(), C.getModel("requests").dataLoaded()]).then(function () {
				// a domain without a repository has no golden records to read
				return Promise.all(DOMAINS.map(function (d) {
					if (!repoName(d)) { return null; }
					return api.get("api/v1/goldenRecords/" + d, { limit: 500 }).then(function (r) { return r; }).catch(function () { return null; });
				}));
			}).then(function (lists) {
				var g = C.getModel("golden"), repos = Object.assign({}, g.getProperty("/repos") || {}),
					open = openByRecord(), dataRepos = C.getModel("data").getProperty("/repos") || {};
				DOMAINS.forEach(function (d, i) {
var r = lists[i], name = repoName(d), prev = repos[name] || {}, s = (dataRepos[name] || {}).stats || {};
						if (!r || !name) { return; }
					var multi = (r.items || []).filter(function (x) { return (x.sourceKeys || []).length > 1; }).length;
					repos[name] = { total: r.total, details: prev.details || {}, lineage: null,
						rows: (r.items || []).map(function (x) { return row(d, x, open); }),
						kpis: [{ key: "records", value: r.total }, { key: "quality", value: pct(s.avgQuality), unit: "%" },
							{ key: "multiSource", value: r.items && r.items.length ? Math.round(multi * 100 / r.items.length) : 0, unit: "%" },
							{ key: "review", value: s.openPairs || 0 }] };
				});
				var proj = function (o) { var x = {}; Object.keys(o || {}).forEach(function (k) { x[k] = [o[k].total, o[k].kpis, o[k].rows]; }); return x; };
				if (same(proj(g.getProperty("/repos")), proj(repos))) { return; }
				state.golden.changed = true;
				g.setProperty("/repos", repos);
			});
		},
		/* Until the template studio slice ships authored templates (ADR-0015), every domain offers the requests its model allows
		   (create, change, deactivate), with every schema field on the form; the API validates them. Role → domain grants
		   come with M5: until then every signed-in user sees every domain, as the API does. */
		templates: function () {
			return Promise.all([session(), C.bundleReady, C.getModel("golden").dataLoaded()].concat(DOMAINS.map(function (d) {
				return api.get("api/v1/schemas/" + d, { resolved: true }).catch(function () { return null; });
			}))).then(function (r) {
				var m = r[0], B = r[1], schema = {}, templates = [], records = {}, label = function (k) { return B.hasText("p.f." + k) ? B.getText("p.f." + k) : k; },
					ar = {}, en = {};
				DOMAINS.forEach(function (d, i) {
					var sc = r[i + 3];
					if (!sc) { return; }
					var groups = schemaGroups(sc, label, B);
					schema[PLURAL(d)] = groups;
					var all = [].concat.apply([], groups.map(function (g) { return g.fields; }));
					en[d] = B.getText("nav." + NAV[d]); ar[d] = en[d];
					[["create", "Create"], ["change", "Change"], ["status", "Deactivate"]].forEach(function (t) {
						// A change starts from the record's current values (prefill); only the fields that differ are sent
						var fields = t[0] === "status" ? [{ path: "c:reason", required: true }] : all.map(function (f) { return t[0] === "change" ? { path: f.path, prefill: true } : { path: f.path }; });
						templates.push({ id: tplId(d, t[0]), domain: PLURAL(d), type: t[0], target: "", accountType: "", origin: "model", status: "published", version: 1,
							en: B.getText("p.tpl." + t[0], [en[d]]), ar: B.getText("p.tpl." + t[0], [en[d]]), descEn: B.getText("p.tpl.desc"), descAr: B.getText("p.tpl.desc"),
							owner: "Repo.io", approver: "", updated: "", usage: { requests: 0, rejected: 0, weeks: [] }, sections: [{ id: "s1", en: en[d], ar: en[d], fields: fields }],
							settings: { matchCheck: false, matchFields: [] },
							customFields: t[0] === "status" ? [{ key: "reason", en: B.getText("p.rf.reasonDeactivate"), ar: B.getText("p.rf.reasonDeactivate"), type: "longtext" }] : [] });
					});
					records[PLURAL(d)] = ((C.getModel("golden").getProperty("/repos/" + repoName(d)) || {}).rows || []).map(function (x) {
						var o = flat(x._api || {}); o.id = x.id; o.name = x.name; o.nameEn = x.nameEn; return o;
					});
				});
				var wf = [{ id: FLOW, en: "Data steward approval", ar: "موافقة أمين البيانات", version: "v1", status: "published", writeback: "",
					templates: templates.map(function (t) { return t.id; }) }];
				setData("templates", { me: m ? m.user.displayName || m.user.username : "", grants: DOMAINS.map(PLURAL), schema: schema, templates: templates,
					workflows: wf, records: records, attachKinds: [], attachList: [], visibility: {}, requestValues: {}, customTypes: [] });
			});
		},
		requests: function () {
			return session().then(function () { return api.get("api/v1/changeRequests"); }).then(function (list) {
				// The step belongs to the data stewards: a steward sees it as theirs, anyone else sees the team
				var flows = {}, steward = me && (me.roles || []).indexOf("STEWARD") > -1, owner = steward ? (me.user.displayName || me.user.username) : C.bundle ? C.bundle.getText("p.stewards") : "";
				flows[FLOW] = [{ key: "review", kind: "review", en: "Data steward review", ar: "مراجعة أمين البيانات", owner: owner, slaH: null, teamEn: "Data stewards", teamAr: "أمناء البيانات" }];
				setData("requests", { now: nowText(), flows: flows, requests: (list || []).map(request) });
			}).catch(function () { setData("requests", { requests: [] }); });
		},
		/* Sensitive values (ADR-0022): until repository access lands (M5) the API unmasks them for stewards and admins, so the
		   pages give those roles the same access the API gave them */
users: function () {
			return Promise.all([session(), C.getModel("data").dataLoaded()]).then(function (rr) {
				var m = rr[0];
				var name = m ? m.user.displayName || m.user.username : "", roles = m ? m.roles || [] : [], access = {};
if (roles.indexOf("STEWARD") > -1 || roles.indexOf("ADMIN") > -1) {
					Object.keys(C.getModel("data").getProperty("/repos") || {}).forEach(function (k) { access[k] = { users: [name], teams: [] }; });
				}
				// The user list is an Admin API; everyone else keeps the empty directory
				return (roles.indexOf("ADMIN") > -1 ? api.get("api/v1/users").catch(function () { return []; }) : Promise.resolve([])).then(function (list) {
					var teams = {}, employees = [], users = [];
					(list || []).forEach(function (u) {
						var id = u.employeeId || u.username;
						if (u.teamId) { teams[u.teamId] = 1; }
						employees.push({ id: id, name: u.displayNameAr || u.displayName || u.username, nameEn: u.displayName || u.username, email: u.email || u.username, mobile: u.mobile || "",
							title_en: u.jobTitleEn || "", title_ar: u.jobTitleAr || u.jobTitleEn || "", team: u.teamId || "", source: "manual", manager: u.managerEmail || "", userId: u.id });
						users.push({ employee: id, upn: u.username, link: "linked", validFrom: "", validTo: "", lastSignIn: u.lastSignInAt ? String(u.lastSignInAt).slice(0, 19) : "",
							direct: (u.roles || []).slice(), until: {}, userId: u.id, locked: !u.active, mustChange: u.mustChangePassword, source: u.source });
					});
					setData("users", { now: new Date().toISOString().slice(0, 19), sensitiveAccess: access, employees: employees, users: users, roles: ROLES.slice(),
						org: { id: "org", type: "org", en: "Organisation", ar: "المؤسسة", units: Object.keys(teams).sort().map(function (t) { return { id: t, type: "team", en: t, ar: t }; }) },
						unitRoles: {}, history: [], sod: [], reviews: [],
						sync: { source: "local", schedule: "", lastSync: null, lastResult: { added: 0, updated: 0, moved: 0, flagged: 0 }, pending: [], mapping: [], endpoint: {} } });
				});
			});
		},
		feeds: function () { return session().then(function (m) { setData("feeds", { now: nowText(), me: m ? m.user.displayName || m.user.username : "" }); }); },
		/* Data jobs: the runs ingest recorded (uploads, pulls) merged with every run Airflow has of Repo.io's DAGs, failed
		   ones included (openspec/changes/raw-before-repository). Without Airflow (503) the recorded runs still show. */
		runs: function () {
			var batches = api.get("ingest/v1/batches").catch(function () { return []; }),
				dags = api.get("api/v1/jobs").catch(function () { return null; });
			return Promise.all([batches, dags]).then(function (r) {
				var list = r[0] || [], dagList = r[1] || [];
				return Promise.all(dagList.map(function (j) {
					return api.get("api/v1/jobs/" + encodeURIComponent(j.dagId) + "/runs?limit=50").catch(function () { return []; });
				})).then(function (af) {
					// Airflow's address as the browser reaches it: from a recorded run's link (the pull's REPOIO_AIRFLOW_URL)
					var runs = list.map(run), byAirflow = {},
						linked = list.filter(function (b) { return b.run_url && b.run_url.indexOf("/dags/") > 0; })[0],
						afBase = linked ? linked.run_url.slice(0, linked.run_url.indexOf("/dags/")) : "http://localhost:8081";
					runs.forEach(function (x) { if (x.dagRunId) { byAirflow[x.dagRunId] = x; } });
					dagList.forEach(function (j, i) {
						(af[i] || []).forEach(function (a) {
							var known = byAirflow[a.dagRunId];
							if (known) { merge(known, a); } else { runs.push(airflowRun(j, a, afBase)); }
						});
					});
					runs.sort(function (a, b) { return a.start < b.start ? 1 : a.start > b.start ? -1 : 0; });
					setData("runs", { now: nowText().replace(" ", " ") + ":00", runs: runs, jobs: jobs(list, dagList) });
				});
			}).catch(function () { setData("runs", { runs: [], jobs: jobs([], []) }); });
		},
		stewardship: function () {
			return Promise.all([session(), C.getModel("data").dataLoaded()]).then(function (a) {
				var m = a[0];
				return Promise.all(DOMAINS.map(function (d) {
					// a domain without a repository has no review queue
					if (!repoName(d)) { return [{ items: [], total: 0 }, { items: [], total: 0 }]; }
					return Promise.all([api.get("api/v1/stewardship/" + d + "/pairs").catch(function () { return { items: [] }; }),
						api.get("api/v1/stewardship/" + d + "/quarantine", { limit: QPAGE }).catch(function () { return { items: [] }; })]);
				})).then(function (r) {
					var pairs = [], quarantine = [], qTotals = {}, pTotals = {};
					DOMAINS.forEach(function (d, i) {
						pairs = pairs.concat((r[i][0].items || []).map(function (p) { return pair(d, p); }));
						pTotals[d] = { total: typeof r[i][0].total === "number" ? r[i][0].total : (r[i][0].items || []).length, repo: repoName(d) };
						quarantine = quarantine.concat((r[i][1].items || []).map(function (q) { return held(d, q); }));
						qTotals[d] = qTotal(r[i][1], d);
					});
					setData("stewardship", { me: m ? m.user.displayName || m.user.username : "", pairs: pairs, pairsTotals: pTotals, quarantine: quarantine, quarantineTotals: qTotals });
				});
			});
		},
		admin: function () {
			return api.get("api/v1/audit", { limit: 500 }).then(function (list) {
				setData("admin", { now: nowText(), audit: (list || []).map(audit) });
			}).catch(function () { setData("admin", { audit: [] }); });
		},
		/* Models & rules: the API's models in the prototype's shape, and the attribute labels per repository */
		rules: function () {
			return Promise.all([C.bundleReady, C.getModel("data").dataLoaded(), C.getModel("sync").dataLoaded()].concat(DOMAINS.map(function (d) {
				return api.get("api/v1/schemas/" + d, { resolved: true }).catch(function () { return null; });
			}))).then(function (r) {
				var B = r[0], D = C.getModel("data").getData(), S = C.getModel("sync").getData(), cols = {}, models = [], sens = {},
					label = function (k) { return B.hasText("p.f." + k) ? B.getText("p.f." + k) : k; };
				DOMAINS.forEach(function (d, i) {
					var sc = r[i + 3], out = [];
					if (!sc) { return; }
					Object.keys(sc.properties || {}).forEach(function (k) {
						var p = sc.properties[k];
						if (p.type === "object" && p.properties) {
							Object.keys(p.properties).forEach(function (c) { out.push({ col: snake(c), en: label(c), ar: label(c), group: k, path: k + "." + c }); });
						} else { out.push({ col: snake(k), en: label(k), ar: label(k), path: k, readOnly: !!p.readOnly, cls: p["x-repoio-classification"] || "" }); }
					});
					var cat = (S.catalogues || {})[d];
					if (cat) {
						cat.comparisons.forEach(function (c) { if (!out.some(function (x) { return x.col === c.column; })) { out.push({ col: c.column, en: label(c.column), ar: label(c.column), derived: true }); } });
					}
					Object.keys(D.repos).filter(function (k) { return D.repos[k].domainKey === d; }).forEach(function (k) {
						var repo = D.repos[k], m = repo.draftModel || repo.modelApi, own = out.slice();
						// the repository's own attributes, with the labels its owner gave them (ADR-0028)
						(m ? m.attributes || [] : []).forEach(function (a) {
							var c = own.filter(function (x) { return x.col === a.name; })[0], o = { col: a.name, en: a.en || (c && c.en) || a.name,
								ar: a.ar || (c && c.ar) || a.en || a.name, path: c ? c.path : a.name, group: c ? c.group : undefined, kind: a.type,
								cls: a.sensitivity === "none" ? "" : a.sensitivity };
							if (c) { own[own.indexOf(c)] = o; } else { own.push(o); }
						});
						cols[k] = own;
						if (m) { models.push(modelShape(d, k, m, cat, repo)); }
						(repo.modelApi ? repo.modelApi.attributes || [] : []).forEach(function (a) {
							if (a.sensitivity !== "none") { sens[a.name] = { cls: a.sensitivity, rule: a.mask }; }
						});
					});
				});
				Sens.set(sens);
				setData("rules", { repoColumns: cols, models: models });
			});
		},
		home: function () {
			return Promise.all([C.getModel("data").dataLoaded(), C.getModel("requests").dataLoaded(), session()]).then(function (r) {
				var m = r[2] || { user: {} }, D = C.getModel("data").getData(), R = C.getModel("requests").getProperty("/requests") || [],
					total = D.domains.reduce(function (a, x) { return a + (x.golden || 0); }, 0),
					qs = D.domains.filter(function (x) { return x.quality !== null; }), q = qs.length ? Math.round(qs.reduce(function (a, x) { return a + x.quality; }, 0) / qs.length * 10) / 10 : null,
					mine = R.filter(function (x) { return x.requesterId === (m.user || {}).id && x.open; }),
					waiting = R.filter(function (x) { return x.status === "inApproval" && x.requesterId !== (m.user || {}).id; }),
					pairs = Object.keys(D.repos).reduce(function (a, k) { return a + ((D.repos[k].stats || {}).openPairs || 0); }, 0),
					steps = (C.getModel("home").getProperty("/steps") || []).map(function (s) {
						return Object.assign({}, s, { done: s.key === "domain" ? Object.keys(D.repos).length > 0 : s.key === "sources" ? total > 0 : s.key === "golden" ? total > 0 && pairs === 0 : !!s.done });
					});
				setData("home", { today: nowText().slice(0, 10), steps: steps,
					completeness: { value: q, target: null, deviation: null, weeks: [] },
					openItems: { open: mine.length + waiting.length + pairs, total: mine.length + waiting.length + pairs,
						rows: [{ key: "awaitingApproval", count: waiting.length }, { key: "myRequests", count: mine.length }, { key: "matchDetection", count: pairs }] },
					changeRequests: R.filter(function (x) { return x.open; }).slice(0, 6).map(function (x) {
						return { id: x.id, kind: x.type, customer: x.recordName, fields: x.fieldCount, domain: x.domain, source: "manual", created: day(x.created),
							completeness: null, state: x.open ? "Information" : "Success", stateKey: x.status };
					}), changeRequestsTotal: R.filter(function (x) { return x.open; }).length,
					attention: [{ key: "approval", nav: "awaitingApproval", value: waiting.length, color: "Neutral", icon: "sap-icon://inbox" },
						{ key: "dq", nav: "quarantine", value: Object.keys(D.repos).reduce(function (a, k) { return a + ((D.repos[k].stats || {}).quarantined || 0); }, 0), color: "Critical", icon: "sap-icon://quality-issue" }],
					// What changed lately: the repositories with their last golden change
					recent: Object.keys(D.repos).filter(function (k) { return D.repos[k].lastChange; }).sort(function (a, b) { return D.repos[a].lastChange < D.repos[b].lastChange ? 1 : -1; })
						.slice(0, 6).map(function (k) { return { name: D.repos[k].name, type: "repository", icon: "sap-icon://badge", domain: D.repos[k].domainId, changed: D.repos[k].lastChange,
							go: { route: "goldenRecords", args: { repo: k } } }; }),
					owner: { name_ar: (m.user || {}).displayName || "", name_en: (m.user || {}).displayName || "", initials: initials((m.user || {}).displayName || (m.user || {}).username || "") } });
			});
		}
	};

	/* The platform's roles (ADR-0009, M1): role → domain grants and the full role catalog arrive with M5 */
	var ROLES = [
		{ id: "ADMIN", en: "Administrator", ar: "مسؤول النظام", desc_en: "Users, roles and platform settings.", desc_ar: "المستخدمون والأدوار وإعدادات المنصة.", domains: ["*"], perms: ["gr.read", "users.admin", "sys.admin"] },
		{ id: "STEWARD", en: "Data steward", ar: "أمين بيانات", desc_en: "Approves change requests, uploads source data, reviews pairs and quarantine.", desc_ar: "يعتمد طلبات التغيير ويرفع بيانات المصادر ويراجع الأزواج والحجر.", domains: ["*"], perms: ["gr.read", "cr.approve"] },
		{ id: "REQUESTER", en: "Requester", ar: "مقدم طلبات", desc_en: "Creates and submits change requests.", desc_ar: "ينشئ طلبات التغيير ويرسلها.", domains: ["*"], perms: ["gr.read", "cr.create"] }
	];
	var NAV = { customer: "goldenCustomers", vendor: "goldenVendors", product: "goldenProducts", employee: "goldenEmployees" };
	/* The domain schema as the template studio's field definitions: scalar fields, the address, and tables for arrays */
	function schemaGroups(sc, label, B) {
		var req = sc.required || [], main = [], address = [], tables = [];
		var type = function (p) {
			if (p.type === "array") { return p.items && p.items.type === "object" ? "array" : "text"; }
			if (p.format === "email") { return "email"; }
			if (/\+\[1-9\]|01|\^0/.test(p.pattern || "") && /phone|mobile|whatsapp/i.test(p.description || p.title || "phone")) { return "phone"; }
			return (p.maxLength || 0) > 200 ? "longtext" : "text";
		};
		Object.keys(sc.properties || {}).forEach(function (k) {
			var p = sc.properties[k];
			if (p.readOnly) { return; }
			if (p.type === "object" && p.properties) {
				Object.keys(p.properties).forEach(function (c) { address.push({ path: k + "." + c, en: label(c), ar: label(c), type: type(p.properties[c]), required: (p.required || []).indexOf(c) > -1, src: {} }); });
				return;
			}
			var f = { path: k, en: label(k), ar: label(k), type: type(p), required: req.indexOf(k) > -1, src: {}, cls: p["x-repoio-classification"] || "" };
			if (f.type === "array") {
				var ip = (p.items || {}).properties || {}, ir = (p.items || {}).required || [];
				f.columns = Object.keys(ip).map(function (c) { return { path: c, en: label(c), ar: label(c), type: "text", required: ir.indexOf(c) > -1, src: {} }; });
				f.unique = p["x-repoio-unique"] || [];
				tables.push(f);
			} else { main.push(f); }
		});
		return [{ key: "identity", en: B.getText("p.group.main"), ar: B.getText("p.group.main"), fields: main }]
			.concat(address.length ? [{ key: "address", en: label("address"), ar: label("address"), fields: address }] : [])
			.concat(tables.length ? [{ key: "tables", en: B.getText("p.group.tables"), ar: B.getText("p.group.tables"), fields: tables }] : []);
	}

	function initials(s) { return String(s).split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join(""); }

	/* ---------------- adapters: API objects → the prototype's row shapes ---------------- */
	/* The change request flow of M1: one steward decision, then the mastering job applies the request (M7 brings designed
	   workflows). These are the platform's real steps, shown in the prototype's process flow. */
	var FLOW = "M1_STEWARD_APPROVAL",
		CR_STATUS = { Draft: "draft", Submitted: "inApproval", "In approval": "inApproval", Approved: "applying", Deployed: "applied", Rejected: "rejected", Withdrawn: "cancelled" },
		PRIO = { Low: "low", Medium: "normal", High: "high", Critical: "urgent" },
		CR_TYPE = { Create: "create", Change: "change", Deactivate: "status" };
	function request(cr) {
		var p = cr.payload || {}, u = cr.requester || {}, nf = nameField(cr.domain), status = CR_STATUS[cr.state] || cr.state,
			who = u.displayName || u.username || "";
		var r = { id: cr.crNumber, uuid: cr.id, version: cr.version, apiState: cr.state, template: tplId(cr.domain, CR_TYPE[cr.type]), tplVersion: 1,
			workflow: FLOW, wfVersion: "v1", domain: PLURAL(cr.domain), repo: cr.repository, record: cr.masterId || null,
			name: p[nf] || cr.masterId || cr.crNumber, nameEn: p[nf + "En"] || p[nf] || cr.masterId || cr.crNumber,
			requester: who, requesterId: u.id, submitted: minute(cr.createdAt), status: status, step: status === "applying" || status === "applied" ? 1 : 0,
			stepStarted: minute(cr.updatedAt), priority: PRIO[cr.priority] || "normal", reason: cr.reason || "", assignee: "",
			match: { state: "none" }, history: [{ at: minute(cr.createdAt), who: who, ev: "submitted" }], closed: OPEN_API.indexOf(cr.state) < 0 ? minute(cr.updatedAt) : "" };
		if (cr.type === "Create") { r.values = flat(p); } else { r.changes = Object.keys(flat(p)).map(function (k) { return { path: k, from: null, to: flat(p)[k] }; }); }
		return r;
	}
	var OPEN_API = ["Draft", "Submitted", "In approval", "Approved"];
	/* The payload as template paths: address children as "address.city" */
	function flat(p) {
		var out = {};
		Object.keys(p || {}).forEach(function (k) {
			if (k === "address" && p[k] && typeof p[k] === "object") { Object.keys(p[k]).forEach(function (c) { out["address." + c] = p[k][c]; }); } else { out[k] = p[k]; }
		});
		return out;
	}
	function nest(v) {
		var out = {};
		Object.keys(v || {}).forEach(function (k) {
			var x = v[k];
			if (x === "" || x === null || x === undefined || (Array.isArray(x) && !x.length)) { return; }
			if (Array.isArray(x)) { x = x.filter(function (r) { return r !== null && r !== ""; }).map(function (r) { if (r && typeof r === "object") { var o = {}; Object.keys(r).forEach(function (c) { if (c[0] !== "_" && r[c] !== "" && r[c] !== null) { o[c] = r[c]; } }); return o; } return r; }); }
			if (k.indexOf("address.") === 0) { out.address = out.address || {}; out.address[k.slice(8)] = x; } else if (k.indexOf("c:") !== 0) { out[k] = x; }
		});
		return out;
	}
	function tplId(d, type) { return "MODEL_" + String(d).toUpperCase() + "_" + String(type || "create").toUpperCase(); }
	function openByRecord() {
		var out = {};
		(C.getModel("requests").getProperty("/requests") || []).forEach(function (r) { if (OPEN_API.indexOf(r.apiState) > -1 && r.record) { out[r.record] = r; } });
		return out;
	}
	function row(d, x, open) {
		var nf = nameField(d), a = x.address || {}, o = {};
		Object.keys(x).forEach(function (k) { if (k !== "address") { o[k] = x[k]; } });
		Object.keys(a).forEach(function (k) { o[k] = a[k]; });
		return Object.assign(o, { id: x.masterId, name: x[nf] || x[snake(nf)] || x.masterId, nameEn: x[nf + "En"] || "",
			mobile: x.mobile1 || x.mobile || x.phone || "", state: a.stateId || x.region || "", stateName: a.stateId || "", city: a.city || "",
			territory: x.mainTerritoryId || "", series: x.seriesCode || "", banks: (x.banks || []).length, bankVerified: null,
			sources: (x.sourceKeys || []).map(sourceOf).filter(function (v, i, arr) { return arr.indexOf(v) === i; }),
			sourceKeys: x.sourceKeys || [], quality: pct(x.qualityScore), prob: null,
			status: open[x.masterId] ? "openCr" : "unchanged", lifecycle: x.status, changed: day(x.changedAt), changedBy: "", since: day(x.createdAt), image: "", rating: null, _api: x });
	}
/* An API model (openspec/changes/model-driven-mastering) in the shape Models & rules reads. Comparisons and blocking keys
	   come from the domain's catalogue; Splink weights are trained by the mastering job, not shown here yet. */
	function modelShape(d, repoKey, m, cat, repo) {
		var on = m.comparisons || [];  // empty: every comparison the attributes allow
		return { key: repoKey, apiId: m.id, apiStatus: m.status, en: m.name, ar: m.nameAr || m.name, icon: ICON[d], domain: PLURAL(d), repo: repoKey,
			descEn: m.description || "", descAr: m.description || "", status: m.status === "published" ? "active" : "draft", version: String(m.version),
			changed: day(m.updatedAt), owner: m.createdBy, published: repo && repo.modelApi ? repo.modelApi.version : null,
			attributes: JSON.parse(JSON.stringify(m.attributes || [])), required: (m.required || []).slice(),
			comparisons: (m.availableComparisons || []).map(function (c) { return { field: c.column, method: c.kind === "jw" ? "jw" : "exact", weight: null, on: !on.length || on.indexOf(c.column) > -1 }; }),
			blocking: (cat ? cat.blocking || [] : []).map(function (b) { return { fields: [b] }; }),
			training: { run: "", pairs: 0, stewardPairs: 0, since: 0, gate: { precision: null, recall: null }, eval: {} },
			segmentBy: "", segments: [],
			// the owner's match rules (openspec/changes/match-rules-in-model): roles, segments, separators, stopwords
			match: JSON.parse(JSON.stringify(m.match || {})),
			consolidation: { auto: true, autoMerge: m.autoMerge, review: m.review, learn: false },
			requestCheck: { stop: 0.9, review: 0.8, checks: [], staged: false },
survivorship: { priority: (m.sourcePriority || []).slice(), dqGate: true, stewardLock: true, tieBreak: "recent", backfill: false, groups: [], rules: [] },
			stats: { golden: repo ? repo.golden : 0, pairs: [], requests: [] }, impact: {} };
	}
	/* A source upload or a pull run as an orchestrator run of its job (Data jobs). Messages are what the control plane
	   knows of the run (ingest_batch and its row errors); the full log is the Airflow run (logUrl). */
	function run(b) {
		var at = local(b.submitted_at), end = b.finished_at ? local(b.finished_at) : "",
			pull = b.channel === "pull", status = b.status === "failed" ? "failed" : b.status !== "published" ? "running" : b.rejected_rows ? "succeededWithFailures" : "succeeded",
			src = pull ? "CorporateAccountCollection" : b.file_name || b.channel, tgt = "raw." + b.domain, url = b.run_url || "",
			msgs = [{ ts: at, cat: "info", key: "jr.m.started", args: [pull ? "pull" : "upload"], detail: url }];
		if (pull && b.file_name) { msgs.push({ ts: at, cat: "info", key: "jr.m.limit", args: [b.file_name], detail: "" }); }
		if (b.total_rows) { msgs.push({ ts: end || at, cat: "info", key: "jr.m.batch", args: [String(b.id).slice(0, 8), b.total_rows, pull ? "SAP C4C" : b.file_name || b.channel], detail: "" }); }
		if (b.accepted_rows) { msgs.push({ ts: end || at, cat: "info", key: "jr.m.publish", args: [b.accepted_rows, tgt], detail: "" }); }
		if (b.rejected_rows) { msgs.push({ ts: end || at, cat: "warning", key: "jr.m.rejected", args: [b.rejected_rows], detail: "" }); }
		if (b.error) { msgs.push({ ts: end || at, cat: "error", key: "jr.m.failed", args: [pull ? "pull" : "upload", b.error], detail: url }); }
		if (status === "failed") { msgs.push({ ts: end || at, cat: "error", key: "jr.m.failedLog", args: [], detail: url }); }
		else if (end) { msgs.push({ ts: end, cat: "info", key: "jr.m.done", args: [dur(at, end)], detail: "" }); }
		return { id: String(b.id).slice(0, 8).toUpperCase(), batchId: b.id, job: jobId(b), start: at, end: end,
			sec: end ? Math.max(0, Math.round((Date.parse(b.finished_at) - Date.parse(b.submitted_at)) / 1000)) : 0,
			status: status, launched: pull ? "schedule" : "manual", runAs: b.submitted_by,
			error: b.error || (b.rejected_rows ? b.rejected_rows + " rows rejected" : ""), runType: pull ? "pull" : "upload", params: { file: b.file_name || "" },
			dagRunId: url ? decodeURIComponent(url.replace(/.*\/runs\//, "")) : "", logUrl: url,
			// the pull DAG has one task, "pull"; an upload runs in the ingest API
			tasks: pull ? [{ id: "pull", status: status, start: at, sec: 0 }] : [{ id: "upload", status: status, start: at, sec: 0 }],
			objects: [{ src: src, tgt: tgt, load: pull ? (b.file_name ? "sample" : "delta") : "full", status: status, last: end || at,
				initOps: b.accepted_rows || 0, deltaOps: 0, records: b.accepted_rows || 0, rows: b.total_rows, rejected: b.rejected_rows }],
			messages: msgs, dq: [], quarantined: 0,
			rows: b.total_rows, accepted: b.accepted_rows, rejected: b.rejected_rows, file: b.file_name || "" };
	}
	/* A control-plane timestamp (UTC with offset) in the browser's time, as the pages show dates */
	function local(iso) {
		var t = new Date(iso);
		if (isNaN(t)) { return String(iso || "").replace("T", " ").slice(0, 19); }
		var z = function (n) { return ("0" + n).slice(-2); };
		return t.getFullYear() + "-" + z(t.getMonth() + 1) + "-" + z(t.getDate()) + " " + z(t.getHours()) + ":" + z(t.getMinutes()) + ":" + z(t.getSeconds());
	}
	function dur(a, b) {
		var s = Math.max(0, Math.round((Date.parse(b.replace(" ", "T") + "Z") - Date.parse(a.replace(" ", "T") + "Z")) / 1000));
		return s < 60 ? s + " s" : Math.floor(s / 60) + " min " + (s % 60) + " s";
	}
	/* Airflow's run state as Data jobs shows it */
	var AF_STATE = { success: "succeeded", failed: "failed", running: "running", queued: "queued", restarting: "running", up_for_retry: "running" };
	function afTime(t) { return t ? local(t) : ""; }
	function afTasks(a, fallback) {
		return (a.tasks || []).length ? a.tasks.map(function (t) {
			var s = afTime(t.start), e = afTime(t.end);
			return { id: t.taskId, status: AF_STATE[t.state] || (t.state ? "skipped" : "queued"), start: s, sec: s && e ? Math.max(0, Math.round((Date.parse(t.end) - Date.parse(t.start)) / 1000)) : 0 };
		}) : fallback;
	}
	/* A recorded run that Airflow also knows: Airflow's state wins (a run it killed, a batch still marked running) */
	function merge(x, a) {
		var st = AF_STATE[a.state];
		if (st && st !== x.status && !(st === "succeeded" && x.status === "succeededWithFailures")) {
			x.status = st;
			x.objects.forEach(function (o) { o.status = st; });
			if (st === "failed" && !x.messages.some(function (m) { return m.key === "jr.m.failedLog"; })) {
				x.messages.push({ ts: afTime(a.end) || x.start, cat: "error", key: "jr.m.failedLog", args: [], detail: x.logUrl });
			}
		}
		if (!x.end && a.end) { x.end = afTime(a.end); }
		x.launched = a.runType === "manual" ? "manual" : "schedule";
		x.tasks = afTasks(a, x.tasks);
	}
	/* An Airflow run Repo.io has no record of: it stopped before the pull wrote one (or is still waiting to start) */
	function airflowRun(j, a, base) {
		var at = afTime(a.start) || afTime(a.runAfter), end = afTime(a.end), st = AF_STATE[a.state] || "queued",
			url = base.replace(/\/+$/, "") + "/dags/" + encodeURIComponent(j.dagId) + "/runs/" + encodeURIComponent(a.dagRunId),
			msgs = [{ ts: at, cat: "info", key: "jr.m.afRun", args: [a.dagRunId], detail: url }];
		if (st === "failed") { msgs.push({ ts: end || at, cat: "error", key: "jr.m.afOnly", args: [], detail: url }); }
		if (st === "queued") { msgs.push({ ts: at, cat: "info", key: "jr.m.afQueued", args: [], detail: "" }); }
		return { id: "AF" + hash8(a.dagRunId), batchId: "", job: dagJobId(j), start: at, end: end,
			sec: a.start && a.end ? Math.max(0, Math.round((Date.parse(a.end) - Date.parse(a.start)) / 1000)) : 0,
			status: st, launched: a.runType === "manual" ? "manual" : "schedule", runAs: "airflow",
			error: st === "failed" ? "Failed in Airflow before Repo.io recorded the run" : "", runType: "pull", params: { file: (a.conf || {}).max_records ? "first " + a.conf.max_records + " records" : "" },
			dagRunId: a.dagRunId, logUrl: url, tasks: afTasks(a, [{ id: "pull", status: st, start: at, sec: 0 }]),
			objects: [{ src: j.source === "c4c" ? "CorporateAccountCollection" : j.source, tgt: "raw." + j.domain, load: "delta", status: st, last: end || at, initOps: 0, deltaOps: 0, records: 0, rows: 0, rejected: 0 }],
			messages: msgs, dq: [], quarantined: 0, rows: 0, accepted: 0, rejected: 0, file: "" };
	}
	/* A short stable id for an Airflow run id (the run page's address) */
	function hash8(t) {
		var h = 2166136261;
		for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
		return ("0000000" + h.toString(16)).slice(-8).toUpperCase();
	}
	/* The job of an Airflow DAG: <domain>__<repository>__<kind>__<name>, source from its source:… tag */
	function dagSource(j) { var t = (j.tags || []).filter(function (x) { return x.indexOf("source:") === 0; })[0]; return t ? t.slice(7) : j.dagId.split("__")[3].split("_")[0]; }
	function dagJobId(j) { return j.domain + "_" + dagSource(j) + "_pull"; }
function jobId(b) { return b.domain + "_" + b.source_system + "_" + (b.channel === "pull" ? "pull" : "upload"); }
	/* One job per (domain, source, channel) that has run: console uploads and the C4C pull DAG */
	function jobs(list, dagList) {
		var seen = {};
		// a pull job is listed once its DAG exists in Airflow, before its first run; the DAG's own facts come first
		var all = (dagList || []).map(function (j) { return { domain: j.domain, source_system: dagSource(j), channel: "pull", _dag: j }; }).concat(list);
		all.forEach(function (b) {
			var k = jobId(b), d = b.domain, src = b.source_system, pull = b.channel === "pull", name = SOURCE_NAMES[src] || src, repo = repoName(d),
				dag = b._dag, parts = dag ? dag.dagId.split("__") : null;
			if (seen[k] || !NAME[d]) { return; }
			seen[k] = { id: k, kind: "ingest", orch: pull ? "airflow" : "upload", entity: d, title_en: NAME[d][1] + " · " + name + (pull ? " pull" : " upload"),
				title_ar: NAME[d][0] + " · " + (pull ? "سحب " : "رفع ") + name, source: name, conn: pull ? (src === "c4c" ? "C4C" : src.toUpperCase()) : "FILE_UPLOADS",
				srcObj: pull ? (src === "c4c" ? "CorporateAccountCollection" : src) : "Sheet", target: "raw." + d, topic: "raw." + d,
				cron: pull ? "*/15 * * * *" : "", freq_en: pull ? (dag && dag.schedule) || "Every 15 minutes" : "On upload",
				freq_ar: pull ? "كل 15 دقيقة" : "عند الرفع", delta: pull ? "ChangedOn" : "", owner: "", exp: 60,
				paused: dag ? dag.paused : null, nextRun: dag && dag.nextRun ? local(dag.nextRun) : "",
				dagId: pull ? (dag ? dag.dagId : "customer__customer-master__sync__c4c_customer_pull") : "", repo: repo,
				// ADR-0005 folders: the DAG's own <domain>/<repository>/<kind>
				folder: parts ? parts[0] + "/" + parts[1].replace(/-/g, "_") + "/" + parts[2] : d + "/" + (repo || d).replace(/-/g, "_") + (pull ? "/sync" : "/upload") };
		});
		return Object.keys(seen).map(function (k) { return seen[k]; });
	}
	/* A possible duplicate pair (matched.<domain>_pairs) as the review queue's item */
	function pair(d, p) {
		var rec = function (x) {
			return { id: x.masterId || x.sourceKey, source: x.sourceSystem || (x.kind === "golden" ? "golden" : ""), name: x.name || "", mobile_1: x.phone || "", changed: "" };
		};
		var since = day(p.createdAt), age = since ? Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 864e5)) : 0;
		return { id: p.pairId, kind: "pair", repo: repoName(d), domain: d, segment: "", prob: p.probability === null ? 0 : p.probability, weight: p.weight === null ? 0 : p.weight,
			parts: [], records: [rec(p.left), rec(p.right)], survivor: p.right.kind === "golden" ? 1 : 0, run: "", age: age, since: since, assigned: "", risks: [],
			state: p.pendingAction ? "second" : "open", pending: p.pendingAction || "", owner: "", model: p.modelVersion, uids: [p.left.uid, p.right.uid] };
	}
	/* A quarantined source record (quarantine.<domain>) */
	/* The quarantine list comes in pages; total, byRule and oldest count every held record. */
	var QPAGE = 50;
	function qTotal(r, d) {
		var items = (r && r.items) || [];
		return { total: r && typeof r.total === "number" ? r.total : items.length, byRule: (r && r.byRule) || {}, bySource: (r && r.bySource) || {},
			oldest: (r && r.oldest) || "", repo: repoName(d) };
	}
	function held(d, q) {
		var fails = Array.isArray(q.dqFailures) ? q.dqFailures : [];
		return { id: q.sourceKey, repo: repoName(d), domain: d, source: q.sourceSystem, sourceKey: q.sourceKey, rule: fails[0] || "", also: fails.slice(1),
			record: { id: "", source: q.sourceSystem, name: q.name || q.sourceId, changed: day(q.receivedAt) }, run: q.batchId ? String(q.batchId).slice(0, 8).toUpperCase() : "",
			held: minute(q.receivedAt), status: q.pendingAction ? (q.pendingAction === "discard" ? "pendingDiscard" : "pendingWaive") : "held", attempts: 1, pending: q.pendingAction || "" };
	}
	function audit(e) {
		var area = e.area === "access" ? "auth" : e.area === "request" ? "data" : "data";
		return { at: String(e.at || "").replace(" ", "T").slice(0, 19), actor: e.actor, area: area, action: e.area === "access" ? e.action : "update",
			type: e.area === "access" ? "session" : e.area === "request" ? "request" : "record", object: e.object, en: (e.action || "") + (e.detail ? " · " + e.detail : ""),
			ar: (e.action || "") + (e.detail ? " · " + e.detail : ""), ip: "", result: e.success === false ? "failed" : "ok" };
	}

	/* ---------------- the golden record page: one record with its sources and change log ---------------- */
	function record(d, id) {
		return Promise.all([api.get("api/v1/goldenRecords/" + d + "/" + encodeURIComponent(id)), C.getModel("golden").dataLoaded()]).then(function (r) {
			var x = r[0], g = C.getModel("golden"), name = repoName(d), rd = g.getProperty("/repos/" + name) || { rows: [], details: {}, kpis: [], total: 0 },
				open = openByRecord(), rec = row(d, x.record, open), sources = x.sources || [], flat = flatten(x.record),
				cr = (C.getModel("requests").getProperty("/requests") || []).filter(function (q) { return q.record === id; });
			var lastBy = {};
			(x.changes || []).slice().reverse().forEach(function (c) { lastBy[snake(c.field)] = c; });
			var prov = Object.keys(flat).map(function (col) {
				var c = lastBy[col] || {};
				return { col: col, value: flat[col], source: sourceOf(c.sourceKey) || (rec.sources[0] || ""), rule: "sourcePriority", version: x.record.ruleVersion || "",
					at: day(c.changedAt || x.record.changedAt), locked: false, candidates: sources.length };
			});
			var details = { prov: prov, relationships: [], dq: [], requests: cr.map(function (q) { return { id: q.id, status: q.status, type: q.type }; }), review: null,
				sourceRows: sources.map(function (s) {
					return { source: s.sourceSystem, table: "staged." + d, key: s.sourceId || s.sourceKey, prob: null, synced: minute(s.receivedAt), method: s.method,
						dq: s.dqFailures || [], values: flatten(s) };
				}),
				history: (x.changes || []).map(function (c) {
					var src = sourceOf(c.sourceKey);
					return { at: minute(c.changedAt), col: snake(c.field), old: c.oldValue === null ? "" : c.oldValue, new: c.newValue === null ? "" : c.newValue,
						source: src, rule: src === "steward" ? "steward" : "sourcePriority", version: c.ruleVersion || "", cr: src === "steward" ? String(c.sourceKey).split(":")[1] : "" };
				}) };
			var rows = rd.rows.filter(function (q) { return q.id !== id; }).concat([rec]), dets = Object.assign({}, rd.details);
			dets[id] = details;
			g.setProperty("/repos/" + name, Object.assign({}, rd, { rows: rows, details: dets }));
			return rec;
		});
	}
	/* A record or source row as snake_case columns (address flattened), the way the record page names attributes */
	function flatten(o) {
		var out = {}, skip = { masterId: 1, sourceKeys: 1, qualityScore: 1, status: 1, ruleVersion: 1, modelVersion: 1, version: 1, createdAt: 1, changedAt: 1, masked: 1,
			sourceKey: 1, sourceSystem: 1, sourceId: 1, receivedAt: 1, dqFailures: 1, method: 1 };
		Object.keys(o || {}).forEach(function (k) {
			if (skip[k]) { return; }
			var v = o[k];
			if (k === "address" && v && typeof v === "object") { Object.keys(v).forEach(function (c) { out[snake(c)] = v[c] === null ? "" : v[c]; }); return; }
			if (Array.isArray(v)) { out[snake(k)] = v.map(function (e) { return e && typeof e === "object" ? Object.values(e).filter(Boolean).join(" / ") : e; }).join(", "); return; }
			out[snake(k)] = v === null || v === undefined ? "" : v;
		});
		return out;
	}

	function session() {
		if (me) { return Promise.resolve(me); }
		return api.get("api/v1/auth/me").then(function (m) { me = m; return m; }).catch(function () { return null; });
	}

function refresh(names) { return Promise.all(names.map(function (n) { return load(n, true); })); }

	var waits = 0, navAt = 0, navHooked = false;
	function waiting(p) {
		var root = C && C.getRootControl && C.getRootControl(), box = root && root.byId && root.byId("pageContainer");
		if (!box) { return; }
		if (!navHooked && C.getRouter) { navHooked = true; C.getRouter().attachRouteMatched(function () { navAt = Date.now(); }); navAt = Date.now(); }
		// only a page being opened waits under the indicator; a read a page starts later (a dialog, a refresh) does not hide it
		if (Date.now() - navAt > 1500) { return; }
		waits++;
		box.setBusyIndicatorDelay(200);
		box.setBusy(true);
		// the page under it stays hidden until its data is in and it has drawn: it appears once, in its final layout,
		// instead of strips, filters and tables moving while it fills (a hidden page keeps its size, so nothing jumps)
		box.addStyleClass("repoioFirstLoad");
		var done = function () {
			waits = Math.max(0, waits - 1);
			if (waits) { return; }
			box.setBusy(false);
			Settle(box.getDomRef(), function () { if (!waits) { box.removeStyleClass("repoioFirstLoad"); } });
		};
		p.then(done, done);
	}

	function load(name, force) {
		var s = state[name] || (state[name] = {});
		if (!LOAD[name]) { return Promise.resolve(); }
		if (!force && s.p && (s.pending || Date.now() - s.at < STALE_MS)) { return s.p; }
		// p1-trial B18: older data is shown at once and read again in the background (the bound lists update when it
		// arrives); a page no longer waits on every API, Trino included, each time it opens. Actions that change data
		// still wait for the fresh copy (refresh / reload).
		if (!force && s.p && s.at) { var shown = s.p; load(name, true); return shown; }
		s.pending = true;
		var first = !s.at;
		s.changed = false;
		s.p = Promise.resolve().then(LOAD[name]).catch(function () { /* the page shows its empty state */ })
			.then(function () {
				s.pending = false; s.at = Date.now();
				// pages that copy a model into their own view state rebuild on this (e.g. Data jobs after a background read);
				// a read that changed nothing says nothing
				if (first || s.changed) { sap.ui.getCore().getEventBus().publish("repoio", "loaded", { name: name }); }
			});
		return s.p;
	}

	return {
		/* One golden record in the shape the request forms read (templates>/records), for a record that is not among the
		   ones the console read at start (the list pages from the server). */
		formRecord: function (domain, id) {
			var d = String(domain).replace(/s$/, "");
			return api.get("api/v1/goldenRecords/" + d + "/" + encodeURIComponent(id)).then(function (x) {
				var r = row(d, x.record, openByRecord()), o = flat(x.record || {});
				o.id = r.id; o.name = r.name; o.nameEn = r.nameEn;
				return o;
			});
		},
		/* One page of a domain's review pairs, filtered on the server. */
		pairsPage: function (domain, offset, limit, filters) {
			return api.get("api/v1/stewardship/" + domain + "/pairs", Object.assign({ limit: limit || QPAGE, offset: offset }, filters || {})).then(function (r) {
				return { items: (r.items || []).map(function (p) { return pair(domain, p); }), totals: { total: r.total || 0, byBand: r.byBand || {}, byAge: r.byAge || {},
					pending: r.pendingCount || 0, repo: repoName(domain) } };
			});
		},
		/* One page of a domain's golden records, filtered on the server (rows in the list's shape). */
		goldenPage: function (domain, params) {
			return api.get("api/v1/goldenRecords/" + domain, params).then(function (r) {
				var open = openByRecord();
				return { rows: (r.items || []).map(function (x) { return row(domain, x, open); }), total: r.total || 0, tabTotal: r.tabTotal,
					openCount: r.openCount || 0, facets: r.facets || {}, bySource: r.bySource || {}, byQuality: r.byQuality || {} };
			});
		},
		/* Master IDs of the domain's records with an open change request. */
		openRecords: function () { return Object.keys(openByRecord()); },
		/* The next page of a domain's held records, after the ones already shown. */
		quarantinePage: function (domain, offset, limit, filters) {
			return api.get("api/v1/stewardship/" + domain + "/quarantine", Object.assign({ limit: limit || QPAGE, offset: offset }, filters || {})).then(function (r) {
				return { items: (r.items || []).map(function (q) { return held(domain, q); }), totals: qTotal(r, domain) };
			});
		},
		/* Create the shared models (config from the manifest merged into the empty shapes) and make dataLoaded() wait for the APIs;
		   while a page waits for a model's first read, the page area shows a loading indicator (every page, without each
		   page doing it: an empty page that is still loading reads as "no data") */
		attach: function (oComponent) {
			C = oComponent;
			Object.keys(SHAPES).forEach(function (name) {
				var m = C.getModel(name), base = SHAPES[name]();
				if (!m) { m = new JSONModel(base); C.setModel(m, name); } else {
					m.dataLoaded().then(function () { var d = m.getData() || {}; Object.keys(base).forEach(function (k) { if (d[k] === undefined) { d[k] = base[k]; } }); m.setData(d); });
				}
				var orig = m.dataLoaded.bind(m);
				m.dataLoaded = function () {
					var first = !(state[name] && state[name].at), p = orig().then(function () { return load(name); });
					if (first) { waiting(p); }
					return p;
				};
			});
		},
		/* After sign-in (or sign-out) everything is read again for the new session */
		reset: function () { me = null; state = {}; },
		reload: function (name) { return load(name, true); },
		record: function (domain, id) { return record(domain, id); },
		/* A request from a template form (util/templates values) → POST /api/v1/changeRequests, then submit */
		createRequest: function (tpl, values, recordId, submit) {
			var d = String(tpl.domain).replace(/s$/, ""), type = { create: "Create", change: "Change", status: "Deactivate" }[tpl.type] || "Create",
body = { type: type, repository: repoName(d), priority: "Medium", payload: type === "Deactivate" ? {} : nest(values) };
			if (!body.repository) { return Promise.reject({ detail: C.bundle.getText("p.noRepo") }); }
			if (recordId) { body.masterId = recordId; }
			if (type === "Deactivate") { body.reason = values["c:reason"] || ""; }
			return api.post("api/v1/changeRequests", body).then(function (r) {
				var cr = r.body;
				return (submit === false ? Promise.resolve() : api.post("api/v1/changeRequests/" + cr.id + "/submit", {}, api.ifMatch(cr.version)))
					.then(function () { return load("requests", true); }).then(function () { return cr; });
			});
		},
/* One file to /ingest/v1/{domain}/files as it is: the source system's name and the column that identifies a record */
		upload: function (domain, source, file, name, key, limit, replace) {
			var fd = new FormData();
			fd.append("file", file, name);
			return api.post("ingest/v1/" + domain + "/files?source=" + encodeURIComponent(source) + (key ? "&key=" + encodeURIComponent(key) : "") +
				(limit ? "&limit=" + limit : "") + (replace ? "&replace=true" : ""), fd)
				.then(function (r) { return refresh(["runs", "data", "sync"]).then(function () { return r.body; }); });
		},
		/* The user's configuration (openspec/changes/model-driven-mastering): repositories, models, Data sync flows */
		createRepository: function (body) {
			return api.post("api/v1/repositories", body).then(function (r) { return refresh(["data", "sync", "rules"]).then(function () { return r.body; }); });
		},
		/* Save a model from Models & rules: a draft is updated, a published model gets version N+1; publish assigns it */
		saveModel: function (m, publish) {
			var D = C.getModel("data").getProperty("/repos") || {}, repo = D[m.repo] || {}, body = { repositoryId: repo.apiId, name: m.en, nameAr: m.ar, description: m.descEn,
				attributes: (m.attributes || []).map(function (a) { return { name: a.name, en: a.en || null, ar: a.ar || null, type: a.type, sensitivity: a.sensitivity, mask: a.mask }; }),
				// every comparison on is sent as none listed, so a comparison a new attribute allows starts on
				required: m.required, comparisons: (m.comparisons || []).every(function (c) { return c.on; }) ? [] :
					(m.comparisons || []).filter(function (c) { return c.on; }).map(function (c) { return c.field; }),
				autoMerge: m.consolidation.autoMerge, review: m.consolidation.review, sourcePriority: (m.survivorship || {}).priority || [],
				match: m.match || {} };
			var save = m.apiId && m.apiStatus === "draft" ? api.put("api/v1/models/" + m.apiId, body) : api.post("api/v1/models", body);
			return save.then(function (r) {
				return publish ? api.post("api/v1/models/" + r.body.id + "/publish", {}) : r;
			}).then(function (r) {
				// p1-trial B13: a draft change touches only the model and the mapping targets; the golden lists (Trino) and
				// the repository stats change only when a model is created or published
				var created = !(m.apiId && m.apiStatus === "draft");
				return refresh(publish ? ["data", "sync", "rules", "golden"] : created ? ["data", "sync", "rules"] : ["rules", "sync"])
					.then(function () { return r.body; });
			});
		},
		/* What a saved model's match rules would do on the staged records: stopword suggestions and the cost of each key */
		/* Re-matching with a model version (openspec/changes/rematch-with-model): the domain's latest run (null: none) */
		/* Training a draft's match weights (openspec/changes/match-training): its latest run (null: none) */
		training: function (apiId) { return api.getQuiet("api/v1/models/" + apiId + "/train"); },
		trainingStart: function (apiId) { return api.post("api/v1/models/" + apiId + "/train").then(function (r) { return r.body; }); },
		rematch: function (apiId) { return api.getQuiet("api/v1/models/" + apiId + "/rematch"); },
		rematchStart: function (apiId) { return api.post("api/v1/models/" + apiId + "/rematch").then(function (r) { return r.body; }); },
		rematchCancel: function (runId) { return api.post("api/v1/rematch/" + runId + "/cancel").then(function (r) { return r.body; }); },
		rematchApply: function (runId) { return api.post("api/v1/rematch/" + runId + "/apply").then(function (r) { return r.body; }); },
		matchProfile: function (apiId, share) {
			return api.get("api/v1/models/" + apiId + "/match-profile", share ? { share: share } : undefined);
		},
		/* Save a Data sync flow (one source object per flow), then optionally deploy it */
		saveFlow: function (f, deploy) {
			var D = C.getModel("data").getProperty("/repos") || {}, repo = D[f.repo] || {}, o = f.objects[0] || {},
				body = { repositoryId: repo.apiId, name: f.en || f.ar, sourceSystem: String(o.source || "").split(".").slice(1).join("."), keyField: o.keyField || null, mapping: o.mapping || {},
					filters: (o.filters || []).map(function (x) { return { col: x.col, op: x.op, val: String(x.val || ""), val2: x.op === "between" ? String(x.val2 || "") : null }; }) };
			var save = f.apiId ? api.put("api/v1/flows/" + f.apiId, body) : api.post("api/v1/flows", body);
			return save.then(function (r) {
				return deploy ? api.post("api/v1/flows/" + r.body.id + "/deploy", {}) : r;
			}).then(function (r) { return refresh(["data", "sync", "rules"]).then(function () { return r.body; }); });
		},
		deployFlow: function (apiId) {
			return api.post("api/v1/flows/" + apiId + "/deploy", {}).then(function (r) { return refresh(["data", "sync"]).then(function () { return r.body; }); });
		},
		/* A steward decision on a pair (confirm | reject) or a quarantined record (release | discard), applied by the mastering job */
		steward: function (domain, kind, target, action, comment) {
			var path = kind === "pair" ? "pairs" : "quarantine";
			return api.post("api/v1/stewardship/" + domain + "/" + path + "/" + encodeURIComponent(target), { action: action, comment: comment || null })
				.then(function () { return load("stewardship", true); });
		},
		/* Users: import (dry run or commit), roles, password reset — the Admin APIs */
		importUsers: function (text, commit) {
			return api.upload("api/v1/users/import" + (commit ? "?commit=true" : ""), new Blob([text], { type: "text/csv" })).then(function (r) {
				return commit ? load("users", true).then(function () { return r.body; }) : r.body;
			});
		},
		setRoles: function (userId, roles) { return api.put("api/v1/users/" + userId + "/roles", { roles: roles }).then(function () { return load("users", true); }); },
		resetPassword: function (userId) { return api.post("api/v1/users/" + userId + "/resetPassword", {}).then(function (r) { return r.body; }); },
		/* Connections (ADR-0030): settings to the registry, credentials to the secret store, a test as the last check */
		saveConnection: function (apiId, body) {
			return (apiId ? api.put("api/v1/connections/" + apiId, body) : api.post("api/v1/connections", body))
				.then(function (r) { return refresh(["data"]).then(function () { return r.body; }); });
		},
		testConnection: function (apiId) {
			return api.post("api/v1/connections/" + apiId + "/test", {}).then(function (r) { return refresh(["data"]).then(function () { return r.body; }); });
		},
		deleteConnection: function (apiId) { return api.del("api/v1/connections/" + apiId).then(function () { return refresh(["data"]); }); },
		/* The Create user form (p1-trial): the account and its one-time temporary password */
		createUser: function (values) {
			return api.post("api/v1/users", values).then(function (r) { return load("users", true).then(function () { return r.body; }); });
		},
		userHistory: function (userId) { return api.get("api/v1/users/" + userId + "/history"); },
		/* approve | reject | withdraw | submit on the request with the version the page loaded */
		act: function (crNumber, action, comment) {
			var r = (C.getModel("requests").getProperty("/requests") || []).filter(function (x) { return x.id === crNumber; })[0];
			if (!r) { return Promise.reject({ detail: "No such request." }); }
			return api.post("api/v1/changeRequests/" + r.uuid + "/" + action, comment ? { comment: comment } : {}, api.ifMatch(r.version))
				.then(function () { return load("requests", true); });
		},
		/* The request's append-only history in the prototype's event names */
		history: function (crNumber) {
			var reqs = C.getModel("requests"), list = reqs.getProperty("/requests") || [], i = -1;
			list.forEach(function (x, k) { if (x.id === crNumber) { i = k; } });
			if (i < 0) { return Promise.resolve(); }
			var EV = { Submitted: "submitted", Approved: "approved", Rejected: "rejected", Withdrawn: "cancelled", Deployed: "applied", Draft: "created" };
			return api.get("api/v1/changeRequests/" + list[i].uuid + "/history").then(function (h) {
				reqs.setProperty("/requests/" + i + "/history", (h || []).map(function (e) {
					return { at: minute(e.at), who: (e.actor && (e.actor.displayName || e.actor.username)) || "", ev: EV[e.toState] || "submitted", step: e.toState === "Approved" || e.toState === "Rejected" ? "review" : undefined,
						note: e.comment || "" };
				}));
			}).catch(function () { /* keep what is shown */ });
		},
domainOfRepo: function (repo) { var r = (C.getModel("data").getProperty("/repos") || {})[repo]; return r ? r.domainKey : String(repo || "").replace(/-master$/, ""); },
		repoOfDomain: repoName,
		/* The repository of a golden record, from its master ID (GR-C-… is a customer); the console does not hold every record */
		repoOfRecord: function (id) {
			var m = /^GR-([A-Z])-/.exec(String(id || "")), d = m && { C: "customer", V: "vendor", P: "product", E: "employee" }[m[1]];
			return d ? repoName(d) : "";
		},
		/* A source table's own page: its counts read live and the latest records profiled (the catalog leaves this out,
		   console-read-path) */
		profileTable: function (sys, d) {
			return api.get("api/v1/domains/" + d + "/source-tables", { system: sys, profile: true }).then(function (r) {
				var t = (r || [])[0], M = C.getModel("tables");
				if (t) { M.setProperty("/tables/" + sys + ".raw." + d, tableEntry(C.getModel("data").getData(), d, t, tableOwner(d, sys))); }
			}).catch(function () { /* the catalog's entry stays */ });
		},
		singular: function (plural) { return String(plural || "").replace(/s$/, ""); }
	};
});
