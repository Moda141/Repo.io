sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/List",
	"sap/m/StandardListItem",
	"sap/m/Popover",
	"sap/m/SearchField",
	"sap/m/Table",
	"sap/m/Column",
	"sap/m/ColumnListItem",
	"sap/m/Text",
	"sap/m/Toolbar",
	"repoio/console/util/rating",
	"repoio/console/util/semantic",
	"repoio/console/util/goldenKinds",
	"repoio/console/util/requests",
	"repoio/console/util/visualFilter",
	"sap/m/VBox",
	"sap/m/ObjectStatus",
	"sap/m/MessageStrip",
	"repoio/console/util/sensitive",
	"repoio/console/util/live",
	"sap/ui/table/Column",
	"sap/m/Label",
	"repoio/console/util/modelAttrs",
	"repoio/console/util/gridFit",
	"repoio/console/util/views",
	"repoio/console/util/goldenExport"
], function (BaseController, MessageToast, Dialog, Button, List, StandardListItem, Popover, SearchField, Table, Column, ColumnListItem, Text, Toolbar, Rating, Sem, Kinds, Req, VF, VBox, ObjectStatus, MessageStrip, Sens, Live, GridColumn, Label, MA, GridFit, Views, GoldenExport) {
	"use strict";

	var FILTERS = ["status", "id", "name", "src", "quality"],
		DEFAULT_SHOW = { status: true, id: true, name: true, src: false, quality: false },
		COLS = ["image", "src", "quality", "rating", "status", "changed"],
		// keys the golden API adds to every record (not the model's attributes)
		SYSTEM = ["masterId", "sourceKeys", "qualityScore", "status", "changedAt", "createdAt", "masked", "version", "address", "mergedInto"],
		ATTR_COLS = 0, ATTR_FILTERS = 3,
		LTR_TYPES = ["phone", "email", "id", "code", "number", "integer", "decimal", "date", "datetime", "url"],
		camel = function (n) { return String(n).replace(/_([a-z0-9])/g, function (m, c) { return c.toUpperCase(); }); },
		BASE_VARIANTS = { standard: {}, review: { status: "review" }, lowQuality: { quality: "low" } },
		EMPTY = function () { return { q: "", status: "", id: "", name: "", src: [], quality: "", attr: {} }; };

	/* J2: golden records of one entity (domain), in one of its repositories. The table's columns and the filter bar's fields
	   are the attributes of the repository's published model (ADR-0028): each repository shows its own data, never a fixed
	   set of fields. Filters apply on Go (Fiori List Report); the variant shows "*" when the filters
	   differ from it. In the product the rows come from the golden records API (paged and filtered on the server), only for
	   the domains the user's role grants. */
	return BaseController.extend("repoio.console.controller.GoldenRecords", {
		onInit: function () {
			GridFit.attach(this.byId("grTable"));
			var show = Object.assign({}, DEFAULT_SHOW, this.store("repoio-gr-show2") || {}), cols = this.store("repoio-gr-cols2") || {};
			COLS.forEach(function (k) { if (cols[k] === undefined) { cols[k] = true; } });
			this.viewModel().setProperty("/gr", { repo: "customer-master", domain: "customers", f: EMPTY(), applied: EMPTY(), show: show, cols: cols,
				page: 1, size: 25, sel: "", selIds: [], h: {}, kpis: [], state: "ok", filterMode: "compact", tab: "all", layout: "OneColumn" });
			// Charts follow the filter mode: drawn when the visual filters show
			this.viewModel().attachPropertyChange(function (e) { if (e.getParameter("path") === "/gr/filterMode" || e.getParameter("path") === "filterMode") { this._charts(); } }, this);
			this.router().getRoute("goldenRecords").attachPatternMatched(this._onMatched, this);
			this.followWidth("/gr/layout");
			// the repository's golden list or the repositories read in the background: the page's state and counts follow
			sap.ui.getCore().getEventBus().subscribe("repoio", "loaded", function (ch, ev, d) {
				if (this._g && d && (d.name === "golden" || d.name === "data") && this.getView().getDomRef()) { this._lists(); this._apply(); }
			}, this);
			this.router().getRoute("goldenEntity").attachPatternMatched(this._onMatched, this);
			// left for another page, the record's column closes there and then: it does not close, moving the table, at the next opening
			this.router().attachRouteMatched(function (e) {
				if (["goldenRecords", "goldenEntity", "goldenRecord", "goldenLineage"].indexOf(e.getParameter("name")) < 0) { this.viewModel().setProperty("/gr/layout", "OneColumn"); }
			}, this);
			// saved views and the reset on return (openspec/changes/saved-list-views): the tab and the applied filters; the
			// repository, the columns and the filter fields shown are layout and stay. A record opened from the list keeps it.
			var that = this, vm = this.viewModel(), PRE = Object.keys(BASE_VARIANTS).filter(function (k) { return k !== "standard"; });
			this._vw = Views.create(this, { page: "goldenRecords", button: "grViews", routes: ["goldenRecords", "goldenEntity", "goldenRecord", "goldenLineage"],
				presets: PRE.map(function (k) { return { key: k, text: function () { return that.text("gr.v." + k); }, state: { f: BASE_VARIANTS[k] } }; }),
				capture: function () { return { tab: vm.getProperty("/gr/tab"), f: vm.getProperty("/gr/applied") }; },
				apply: function (v) {
					var f = Object.assign(EMPTY(), JSON.parse(JSON.stringify(v.f || {})));
					vm.setProperty("/gr/tab", v.tab || "all"); vm.setProperty("/gr/f", f); vm.setProperty("/gr/applied", JSON.parse(JSON.stringify(f))); vm.setProperty("/gr/page", 1);
					// a view can only filter on fields the filter bar shows
					Object.keys(f).forEach(function (x) { var y = f[x]; if (FILTERS.indexOf(x) > -1 && (Array.isArray(y) ? y.length : y)) { vm.setProperty("/gr/show/" + x, true); } });
					if (that._g) { that._attrFilters(); that._apply(); }
				},
				reset: function () {
					vm.setProperty("/gr/tab", "all"); vm.setProperty("/gr/f", EMPTY()); vm.setProperty("/gr/applied", EMPTY()); vm.setProperty("/gr/page", 1);
					if (that._g) { that._attrFilters(); that._apply(); }
				} });
		},
		_onMatched: function (oEvent) {
			var that = this, a = oEvent.getParameter("arguments") || {}, q = a["?query"] || {}, C = this.getOwnerComponent(), oG = C.getModel("golden"),
				oR = C.getModel("rules");
			this._vw.enter();
			// loading covers the first page of records too: the filter bar and its counts are drawn before the page shows
			this.loading(Promise.all([oG.dataLoaded(), oR.dataLoaded(), this.data().dataLoaded(), C.getModel("templates").dataLoaded(), C.getModel("requests").dataLoaded(), C.getModel("users").dataLoaded(), C.bundleReady]).then(function () {
				that._g = oG.getData();
				var repos = that.data().getProperty("/repos") || {}, vm = that.viewModel(), sRepo = a.repo || q.repo,
					domain = a.domain || (sRepo && repos[sRepo] ? repos[sRepo].domainId : "customers");
				// One repository per page: the one asked for, else the domain's first deployed one with records
				var mine = Object.keys(repos).filter(function (k) { return repos[k].domainId === domain; });
				if (!sRepo || mine.indexOf(sRepo) < 0) {
					sRepo = mine.filter(function (k) { return that._g.repos[k] && repos[k].statusKey === "deployed"; })[0] || mine.filter(function (k) { return repos[k].statusKey !== "archived"; })[0] || mine[0] || "";
				}
				if (vm.getProperty("/gr/repo") !== sRepo || vm.getProperty("/gr/domain") !== domain) {
					that._facets = null; that._sig = null;
					vm.setProperty("/gr/tab", "all"); vm.setProperty("/gr/f", EMPTY()); vm.setProperty("/gr/applied", EMPTY()); vm.setProperty("/gr/page", 1); vm.setProperty("/gr/sel", ""); vm.setProperty("/gr/selIds", []);
					that._vw.show("");
				}
				vm.setProperty("/gr/domain", domain);
				vm.setProperty("/gr/repo", sRepo);
				that._lists();
				var shown = that._apply();
				// ?record=: the record opens beside the list (second column)
				if (q.record) { that._openRecord(sRepo, q.record); } else { that._recId = null; vm.setProperty("/gr/layout", "OneColumn"); that._buildColumns(); }
				return shown;
			}));
		},
		_ar: function () { return this.lang() === "ar"; },
		_t: function (o) { return o ? (this._ar() ? o.ar || o.en : o.en || o.ar) : ""; },
		_repoData: function () { return this._g.repos[this.viewModel().getProperty("/gr/repo")]; },
		_kind: function () { return Kinds.get(this.viewModel().getProperty("/gr/repo")); },
		_segments: function () {
			var m = (this.getOwnerComponent().getModel("rules").getProperty("/models") || []).filter(function (x) { return x.repo === this.viewModel().getProperty("/gr/repo"); }, this)[0];
			return (m && m.segments) || [];
		},
		_srcName: function (id) { var s = (this.data().getProperty("/sources") || {})[id]; return s ? s.name : id; },
		/* What a kind's cells use to turn codes into words */
		_ctx: function () {
			var that = this, T = this.getOwnerComponent().getModel("templates").getData(), ar = this._ar(), segs = this._segments();
			return { T: this.text.bind(this), ar: ar,
				list: function (l, code) { var v = (((T.refLists || {})[l] || {}).values || []).filter(function (x) { return x.code === String(code); })[0]; return v ? (ar ? v.ar : v.en) : (code || "—"); },
				gov: function (k) { return k && that.getOwnerComponent().bundle.hasText("gov." + k) ? that.text("gov." + k) : (k || "—"); },
				seg: function (k) { var x = segs.filter(function (s) { return s.key === k; })[0]; return x ? that._t(x) : (k || "—"); },
				n: function (x) { return Number(x).toLocaleString("en-US"); },
				mask: function (col, v) { return that._maskFn ? that._maskFn(col, v) : v; } };
		},
		/* Sensitive values (ADR-0022): unmasked only for people with access to this repository — the API decides; masked values
		   are not searchable either */
		_sens: function () {
			var C = this.getOwnerComponent(), repo = this.viewModel().getProperty("/gr/repo");
			return Sens.hasAccess(C.getModel("users").getData(), repo, C.getModel("templates").getProperty("/me"));
		},
		_maskFn: function (col, v) { return Sens.view(col, v, this._sens()).text; },

		/* ---------- the repository's own attributes (ADR-0028) ---------- */
		/* The attributes of the repository's published model (the latest model when none is published yet); a repository
		   without a model shows the attributes its records carry. */
		_attrs: function () {
			var seen = {}, carried = [];
			(this._page || []).forEach(function (r) {
				var x = r._api || {};
				Object.keys(x).concat(Object.keys(x.address || {})).forEach(function (k) { if (SYSTEM.indexOf(k) < 0 && !seen[k]) { seen[k] = 1; carried.push(k); } });
			});
			return MA.of(this.getOwnerComponent().getModel("rules").getProperty("/models"), this.viewModel().getProperty("/gr/repo"), this._ar(), carried);
		},
		_humanize: function (n) {
			return String(n).split(".").map(function (p) {
				return p.replace(/_/g, " ").replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/^./, function (c) { return c.toUpperCase(); });
			}).join(" · ");
		},
		/* The attribute shown in the record's first column (the model's name attribute) is not repeated as a column */
		_cols: function () {
			var attrs = this._attrs(), named = attrs.some(function (a) { return a.type === "name"; });
			// the model's name attribute (or, in a model without one marked, the attribute called name or title)
			return attrs.filter(function (a) { return named ? a.type !== "name" : ["name", "title"].indexOf(a.name) < 0; });
		},
		/* Only attributes that are not sensitive filter (the server refuses the others) */
		_filterable: function (a) { return ["none", "public", "internal"].indexOf(a.sens) > -1 && a.type !== "array" && a.type !== "table"; },
		/* A record's value of an attribute, as the API returned it (masked by the server where the reader may not see it) */
		_val: function (r, name) {
			var x = r._api || r, ad = x.address || {}, c = camel(name), v = x[name];
			if (v === undefined) { v = x[c]; }
			if (v === undefined) { v = ad[name] !== undefined ? ad[name] : ad[c]; }
			if (v === undefined && name.indexOf(".") > 0) {
				// a nested attribute (address.city): the record's object, in the API's or the model's spelling
				v = name.split(".").reduce(function (o, k) { return o === undefined || o === null ? undefined : o[k] !== undefined ? o[k] : o[camel(k)]; }, x);
			}
			if (v === undefined || v === null || v === "") { return ""; }
			if (Array.isArray(v)) {
				return v.map(function (e) { return e && typeof e === "object" ? Object.keys(e).map(function (k) { return e[k]; }).filter(function (y) { return y !== null && y !== ""; }).join(" / ") : e; })
					.filter(function (e) { return e !== null && e !== ""; }).join(" · ");
			}
			return typeof v === "object" ? Object.keys(v).map(function (k) { return v[k]; }).filter(Boolean).join(" · ") : String(v);
		},
		/* Which attribute columns and filter fields show: chosen per repository, the first few by default */
		_shown: function (kind) {
			var repo = this.viewModel().getProperty("/gr/repo"), all = this.store("repoio-gr-" + kind) || {};
			return all[repo] || null;
		},
		_keepShown: function (kind, names) {
			var repo = this.viewModel().getProperty("/gr/repo"), all = this.store("repoio-gr-" + kind) || {};
			all[repo] = names;
			this.store("repoio-gr-" + kind, all);
		},
		/* The table's attribute columns, after the record column: rebuilt only when the repository's attributes change */
		_buildColumns: function () {
			var that = this, t = this.byId("grTable"), cols = this._cols(), shown = this._shown("acols"),
				sig = this.viewModel().getProperty("/gr/repo") + "|" + JSON.stringify(cols.map(function (a) { return [a.name, a.label, a.type]; }));
			if (!t) { return; }
			if (this._colSig !== sig) {
				this._colSig = sig;
				(this._attrColumns || []).forEach(function (c) { t.removeColumn(c); c.destroy(); });
				// the repository's attributes come after the standard columns (image, ID, name, sources, quality, rating,
				// editing status, last change), the same in every repository
				var at = t.indexOfColumn(this.byId("grColChanged")) + 1;
				this._attrColumns = cols.map(function (a, i) {
					var ltr = LTR_TYPES.indexOf(a.type) > -1, sens = a.sens !== "none" && a.sens !== "public",
						c = new GridColumn({ width: ltr ? "10rem" : "12rem", label: new Label({ text: a.label, wrapping: false, tooltip: a.label + " (" + a.name + ")" }),
							template: new Text({ text: "{view>v/" + i + "}", wrapping: false, tooltip: "{view>v/" + i + "}", textDirection: ltr || sens ? "LTR" : "Inherit" }) });
					c.data("attr", a.name);
					t.insertColumn(c, at + i);
					return c;
				});
			}
			var one = this.viewModel().getProperty("/gr/layout") === "OneColumn";
			(this._attrColumns || []).forEach(function (c, i) { c.setVisible(one && (shown ? shown.indexOf(c.data("attr")) > -1 : i < ATTR_COLS)); });
		},

		/* value lists for the filter bar, column headers, repository choice and the page's state */
		_lists: function () {
			var that = this, vm = this.viewModel(), repos = this.data().getProperty("/repos") || {}, rd = this._repoData(),
				domain = vm.getProperty("/gr/domain"), d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === domain; })[0],
				repo = repos[vm.getProperty("/gr/repo")], grants = this.getOwnerComponent().getModel("templates").getProperty("/grants") || [];
			vm.setProperty("/gr/domainName", this.label("nav.golden", domain.charAt(0).toUpperCase() + domain.slice(1)));
			vm.setProperty("/gr/domainIcon", d ? d.icon : "sap-icon://database");
			vm.setProperty("/gr/repos", Object.keys(repos).filter(function (k) { return repos[k].domainId === domain; }).map(function (k) {
				return { key: k, text: repos[k].name + (repos[k].statusKey !== "deployed" ? " · " + that.text("gr.rs." + repos[k].statusKey) : "") };
			}));
			// The page's state: no access, no repository yet, a draft without records, or records
			vm.setProperty("/gr/state", grants.indexOf(domain) < 0 ? "noAccess" : !repo ? "noRepo" : !rd ? "draft" : "ok");
			vm.setProperty("/gr/emptyTitle", this.text("gr.e." + vm.getProperty("/gr/state") + ".t", [vm.getProperty("/gr/domainName"), repo ? repo.name : ""]));
			vm.setProperty("/gr/emptyText", this.text("gr.e." + vm.getProperty("/gr/state") + ".d", [vm.getProperty("/gr/domainName"), repo ? repo.name : ""]));
			vm.setProperty("/gr/archived", !!repo && repo.statusKey === "archived");
			// sensitive attributes of the model are masked by the server for people without access to the repository
			var masked = !!repo && this._attrs().some(function (x) { return x.sens !== "none" && x.sens !== "public"; }) && !this._sens(),
				owner = repo && repo.owners && repo.owners[0] ? this.personLabel(repo.owners[0].name) : "";
			vm.setProperty("/gr/masked", masked);
			vm.setProperty("/gr/maskTip", repo ? this.text("sens.tip", [repo.name]) : "");
			vm.setProperty("/gr/maskText", masked ? this.text("sens.list", [repo.name, owner]) : "");
			this._attrFilters();
			var rows = rd ? rd.rows : [], fc = this._facets || {};
			vm.setProperty("/gr/srcs", rows.map(function (r) { return r.sources.join(","); }).concat(Object.keys(fc.bySource || {})).join(",").split(",").filter(function (v, i, a) { return v && a.indexOf(v) === i; })
				.map(function (k) { return { key: k, text: that._srcName(k) }; }));
		},
		/* The filter bar's attribute fields: every filterable attribute of the model, the chosen ones shown, with the values the
		   repository holds (counted on the server for the fields shown) */
		_attrFilters: function () {
			var that = this, vm = this.viewModel(), fc = (this._facets || {}).facets || {}, shown = this._shown("afilters"), f = vm.getProperty("/gr/f/attr") || {},
				list = this._cols().filter(function (a) { return that._filterable(a); });
			vm.setProperty("/gr/af", list.map(function (a, i) {
				var counts = fc[a.name] || {};
				return { name: a.name, label: a.label, show: shown ? shown.indexOf(a.name) > -1 || !!f[a.name] : i < ATTR_FILTERS || !!f[a.name], value: f[a.name] || "",
					dir: LTR_TYPES.indexOf(a.type) > -1 ? "LTR" : "Inherit",
					opts: Object.keys(counts).filter(Boolean).map(function (k) { return { key: k, count: that.fmt.num(counts[k]) }; }) };
			}));
		},
		/* the attribute filters as typed or picked in the filter bar, into the filters (Go applies them) */
		_readAttrFilters: function () {
			var vm = this.viewModel(), o = {};
			(vm.getProperty("/gr/af") || []).forEach(function (x) { if (x.show && String(x.value || "").trim()) { o[x.name] = String(x.value).trim(); } });
			vm.setProperty("/gr/f/attr", o);
		},
		/* The attribute fields shown can change once a page is in (an attribute the records carry but the model does not list,
		   a field kept shown, the repository's data read again meanwhile): a shown field that was never asked for with these
		   filters is asked for then, alone (one row), so it never waits for the browser's refresh. A field asked for and not
		   answered is one the server does not count (sensitive): never asked again. */
		_lateFacets: function (domain, params) {
			var that = this, vm = this.viewModel(), seq = this._seqG, asked = this._facetAsked = this._facetAsked || {},
				late = (vm.getProperty("/gr/af") || []).filter(function (x) { return x.show && !asked[x.name]; }).map(function (x) { return x.name; }).slice(0, 8);
			if (!late.length || !this._facets) { return; }
			late.forEach(function (n) { asked[n] = true; });
			Live.goldenPage(domain, Object.assign({}, params, { facet: late, offset: 0, limit: 1 })).then(function (res) {
				if (seq !== that._seqG || !that._facets) { return; }  // the filters changed meanwhile: their own read brings the values
				var got = late.filter(function (n) { return Object.keys((res.facets || {})[n] || {}).length; });
				if (!got.length) { return; }  // nothing new: the filter bar is not drawn again
				that._facets.facets = Object.assign({}, that._facets.facets, res.facets);
				that._attrFilters();
			}, function () { late.forEach(function (n) { delete asked[n]; }); });  // asked again with the next page
		},
		_active: function (f) {
			return FILTERS.filter(function (k) { var v = f[k]; return Array.isArray(v) ? v.length : !!v; }).length + (f.q ? 1 : 0) + Object.keys(f.attr || {}).length;
		},
		_same: function (a, b) { return JSON.stringify(a) === JSON.stringify(b); },

		/* One page from the server with the applied filters (the console never holds the whole repository). The counts for
		   the tabs and the visual filter cards are asked again only when the filters change, not on paging. */
		_apply: function () {
			var that = this, vm = this.viewModel(), g = vm.getProperty("/gr"), rd = this._repoData(), f = g.applied, at = f.attr || {};
			if (vm.getProperty("/gr/state") !== "ok") { this._render({ rows: [], total: 0 }); return; }
			var domain = Live.domainOfRepo(g.repo), tab = g.tab === "all" && f.status ? f.status : g.tab, open = Live.openRecords(),
				eq = Object.keys(at).map(function (k) { return k + "=" + at[k]; }),
				like = [f.id ? "masterId~" + f.id.trim() : "", f.name ? "name~" + f.name.trim() : ""].filter(Boolean),
				params = { q: (f.q || "").trim(), source: f.src, quality: f.quality, eq: eq, like: like, tab: tab, open: open },
				sig = JSON.stringify([domain, params]), seq;
			this._params = Object.assign({}, params);  // what the list shows, for the export
			// the values of the attribute fields shown (and of the visual filters) are counted with the filters' first page
			var fac = (vm.getProperty("/gr/af") || []).filter(function (x) { return x.show; }).map(function (x) { return x.name; }).slice(0, 8);
			// asked for here, recorded only when the read goes out: a page already on its way keeps its own fields' values,
			// and the fields shown since then are asked for when it lands (_lateFacets)
			var askFac = sig !== this._sig || fac.join() !== this._facetSig ? fac : null;
			params.offset = (Math.max(1, g.page) - 1) * g.size;
			params.limit = g.size;
			var key = sig + "|" + params.offset + "|" + params.limit;
			if (this._inflight === key) { return; }  // the same page is already on its way (a background reload asked again)
			// the page shown again within a few seconds: the page already read, not another round trip and render
			if (this._last && this._last.key === key && Date.now() - this._last.at < 15000) {
				this._seqG = (this._seqG || 0) + 1;  // an older request still on its way must not replace this page
				this._inflight = null;
				vm.setProperty("/gr/busy", false);
				this._render(this._last.res);
				this._lateFacets(domain, params);
				return;
			}
			if (askFac) {
				params.facet = askFac; this._facetSig = askFac.join();
				if (sig !== this._facetFor) { this._facetFor = sig; this._facetAsked = {}; }
				askFac.forEach(function (n) { this._facetAsked[n] = true; }, this);
			}
			this._inflight = key;
			seq = this._seqG = (this._seqG || 0) + 1;  // counted only for a request that goes out
			vm.setProperty("/gr/busy", true);
			return Live.goldenPage(domain, params).then(function (res) {
				if (that._inflight === key) { that._inflight = null; }
				if (seq !== that._seqG) { return; }  // a newer page or filter was asked for meanwhile
				vm.setProperty("/gr/busy", false);
				if (params.facet) { that._sig = sig; that._facets = res; that._lists(); }
				that._last = { key: key, at: Date.now(), res: res };
				that._render(res);
				that._lateFacets(domain, params);
			}, function () {
				if (that._inflight === key) { that._inflight = null; }
				if (seq !== that._seqG) { return; }
				vm.setProperty("/gr/busy", false);
				that._render({ rows: [], total: 0 });
				MessageToast.show(that.text("p.rf.failed"));
			});
		},
		_render: function (res) {
			var that = this, vm = this.viewModel(), g = vm.getProperty("/gr"), rd = this._repoData(), ctx = this._ctx(),
				size = g.size, pages = Math.max(1, Math.ceil(res.total / size)), page = Math.min(g.page, pages),
				ST = Sem.GROUPS.record, fc = this._facets || {},
				// Open change requests per record, from the change request API: the row links to the request
				OPEN = {};
			(this.getOwnerComponent().getModel("requests").getProperty("/requests") || []).forEach(function (q) { if (q.record && Req.isOpen(q) && !OPEN[q.record]) { OPEN[q.record] = q; } });
			// the flag filter (e.g. no tax number) has no server filter yet: it applies to the page
			var rows = res.rows;
			this._page = rows;
			var cols = this._cols();
			this._buildColumns();
			if (!this._af || this._af !== this._colSig) { this._af = this._colSig; this._attrFilters(); }
			this._count = res.total;
			vm.setProperty("/gr/page", page);
			vm.setProperty("/gr/count", res.total);
			var domainIcon = vm.getProperty("/gr/domainIcon") || "sap-icon://database", sens = this._sens(), stKey = function (r) { return r.mergedInto ? "merged" : OPEN[r.id] ? "openCr" : r.lifecycle === "Absent" ? "absent" : r.status; };
			this.putRows("/gr/rows", rows.map(function (r) {
				return { id: r.id, name: ctx.ar ? r.name : (r.nameEn || r.name), changed: r.changed, changedBy: r.changedBy,
					// the record's values of the repository's attributes, in the order of the columns
					v: cols.map(function (a) { return that._val(r, a.name) || "—"; }),
					// Fiori list report: an icon per record and a bar for what needs attention (open request, review, no source holds it)
					icon: ST[stKey(r)][1] || domainIcon, color: "Accent6",
					navigated: r.id === that._recId,
					hl: { openCr: "Information", review: "Warning", absent: "Error" }[stKey(r)] || (typeof r.quality === "number" && r.quality < 80 ? "Warning" : "None"),
					stars: r.rating ? r.rating.stars : 0, rating: r.rating, ratingTip: r.rating ? that.text("rt.tip", [r.rating.stars, r.rating.score]) : "",
					srcText: r.sources.map(function (s) { return that._srcName(s); }).join(" · "),
					srcList: r.sources.map(function (s) { return that._srcName(s); }),
					qualityText: typeof r.quality === "number" ? r.quality.toFixed(1) : "—", qualityState: typeof r.quality !== "number" ? "None" : r.quality >= 90 ? "Success" : r.quality >= 80 ? "Warning" : "Error",
					// a record no source holds any more (left out of a replace upload) says so (openspec/changes/upload-replace)
					statusText: r.mergedInto ? that.text("gr.st.mergedInto", [r.mergedInto]) : that.text("gr.st." + stKey(r)), statusState: ST[stKey(r)][0], statusIcon: ST[stKey(r)][1],
					crId: OPEN[r.id] ? OPEN[r.id].id : "", crTip: OPEN[r.id] ? that.text("cr.st." + OPEN[r.id].status) : "" };
			}));
			this._syncSelection();
			vm.setProperty("/gr/countText", this.text("gr.count", [this.fmt.num(res.total)]));
			var all = typeof fc.tabTotal === "number" ? fc.tabTotal : res.total, openN = fc.openCount || 0,
				tn = function (k) { return that.fmt.num(k === "all" ? all : k === "openCr" ? openN : k === "unchanged" ? Math.max(0, all - openN) : 0); };
			vm.setProperty("/gr/tabs", { all: this.text("gr.tab.all", [tn("all")]), unchanged: this.text("gr.tab.unchanged", [tn("unchanged")]),
				openCr: this.text("gr.tab.openCr", [tn("openCr")]), review: this.text("gr.tab.review", [tn("review")]) });
			vm.setProperty("/gr/tabHint", this.text("gr.tabHint." + g.tab));
			vm.setProperty("/gr/noData", rd ? this.text("gr.noMatch") : this.text("gr.noSample"));
			vm.setProperty("/gr/total", rd ? this.fmt.num(rd.total) : "—");
			this._kpis();
			this._header();
			this._charts();
		},
		/* Visual filters: data quality, the model's two value columns (a, c) and sources. Each counts the records the other
		   filters leave; a click applies at once (Go is for the compact filter bar). */
		_charts: function () {
			var vm = this.viewModel(), g = vm.getProperty("/gr"), rd = this._repoData();
			if (!rd || g.filterMode !== "visual" || g.state !== "ok" || !this.byId("vfGrQ")) { return; }
			// counts over the whole repository from the API: each card applies the other filters
			var that = this, C = this.colors, f = g.applied, fc = this._facets || {}, at = f.attr || {},
				byVal = function (x, y) { return y.value - x.value; },
				clean = function (o) { var m = {}; Object.keys(o || {}).forEach(function (k) { if (k) { m[k] = o[k]; } }); return m; },
				// the two value cards are the first two attribute fields the filter bar shows
				vf = (g.af || []).filter(function (x) { return x.show; }).slice(0, 2), A = vf[0], B = vf[1],
				qa = fc.byQuality || {}, aa = A ? clean((fc.facets || {})[A.name]) : {}, cc = B ? clean((fc.facets || {})[B.name]) : {}, ss = clean(fc.bySource);
			this._vf = { a: A ? A.name : "", c: B ? B.name : "" };
			vm.setProperty("/gr/vf", { a: A ? A.label : "", c: B ? B.label : "" });
			this.byId("vfGrQ").setOption(VF.donut(this, [{ key: "high", name: this.text("gr.q.high"), value: qa.high || 0, color: C.pos },
				{ key: "mid", name: this.text("gr.q.mid"), value: qa.mid || 0, color: C.crit }, { key: "low", name: this.text("gr.q.low"), value: qa.low || 0, color: C.neg }],
				f.quality ? [f.quality] : []), true);
			this.byId("vfGrA").setOption(VF.hbar(this, Object.keys(aa).map(function (k) { return { key: k, name: k, value: aa[k], color: C.brand }; }).sort(byVal).slice(0, 6),
				A && at[A.name] ? [at[A.name]] : [], { labelWidth: 120, empty: this.text("gr.noMatch") }), true);
			this.byId("vfGrC").setOption(VF.hbar(this, Object.keys(cc).map(function (k) { return { key: k, name: k, value: cc[k], color: C.info }; }).sort(byVal).slice(0, 6),
				B && at[B.name] ? [at[B.name]] : [], { labelWidth: 120, empty: this.text("gr.noMatch") }), true);
			var srcCol = { c4c: C.brand, s4: C.info, csv: "#7858ff" };
			this.byId("vfGrSrc").setOption(VF.donut(this, Object.keys(ss).map(function (k) { return { key: k, name: that._srcName(k), value: ss[k], color: srcCol[k] || C.brand }; }), f.src), true);
		},
		onVfSelect: function (oEvent) {
			var d = oEvent.getParameter("data"), dim = oEvent.getSource().data("dim"), vm = this.viewModel(), a = JSON.parse(JSON.stringify(vm.getProperty("/gr/applied")));
			if (!d || !d.key) { return; }
			if (dim === "quality") { a.quality = a.quality === d.key ? "" : d.key; } else if (dim === "src") { a.src = VF.toggle(a.src, d.key); } else {
				// a value card: one value of the attribute (the server filters on equal values)
				var n = (this._vf || {})[dim];
				if (!n) { return; }
				a.attr = a.attr || {};
				if (a.attr[n] === d.key) { delete a.attr[n]; } else { a.attr[n] = d.key; }
			}
			if (dim === "src" || dim === "quality") { vm.setProperty("/gr/show/" + dim, true); }
			vm.setProperty("/gr/applied", a);
			vm.setProperty("/gr/f", JSON.parse(JSON.stringify(a)));
			vm.setProperty("/gr/page", 1);
			this._attrFilters();
			this._apply();
		},
		onTab: function () { this.viewModel().setProperty("/gr/page", 1); this._apply(); },
		/* Headline numbers of the repository (whole repository, not the sample), and the domain's open change requests */
		_kpis: function () {
			var that = this, vm = this.viewModel(), rd = this._repoData(), domain = vm.getProperty("/gr/domain"), C = this.getOwnerComponent(),
				T = C.getModel("templates").getData(), D = C.getModel("requests").getData() || { requests: [] },
				open = (D.requests || []).filter(function (r) { var t = Req.templateOf(T, r); return t && t.domain === domain && Req.isOpen(r); }).length;
			var k = (rd && rd.kpis || []).map(function (x) {
				var st = x.key === "quality" ? (typeof x.value !== "number" ? "None" : x.value >= 90 ? "Success" : x.value >= 80 ? "Warning" : "Error") : ["review", "blocked", "outOfPrint"].indexOf(x.key) >= 0 && x.value ? "Warning" : "None";
				return { key: x.key, label: that.text("gr.kpi." + x.key), value: that.fmt.num(x.value), unit: typeof x.value === "number" ? x.unit || "" : "", state: st, sub: that.text("gr.kpiSub." + x.key) };
			});
			if (rd) { k.push({ key: "openCr", label: this.text("gr.kpi.openCr"), value: this.fmt.num(open), unit: "", state: open ? "Information" : "None", sub: this.text("gr.kpiSub.openCr") }); }
			vm.setProperty("/gr/kpis", k);
		},
		_header: function () {
			var vm = this.viewModel(), g = vm.getProperty("/gr"), n = this._active(g.f), stale = !this._same(g.f, g.applied);
			this._vw.refresh();
			vm.setProperty("/gr/adaptText", this.text(n ? "gr.adaptN" : "gr.adapt", [n]));
			vm.setProperty("/gr/stale", stale);
			vm.setProperty("/gr/staleText", this.text("gr.stale"));
			vm.setProperty("/gr/filterSummary", n ? this.text("gr.filtered", [n]) : this.text("gr.noFilters"));
			var rd = this._repoData();
			vm.setProperty("/gr/sampleNote", this.text("gr.pageSub", [g.domainName]));
		},

		/* ---------- filter bar ---------- */
		onFilterChange: function () { this._readAttrFilters(); this._header(); },
		onGo: function () {
			var vm = this.viewModel();
			this._readAttrFilters();
			vm.setProperty("/gr/applied", JSON.parse(JSON.stringify(vm.getProperty("/gr/f"))));
			vm.setProperty("/gr/page", 1);
			this._apply();
		},
		onRepo: function () {
			var vm = this.viewModel();
			vm.setProperty("/gr/sel", ""); vm.setProperty("/gr/selIds", []);
			this.router().navTo("goldenEntity", { domain: vm.getProperty("/gr/domain"), "?query": { repo: vm.getProperty("/gr/repo") } }, true);
		},
		/* Adapt Filters: choose which fields the filter bar shows (SAP "Adapt Filters" dialog). */
		onAdapt: function () {
			var that = this, vm = this.viewModel(), show = vm.getProperty("/gr/show"), af = vm.getProperty("/gr/af") || [],
				items = FILTERS.map(function (k) {
					var f = vm.getProperty("/gr/f/" + k), on = Array.isArray(f) ? f.length : !!f;
					return new StandardListItem({ title: that.text("gr.f." + k), info: on ? that.text("gr.inUse") : "", infoState: "Information", selected: !!show[k] }).data("k", k);
				}).concat(af.map(function (x) {
					return new StandardListItem({ title: x.label, description: x.label !== x.name ? x.name : "", info: x.value ? that.text("gr.inUse") : "", infoState: "Information",
						selected: !!x.show }).data("attr", x.name);
				})),
				oList = new List({ mode: "MultiSelect", includeItemInSelection: true, items: items }),
				oDlg = new Dialog({ title: this.text("gr.adaptTitle"), contentWidth: "26rem", contentHeight: "28rem", content: [oList],
					beginButton: new Button({ text: this.text("gr.ok"), type: "Emphasized", press: function () {
						var attrs = [];
						oList.getItems().forEach(function (it) {
							var k = it.data("k"), n = it.data("attr");
							if (n) {
								if (it.getSelected()) { attrs.push(n); } else { var o = vm.getProperty("/gr/f/attr") || {}; delete o[n]; vm.setProperty("/gr/f/attr", o); }
								return;
							}
							vm.setProperty("/gr/show/" + k, it.getSelected());
							if (!it.getSelected()) { vm.setProperty("/gr/f/" + k, Array.isArray(vm.getProperty("/gr/f/" + k)) ? [] : ""); }
						});
						that.store("repoio-gr-show2", vm.getProperty("/gr/show"));
						that._keepShown("afilters", attrs);
						oDlg.close();
						that._attrFilters();
						that._header();
					} }),
					endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		/* Value help for the record ID: search the records and pick one. */
		onValueHelp: function () {
			var that = this, vm = this.viewModel(), rd = this._repoData(), rows = rd ? rd.rows : [],
				oTable = new Table({ mode: "SingleSelectMaster", growing: true, growingThreshold: 12, columns: [
					new Column({ header: new Text({ text: this.text("gr.c.id") }) }), new Column({ header: new Text({ text: this.text("gr.c.name") }) })] }),
				fill = function (q) {
					oTable.destroyItems();
					rows.filter(function (r) { return !q || (r.id + " " + r.name).toLowerCase().indexOf(q.toLowerCase()) > -1; }).forEach(function (r) {
						oTable.addItem(new ColumnListItem({ cells: [new Text({ text: r.id, textDirection: "LTR" }), new Text({ text: that._ar() ? r.name : (r.nameEn || r.name) })] }).data("id", r.id));
					});
				},
				oDlg = new Dialog({ title: this.text("gr.f.id"), contentWidth: "30rem", contentHeight: "26rem",
					subHeader: new Toolbar({ content: [new SearchField({ liveChange: function (e) { fill(e.getParameter("newValue")); } })] }),
					content: [oTable],
					endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			oTable.attachSelectionChange(function (e) {
				vm.setProperty("/gr/f/id", e.getParameter("listItem").data("id"));
				that._header();
				oDlg.close();
			});
			fill("");
			this.getView().addDependent(oDlg);
			oDlg.open();
		},

		/* ---------- table ---------- */
		onPage: function (oEvent) {
			var vm = this.viewModel();
			vm.setProperty("/gr/page", oEvent.getParameter("page"));
			vm.setProperty("/gr/size", oEvent.getParameter("pageSize"));
			this._apply();
		},
		/* Several rows can be selected: one opens, copies or shows lineage; two or three can be compared side by side */
		/* The grid table selects by row index on the page: the page's records are replaced by the selected ones, records
		   chosen on other pages stay chosen. */
		onSelect: function () {
			if (this._syncingSel) { return; }
			var vm = this.viewModel(), rows = vm.getProperty("/gr/rows") || [], t = this.byId("grTable"),
				onPage = rows.map(function (r) { return r.id; }), picked = t.getSelectedIndices().map(function (i) { return rows[i] && rows[i].id; }).filter(Boolean),
				ids = (vm.getProperty("/gr/selIds") || []).filter(function (id) { return onPage.indexOf(id) < 0; }).concat(picked);
			vm.setProperty("/gr/selIds", ids);
			vm.setProperty("/gr/sel", ids.length === 1 ? ids[0] : "");
		},
		/* After a page is shown: the table's selection follows the records chosen (on this page) */
		_syncSelection: function () {
			var t = this.byId("grTable"), rows = this.viewModel().getProperty("/gr/rows") || [], ids = this.viewModel().getProperty("/gr/selIds") || [];
			if (!t || !t.getSelectedIndices) { return; }
			this._syncingSel = true;
			var want = [];
			rows.forEach(function (r, i) { if (ids.indexOf(r.id) > -1) { want.push(i); } });
			if (JSON.stringify(want) !== JSON.stringify(t.getSelectedIndices())) {
				t.clearSelection();
				want.forEach(function (i) { t.addSelectionInterval(i, i); });
			}
			this._syncingSel = false;
		},
		onRowNav: function (oEvent) { this._go(oEvent.getParameter("row").getBindingContext("view").getProperty("id")); },
		/* A click on a cell's text opens the record, as the row did in the list; buttons and links in a cell keep their
		   own action (the table does not report a click on them). */
		onCellClick: function (oEvent) {
			var c = oEvent.getParameter("rowBindingContext");
			if (c) { this._go(c.getProperty("id")); }
		},
		onOpenCr: function (oEvent) { this.router().navTo("request", { id: oEvent.getSource().getBindingContext("view").getProperty("crId") }); },
		onRequestSelected: function () { this.router().navTo("catalog", { "?query": { record: this.viewModel().getProperty("/gr/sel") } }); },
		onRowRequest: function (oEvent) { this.router().navTo("catalog", { "?query": { record: oEvent.getSource().getBindingContext("view").getProperty("id") } }); },
		/* Compare 2–3 records attribute by attribute. Comparing changes nothing: two records that are the same entity are linked
		   by a relationship request (same_as) or sent to match review, never merged from here. */
		onCompare: function () {
			var that = this, vm = this.viewModel(), rd = this._repoData(), ids = vm.getProperty("/gr/selIds"), K = this._kind(),
				recs = ids.map(function (id) { return (that._page || []).concat(rd.rows).filter(function (r) { return r.id === id; })[0]; }).filter(Boolean),
				sens = this._sens(),
				vals = ids.map(function (id) { var o = {}; ((rd.details[id] || {}).prov || []).forEach(function (p) { o[p.col] = Sens.view(p.col, p.value, sens).text; }); return o; }),
				cols = (this.getOwnerComponent().getModel("rules").getProperty("/repoColumns/" + vm.getProperty("/gr/repo")) || []).filter(function (c) { return vals.some(function (v) { return v[c.col]; }); }),
				tbl = new Table({ fixedLayout: false, columns: [new Column({ header: new Text({ text: this.text("gr.cmp.attr") }) })].concat(recs.map(function (r) {
					return new Column({ header: new VBox({ renderType: "Bare", items: [new Text({ text: that._ar() ? r.name : (r.nameEn || r.name) }).addStyleClass("repoioGrName"), new Text({ text: r.id, textDirection: "LTR" }).addStyleClass("repoioUmMuted")] }) });
				})), items: cols.map(function (c) {
					var vs = vals.map(function (v) { return v[c.col] || ""; }), same = vs.every(function (x) { return x === vs[0]; });
					return new ColumnListItem({ highlight: same ? "None" : "Warning", cells: [new Text({ text: that._t(c) })].concat(vs.map(function (x) {
						return new ObjectStatus({ text: x || "—", state: same ? "None" : "Warning", textDirection: K.record.ltr.indexOf(c.col) > -1 ? "LTR" : "Inherit" });
					})) });
				}) }).addStyleClass("repoioDenseTable"),
				diff = cols.filter(function (c) { var vs = vals.map(function (v) { return v[c.col] || ""; }); return !vs.every(function (x) { return x === vs[0]; }); }).length,
				dlg = new Dialog({ title: this.text("gr.cmp.title", [ids.length]), contentWidth: "56rem", resizable: true, draggable: true,
					content: [new MessageStrip({ text: this.text("gr.cmp.note", [diff, cols.length]), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin"), tbl],
					beginButton: new Button({ text: this.text("gr.cmp.link"), type: "Emphasized", press: function () { dlg.close(); that.router().navTo("page", { key: "relationshipBuilder" }); } }),
					endButton: new Button({ text: this.text("common.close"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
		},
		_go: function (id, sub) {
			var vm = this.viewModel(), repo = vm.getProperty("/gr/repo");
			if (sub === "lineage") { this.router().navTo("goldenLineage", { repo: repo, id: id }); return; }
			this.router().navTo("goldenEntity", { domain: vm.getProperty("/gr/domain"), "?query": { repo: repo, record: id } }, !!this._recId);
		},
		/* ---------- the record beside the list (flexible column layout) ---------- */
		_openRecord: function (repo, id) {
			var vm = this.viewModel(), rec = this.byId("grRec");
			this._recId = id;
			if (vm.getProperty("/gr/layout") === "OneColumn") { vm.setProperty("/gr/layout", this.openLayout()); }
			this._buildColumns();
			if (rec) { rec.getController().showRecord(repo, id, this); }
			// the row of the open record is marked in the list
			var rows = vm.getProperty("/gr/rows") || [];
			rows.forEach(function (r, i) { if (!!r.navigated !== (r.id === id)) { vm.setProperty("/gr/rows/" + i + "/navigated", r.id === id); } });
		},
		closeRecord: function () {
			var vm = this.viewModel();
			this.router().navTo("goldenEntity", { domain: vm.getProperty("/gr/domain"), "?query": { repo: vm.getProperty("/gr/repo") } }, true);
		},
		fullRecord: function () {
			var vm = this.viewModel();
			vm.setProperty("/gr/layout", vm.getProperty("/gr/layout") === "MidColumnFullScreen" ? "TwoColumnsMidExpanded" : "MidColumnFullScreen");
		},
		stepRecord: function (d) {
			var rows = this._page || [], i = rows.map(function (r) { return r.id; }).indexOf(this._recId), nxt = rows[i + d];
			if (nxt) { this._go(nxt.id); }
		},
		onOpen: function (oEvent) { this._go(oEvent.getSource().getBindingContext("view").getProperty("id")); },
		onRating: function (oEvent) {
			var r = oEvent.getSource().getBindingContext("view").getProperty("rating");
			if (r) { Rating.open(this, r, oEvent.getSource()); }
		},
		onOpenSelected: function () { this._go(this.viewModel().getProperty("/gr/sel")); },
		onLineage: function () { this._go(this.viewModel().getProperty("/gr/sel"), "lineage"); },
		/* Golden records are never created or edited here: these start a change request (J3). */
		onCreate: function () { this.router().navTo("catalog", { "?query": { domain: this.viewModel().getProperty("/gr/domain") } }); },
		onDomain: function () { this.router().navTo("domain", { domain: this.viewModel().getProperty("/gr/domain") }); },
		onExport: function () { GoldenExport.run(this, Live.domainOfRepo(this.viewModel().getProperty("/gr/repo")), this._params, this._cols(), this._count || 0); },
		onShare: function () {
			var url = window.location.href;
			try { navigator.clipboard.writeText(url).catch(function () { /* clipboard blocked */ }); } catch (e) { /* clipboard blocked */ }
			MessageToast.show(this.text("gr.t.share"));
		},
		onColumns: function (oEvent) {
			var vm = this.viewModel(), that = this, oCols = vm.getProperty("/gr/cols"), shown = this._shown("acols"),
				attrs = this._cols(),
				items = attrs.map(function (a, i) {
					return new StandardListItem({ title: a.label, description: a.label !== a.name ? a.name : "", selected: shown ? shown.indexOf(a.name) > -1 : i < ATTR_COLS }).data("attr", a.name);
				}).concat(COLS.map(function (k) { return new StandardListItem({ title: that.text("gr.c." + k), selected: !!oCols[k] }).data("col", k); })),
				oList = new List({ mode: "MultiSelect", includeItemInSelection: true, items: items, selectionChange: function () {
					var names = [];
					oList.getItems().forEach(function (it) {
						if (it.data("attr")) { if (it.getSelected()) { names.push(it.data("attr")); } } else { vm.setProperty("/gr/cols/" + it.data("col"), it.getSelected()); }
					});
					that.store("repoio-gr-cols2", vm.getProperty("/gr/cols"));
					that._keepShown("acols", names);
					that._buildColumns();
				} }),
				oPop = new Popover({ title: this.text("gr.columns"), placement: "Bottom", contentWidth: "18rem", contentHeight: "26rem", content: [oList], afterClose: function () { oPop.destroy(); } });
			this.getView().addDependent(oPop);
			oPop.openBy(oEvent.getSource());
		}
	});
});
