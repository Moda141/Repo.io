sap.ui.define([
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api"
], function (JSONModel, api) {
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
		NAME = { customer: ["العملاء", "Customer"], vendor: ["الموردون", "Vendor"], product: ["المنتجات", "Product"], author: ["المؤلفون", "Author"],
			employee: ["الموظفون", "Employee"], store: ["المنافذ", "Store"] },
		NAME_FIELD = { product: "title" },
		SOURCE_NAMES = { c4c: "SAP C4C", excel: "Excel", steward: "Change request", erp: "SAP ERP", s4: "SAP S/4HANA" },
		STALE_MS = 15000;

	/* Empty shapes: every list empty, every lookup empty — what the pages read before (or without) data */
	var SHAPES = {
		data: function () { return { domains: [], repos: {}, sources: {}, connections: [], trend: [], target: null, ontology: { nameEn: "", nameAr: "", prefix: "", ns: "", versions: [], concepts: [], relations: [], records: [], links: [] }, workflow: { templates: [], rules: [] } }; },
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
		sync: function () { return { flows: [], source: {}, entities: {}, catalog: {}, containers: {}, entitiesByDomain: {} }; },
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
	function repoName(d) { return d + "-master"; }
	function nameField(d) { return NAME_FIELD[d] || "name"; }
	function pct(x) { return x === null || x === undefined ? null : Math.round(x * 1000) / 10; }
	function qState(q) { return q === null ? "None" : q >= 90 ? "Success" : q >= 75 ? "Warning" : "Error"; }

	var C, state = {}, me = null;

	function setData(name, patch) {
		var m = C.getModel(name);
		m.setData(Object.assign(m.getData() || {}, patch));
	}

	/* ---------------- loaders: one per model, each fills the prototype's shape from the APIs ---------------- */
	var LOAD = {
		data: function () {
			return Promise.all([api.get("api/v1/repositories"), Promise.all(DOMAINS.map(function (d) {
				return api.get("api/v1/goldenRecords/" + d + "/stats").catch(function () { return null; });
			}))]).then(function (r) {
				var repos = {}, byDomain = {};
				(r[0] || []).forEach(function (x) {
					var s = r[1][DOMAINS.indexOf(x.domain)] || {}, q = pct(s.avgQuality);
					byDomain[x.domain] = (byDomain[x.domain] || []).concat([x.name]);
					repos[x.name] = { id: x.name, domainId: PLURAL(x.domain), domainName: NAME[x.domain][0], name: x.displayName || x.name, nameAr: x.displayNameAr,
						code: x.name.toUpperCase().replace(/-/g, "_"), status: x.status === "active" ? "Deployed" : x.status, statusKey: x.status === "active" ? "deployed" : x.status,
						healthState: s.quarantined ? "Warning" : "Success", healthKey: s.quarantined ? "attention" : "healthy", owners: [], tags: [], model: "",
						golden: s.total || 0, quality: q, qualityState: qState(q), deployed: "", sourceIds: x.domain === "customer" ? ["c4c", "excel"] : ["excel"],
						cap: 0, pipes: 2, flow: [], goldenRecords: [], sourceRows: [], idPrefix: x.idPrefix, lastChange: minute(s.lastChange), stats: s };
				});
				var domains = DOMAINS.map(function (d, i) {
					var s = r[1][i] || {}, q = pct(s.avgQuality), names = byDomain[d] || [];
					return { id: PLURAL(d), key: d, name: NAME[d][0], en: NAME[d][1], nameEn: NAME[d][1], color: COLOR[d], icon: ICON[d], desc: "", descEn: "", owner: "",
						team: "", teamAr: "", updated: day(s.lastChange), repos: names, repoCount: names.length, golden: s.total || 0, quality: q, qualityState: qState(q),
						sourceCount: d === "customer" ? 2 : 1, statusCounts: { deployed: names.length, draft: 0, archived: 0 },
						repoNames: names.map(function (n) { return { id: n, name: repos[n].name, healthState: repos[n].healthState, healthKey: repos[n].healthKey, golden: repos[n].golden }; }) };
				});
				var sources = {};
				Object.keys(SOURCE_NAMES).forEach(function (k) { sources[k] = { id: k, name: SOURCE_NAMES[k], tables: [], schemas: 0 }; });
				// The two channels that exist before the connections hub (M9): console uploads (CSV / Excel) and the SAP C4C pull
				var connections = [
					{ id: "FILE_UPLOADS", name: "رفع ملفات CSV / Excel", nameEn: "CSV / Excel uploads", type: "file", owner: "", changed: "", state: "active", lastSync: "", syncState: "None",
						props: { format: "csv", delimiter: "comma", encoding: "utf8", header: true, method: "console", maxSize: "100" },
						desc: "Source records uploaded from the console: an Excel sheet for every domain, a C4C account export for customers.",
						descAr: "سجلات مصدر تُرفع من الواجهة: ملف Excel لكل المجالات، وملف تصدير حسابات C4C للعملاء.", health: { checked: "", ok: true, ms: 0 }, history: [] },
					{ id: "C4C", name: "SAP C4C", nameEn: "SAP C4C", type: "c4c", owner: "", changed: "", state: "active", lastSync: "", syncState: "None",
						props: { url: "${C4C_BASE_URL}", service: "c4codataapi", auth: "basic", user: "${C4C_USERNAME}", mode: "pull", schedule: "airflow", writeback: false },
						desc: "Customer accounts pulled by the Airflow DAG once C4C_BASE_URL, C4C_USERNAME and C4C_PASSWORD are set (Docker environment).",
						descAr: "حسابات العملاء تُسحب بواسطة Airflow بعد ضبط C4C_BASE_URL وC4C_USERNAME وC4C_PASSWORD (بيئة Docker).", health: { checked: "", ok: null, ms: 0 }, history: [] }
				];
				setData("data", { domains: domains, repos: repos, sources: sources, connections: connections });
			});
		},
		golden: function () {
			return Promise.all([C.getModel("data").dataLoaded(), C.getModel("requests").dataLoaded()]).then(function () {
				return Promise.all(DOMAINS.map(function (d) {
					return api.get("api/v1/goldenRecords/" + d, { limit: 500 }).then(function (r) { return r; }).catch(function () { return null; });
				}));
			}).then(function (lists) {
				var g = C.getModel("golden"), repos = Object.assign({}, g.getProperty("/repos") || {}),
					open = openByRecord(), dataRepos = C.getModel("data").getProperty("/repos") || {};
				DOMAINS.forEach(function (d, i) {
					var r = lists[i], name = repoName(d), prev = repos[name] || {}, s = (dataRepos[name] || {}).stats || {};
					if (!r) { return; }
					var multi = (r.items || []).filter(function (x) { return (x.sourceKeys || []).length > 1; }).length;
					repos[name] = { total: r.total, details: prev.details || {}, lineage: null,
						rows: (r.items || []).map(function (x) { return row(d, x, open); }),
						kpis: [{ key: "records", value: r.total }, { key: "quality", value: pct(s.avgQuality), unit: "%" },
							{ key: "multiSource", value: r.items && r.items.length ? Math.round(multi * 100 / r.items.length) : 0, unit: "%" },
							{ key: "review", value: s.openPairs || 0 }] };
				});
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
			return session().then(function (m) {
				var name = m ? m.user.displayName || m.user.username : "", roles = m ? m.roles || [] : [], access = {};
				if (roles.indexOf("STEWARD") > -1 || roles.indexOf("ADMIN") > -1) { DOMAINS.forEach(function (d) { access[repoName(d)] = { users: [name], teams: [] }; }); }
				// The user list is an Admin API; everyone else keeps the empty directory
				return (roles.indexOf("ADMIN") > -1 ? api.get("api/v1/users").catch(function () { return []; }) : Promise.resolve([])).then(function (list) {
					var teams = {}, employees = [], users = [];
					(list || []).forEach(function (u) {
						var id = u.employeeId || u.username;
						if (u.teamId) { teams[u.teamId] = 1; }
						employees.push({ id: id, name: u.displayNameAr || u.displayName || u.username, nameEn: u.displayName || u.username, email: u.email || u.username,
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
		runs: function () {
			return api.get("ingest/v1/batches").then(function (list) {
				setData("runs", { now: nowText().replace(" ", " ") + ":00", runs: (list || []).map(run), jobs: jobs(list || []) });
			}).catch(function () { setData("runs", { runs: [], jobs: jobs([]) }); });
		},
		stewardship: function () {
			return session().then(function (m) {
				return Promise.all(DOMAINS.map(function (d) {
					return Promise.all([api.get("api/v1/stewardship/" + d + "/pairs").catch(function () { return { items: [] }; }),
						api.get("api/v1/stewardship/" + d + "/quarantine").catch(function () { return { items: [] }; })]);
				})).then(function (r) {
					var pairs = [], quarantine = [];
					DOMAINS.forEach(function (d, i) {
						pairs = pairs.concat((r[i][0].items || []).map(function (p) { return pair(d, p); }));
						quarantine = quarantine.concat((r[i][1].items || []).map(function (q) { return held(d, q); }));
					});
					setData("stewardship", { me: m ? m.user.displayName || m.user.username : "", pairs: pairs, quarantine: quarantine });
				});
			});
		},
		admin: function () {
			return api.get("api/v1/audit", { limit: 500 }).then(function (list) {
				setData("admin", { now: nowText(), audit: (list || []).map(audit) });
			}).catch(function () { setData("admin", { audit: [] }); });
		},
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
	var NAV = { customer: "goldenCustomers", vendor: "goldenVendors", product: "goldenProducts", author: "goldenAuthors", employee: "goldenEmployees", store: "goldenStores" };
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
		return Object.assign(o, { id: x.masterId, name: x[nf] || x.masterId, nameEn: x[nf + "En"] || "",
			mobile: x.mobile1 || x.mobile || x.phone || "", state: a.stateId || x.region || "", stateName: a.stateId || "", city: a.city || "",
			territory: x.mainTerritoryId || "", series: x.seriesCode || "", banks: (x.banks || []).length, bankVerified: null,
			sources: (x.sourceKeys || []).map(sourceOf).filter(function (v, i, arr) { return arr.indexOf(v) === i; }),
			sourceKeys: x.sourceKeys || [], quality: pct(x.qualityScore), prob: null,
			status: open[x.masterId] ? "openCr" : "unchanged", lifecycle: x.status, changed: day(x.changedAt), changedBy: "", since: day(x.createdAt), image: "", rating: null, _api: x });
	}
	/* A source upload as an orchestrator run of the domain's upload job (Data jobs) */
	function run(b) {
		var at = String(b.submitted_at || "").replace("T", " ").slice(0, 19);
		return { id: String(b.id).slice(0, 8).toUpperCase(), batchId: b.id, job: jobId(b), start: at, end: at, sec: 0,
			status: b.status === "failed" ? "failed" : b.status !== "published" ? "running" : b.rejected_rows ? "succeededWithFailures" : "succeeded", launched: "manual", runAs: b.submitted_by,
			error: b.rejected_rows ? b.rejected_rows + " rows rejected" : "", runType: "upload", params: { file: b.file_name || "" }, dagRunId: "",
			tasks: [{ id: "read_file", status: "succeeded", start: at, sec: 0 }, { id: "validate_rows", status: b.rejected_rows ? "succeededWithFailures" : "succeeded", start: at, sec: 0 },
				{ id: "publish_raw_kafka", status: b.status === "published" ? "succeeded" : "failed", start: at, sec: 0 }],
			objects: [{ src: b.file_name || b.channel, tgt: "raw." + b.domain, load: "upload", status: b.status === "published" ? "succeeded" : "failed", last: at,
				initOps: b.accepted_rows || 0, deltaOps: 0, rows: b.total_rows, rejected: b.rejected_rows }],
			rows: b.total_rows, accepted: b.accepted_rows, rejected: b.rejected_rows, file: b.file_name || "" };
	}
	function jobId(b) { return b.domain + "_" + b.source_system + "_upload"; }
	function jobs(list) {
		var seen = {};
		DOMAINS.forEach(function (d) {
			(d === "customer" ? ["c4c", "excel"] : ["excel"]).forEach(function (src) {
				var k = d + "_" + src + "_upload";
				seen[k] = { id: k, kind: "ingest", orch: "upload", entity: d, title_en: NAME[d][1] + " · " + SOURCE_NAMES[src] + " upload", title_ar: NAME[d][0] + " · رفع " + SOURCE_NAMES[src],
					source: SOURCE_NAMES[src], conn: "", srcObj: src === "c4c" ? "C4C account export" : "Excel sheet", target: "raw." + d, topic: "raw." + d, cron: "", freq_en: "On upload",
					freq_ar: "عند الرفع", delta: "", owner: "", exp: 60, dagId: "", repo: repoName(d), folder: d + "/" + repoName(d).replace("-", "_") + "/upload" };
			});
		});
		void list;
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

	function load(name, force) {
		var s = state[name] || (state[name] = {});
		if (!LOAD[name]) { return Promise.resolve(); }
		if (!force && s.p && (s.pending || Date.now() - s.at < STALE_MS)) { return s.p; }
		s.pending = true;
		s.p = Promise.resolve().then(LOAD[name]).catch(function () { /* the page shows its empty state */ })
			.then(function () { s.pending = false; s.at = Date.now(); });
		return s.p;
	}

	return {
		/* Create the shared models (config from the manifest merged into the empty shapes) and make dataLoaded() wait for the APIs */
		attach: function (oComponent) {
			C = oComponent;
			Object.keys(SHAPES).forEach(function (name) {
				var m = C.getModel(name), base = SHAPES[name]();
				if (!m) { m = new JSONModel(base); C.setModel(m, name); } else {
					m.dataLoaded().then(function () { var d = m.getData() || {}; Object.keys(base).forEach(function (k) { if (d[k] === undefined) { d[k] = base[k]; } }); m.setData(d); });
				}
				var orig = m.dataLoaded.bind(m);
				m.dataLoaded = function () { return orig().then(function () { return load(name); }); };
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
			if (recordId) { body.masterId = recordId; }
			if (type === "Deactivate") { body.reason = values["c:reason"] || ""; }
			return api.post("api/v1/changeRequests", body).then(function (r) {
				var cr = r.body;
				return (submit === false ? Promise.resolve() : api.post("api/v1/changeRequests/" + cr.id + "/submit", {}, api.ifMatch(cr.version)))
					.then(function () { return load("requests", true); }).then(function () { return cr; });
			});
		},
		/* The Excel columns of every domain (GET /ingest/v1/{domain}/template), for the upload dialog's mapping */
		uploadColumns: function () {
			if (state._cols) { return state._cols; }
			state._cols = Promise.all(DOMAINS.map(function (d) {
				return api.get("ingest/v1/" + d + "/template").then(function (t) { return t; }).catch(function () { return { domain: d, columns: [] }; });
			})).then(function (list) { var out = {}; list.forEach(function (t, i) { out[DOMAINS[i]] = t; }); return out; });
			return state._cols;
		},
		/* One file to /ingest/v1/{domain}/files: source "excel" (every domain) or "c4c" (customer account export) */
		upload: function (domain, source, file, name) {
			var fd = new FormData();
			fd.append("file", file, name);
			return api.post("ingest/v1/" + domain + "/files?source=" + source, fd).then(function (r) { load("runs", true); return r.body; });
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
		domainOfRepo: function (repo) { return String(repo || "").replace(/-master$/, ""); },
		repoOfDomain: repoName,
		singular: function (plural) { return String(plural || "").replace(/s$/, ""); }
	};
});
