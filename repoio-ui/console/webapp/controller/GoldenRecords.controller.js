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
	"repoio/console/util/live"
], function (BaseController, MessageToast, Dialog, Button, List, StandardListItem, Popover, SearchField, Table, Column, ColumnListItem, Text, Toolbar, Rating, Sem, Kinds, Req, VF, VBox, ObjectStatus, MessageStrip, Sens, Live) {
	"use strict";

	var FILTERS = ["status", "id", "name", "b", "a", "c", "src", "quality"],
		DEFAULT_SHOW = { status: true, id: true, name: true, b: true, a: true, c: true, src: false, quality: false },
		COLS = ["image", "a", "b", "c", "d", "src", "quality", "rating", "status", "changed"],
		SEG_ICON = { teacher: "sap-icon://education", retailer: "sap-icon://retail-store", callCenter: "sap-icon://call", student: "sap-icon://family-care",
			charityStudent: "sap-icon://heart" },
		SEG_COLOR = { teacher: "Accent6", retailer: "Accent8", callCenter: "Accent5", student: "Accent3", charityStudent: "Accent2" },
		BASE_VARIANTS = { standard: {}, review: { status: "review" }, lowQuality: { quality: "low" } },
		EMPTY = function () { return { q: "", status: "", id: "", name: "", b: "", a: [], c: [], src: [], quality: "", flag: false }; };

	/* J2: golden records of one entity (domain), in one of its repositories. Columns, filters, variants and KPIs follow the
	   repository's model (util/goldenKinds.js). Filters apply on Go (Fiori List Report); the variant shows "*" when the filters
	   differ from it. In the product the rows come from the golden records API (paged and filtered on the server), only for
	   the domains the user's role grants. */
	return BaseController.extend("repoio.console.controller.GoldenRecords", {
		onInit: function () {
			var show = Object.assign({}, DEFAULT_SHOW, this.store("repoio-gr-show2") || {}), cols = this.store("repoio-gr-cols2") || {};
			COLS.forEach(function (k) { if (cols[k] === undefined) { cols[k] = true; } });
			this.viewModel().setProperty("/gr", { repo: "customer-master", domain: "customers", variant: "standard", f: EMPTY(), applied: EMPTY(), show: show, cols: cols,
				page: 1, size: 25, sel: "", selIds: [], h: {}, kpis: [], state: "ok", filterMode: "compact", tab: "all" });
			// Charts follow the filter mode: drawn when the visual filters show
			this.viewModel().attachPropertyChange(function (e) { if (e.getParameter("path") === "/gr/filterMode" || e.getParameter("path") === "filterMode") { this._charts(); } }, this);
			this.router().getRoute("goldenRecords").attachPatternMatched(this._onMatched, this);
			// the repository's golden list or the repositories read in the background: the page's state and counts follow
			sap.ui.getCore().getEventBus().subscribe("repoio", "loaded", function (ch, ev, d) {
				if (this._g && d && (d.name === "golden" || d.name === "data") && this.getView().getDomRef()) { this._lists(); this._apply(); }
			}, this);
			this.router().getRoute("goldenEntity").attachPatternMatched(this._onMatched, this);
		},
		_onMatched: function (oEvent) {
			var that = this, a = oEvent.getParameter("arguments") || {}, q = a["?query"] || {}, C = this.getOwnerComponent(), oG = C.getModel("golden"),
				oR = C.getModel("rules");
			Promise.all([oG.dataLoaded(), oR.dataLoaded(), this.data().dataLoaded(), C.getModel("templates").dataLoaded(), C.getModel("requests").dataLoaded(), C.getModel("users").dataLoaded(), C.bundleReady]).then(function () {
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
					vm.setProperty("/gr/variant", "standard"); vm.setProperty("/gr/tab", "all"); vm.setProperty("/gr/f", EMPTY()); vm.setProperty("/gr/applied", EMPTY()); vm.setProperty("/gr/page", 1); vm.setProperty("/gr/sel", ""); vm.setProperty("/gr/selIds", []);
				}
				vm.setProperty("/gr/domain", domain);
				vm.setProperty("/gr/repo", sRepo);
				that._lists();
				that._apply();
			});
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
		_bText: function (r) { var K = this._kind(); return !Sens.of(K.b.col) || this._sens() ? K.b.text(r) : ""; },
		_variants: function () { return Object.assign({}, BASE_VARIANTS, this._kind().variants || {}); },

		/* value lists for the filter bar, column headers, repository choice and the page's state */
		_lists: function () {
			var that = this, vm = this.viewModel(), repos = this.data().getProperty("/repos") || {}, rd = this._repoData(), K = this._kind(), ctx = this._ctx(),
				domain = vm.getProperty("/gr/domain"), d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === domain; })[0],
				repo = repos[vm.getProperty("/gr/repo")], grants = this.getOwnerComponent().getModel("templates").getProperty("/grants") || [];
			vm.setProperty("/gr/domainName", this.text("nav.golden" + domain.charAt(0).toUpperCase() + domain.slice(1)));
			vm.setProperty("/gr/domainIcon", d ? d.icon : "sap-icon://database");
			vm.setProperty("/gr/repos", Object.keys(repos).filter(function (k) { return repos[k].domainId === domain; }).map(function (k) {
				return { key: k, text: repos[k].name + (repos[k].statusKey !== "deployed" ? " · " + that.text("gr.rs." + repos[k].statusKey) : "") };
			}));
			// The page's state: no access, no repository yet, a draft without records, or records
			vm.setProperty("/gr/state", grants.indexOf(domain) < 0 ? "noAccess" : !repo ? "noRepo" : !rd ? "draft" : "ok");
			vm.setProperty("/gr/emptyTitle", this.text("gr.e." + vm.getProperty("/gr/state") + ".t", [vm.getProperty("/gr/domainName"), repo ? repo.name : ""]));
			vm.setProperty("/gr/emptyText", this.text("gr.e." + vm.getProperty("/gr/state") + ".d", [vm.getProperty("/gr/domainName"), repo ? repo.name : ""]));
			vm.setProperty("/gr/archived", !!repo && repo.statusKey === "archived");
			vm.setProperty("/gr/h", { a: this.text("gr.h." + K.key + ".a"), b: this.text("gr.h." + K.key + ".b"), c: this.text("gr.h." + K.key + ".c"), d: K.d ? this.text("gr.h." + K.key + ".d") : "" });
			vm.setProperty("/gr/hasD", !!K.d);
			var masked = !!repo && !!Sens.of(K.b && K.b.col) && !this._sens(), owner = repo && repo.owners && repo.owners[0] ? this.personLabel(repo.owners[0].name) : "";
			vm.setProperty("/gr/masked", masked);
			vm.setProperty("/gr/maskTip", repo ? this.text("sens.tip", [repo.name]) : "");
			vm.setProperty("/gr/maskText", masked ? this.text("sens.list", [repo.name, owner]) : "");
			// values offered by the filter fields: the repository's counts from the API, with the sample rows until they come
			var rows = rd ? rd.rows : [], fc = this._facets || {}, extra = { a: Object.keys((fc.facets || {})[K.a.field] || {}), c: Object.keys((fc.facets || {})[K.c.field] || {}) },
				uniq = function (f, dim) { return rows.map(f).concat(extra[dim] || []).filter(function (v, i, a) { return v && a.indexOf(v) === i; }); };
			vm.setProperty("/gr/optA", K.key === "customer" ? this._segments().map(function (s) { return { key: s.key, text: that._t(s) }; })
				: uniq(K.a.key, "a").sort().map(function (k) { return { key: k, text: K.a.label(k, ctx) }; }));
			vm.setProperty("/gr/optC", uniq(K.c.key, "c").sort().map(function (k) { return { key: k, text: K.c.label(k, ctx) }; }));
			vm.setProperty("/gr/srcs", uniq(function (r) { return r.sources.join(","); }).concat(Object.keys(fc.bySource || {})).join(",").split(",").filter(function (v, i, a) { return v && a.indexOf(v) === i; })
				.map(function (k) { return { key: k, text: that._srcName(k) }; }));
		},
		_match: function (r, f) {
			var K = this._kind(), ctx = this._ctx(), q = (f.q || "").trim().toLowerCase();
			if (q) {
				var a = K.a.cell(r, ctx), c = K.c.cell(r, ctx);
				if ([r.id, r.name, r.nameEn, this._bText(r), a.v, a.sub, c.v, c.sub].join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			}
			if (f.status && r.status !== f.status) { return false; }
			if (f.id && r.id.toLowerCase().indexOf(f.id.trim().toLowerCase()) < 0) { return false; }
			if (f.name && (r.name + " " + (r.nameEn || "")).toLowerCase().indexOf(f.name.trim().toLowerCase()) < 0) { return false; }
			if (f.b && String(this._bText(r) || "").replace(/\D/g, "").indexOf(f.b.replace(/\D/g, "")) < 0 && String(this._bText(r) || "").toLowerCase().indexOf(f.b.trim().toLowerCase()) < 0) { return false; }
			if (f.a.length && f.a.indexOf(K.a.key(r)) < 0) { return false; }
			if (f.c.length && f.c.indexOf(K.c.key(r)) < 0) { return false; }
			if (f.src.length && !f.src.some(function (s) { return r.sources.indexOf(s) > -1; })) { return false; }
			if (f.flag && K.flag && !K.flag(r)) { return false; }
			if (f.quality === "low" && r.quality >= 80) { return false; }
			if (f.quality === "mid" && (r.quality < 80 || r.quality >= 90)) { return false; }
			if (f.quality === "high" && r.quality < 90) { return false; }
			return true;
		},
		_active: function (f) {
			return FILTERS.filter(function (k) { var v = f[k]; return Array.isArray(v) ? v.length : !!v; }).length + (f.q ? 1 : 0) + (f.flag ? 1 : 0);
		},
		_same: function (a, b) { return JSON.stringify(a) === JSON.stringify(b); },
		_variantFilters: function (k) { var f = EMPTY(), v = this._variants()[k] || {}; Object.keys(v).forEach(function (x) { f[x] = JSON.parse(JSON.stringify(v[x])); }); return f; },

		/* One page from the server with the applied filters (the console never holds the whole repository). The counts for
		   the tabs and the visual filter cards are asked again only when the filters change, not on paging. */
		_apply: function () {
			var that = this, vm = this.viewModel(), g = vm.getProperty("/gr"), rd = this._repoData(), K = this._kind(), f = g.applied;
			if (vm.getProperty("/gr/state") !== "ok") { this._render({ rows: [], total: 0 }); return; }
			var domain = Live.domainOfRepo(g.repo), tab = g.tab === "all" && f.status ? f.status : g.tab, open = Live.openRecords(),
				eq = [].concat((f.a || []).map(function (v) { return K.a.field + "=" + v; }), (f.c || []).map(function (v) { return K.c.field + "=" + v; })),
				like = [f.id ? "masterId~" + f.id.trim() : "", f.name ? "name~" + f.name.trim() : ""].filter(Boolean),
				params = { q: (f.q || "").trim() || (f.b || "").trim(), source: f.src, quality: f.quality, eq: eq, like: like, tab: tab, open: open },
				sig = JSON.stringify([domain, params]), seq;
			if (sig !== this._sig) { params.facet = [K.a.field, K.c.field].filter(Boolean); }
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
				return;
			}
			this._inflight = key;
			seq = this._seqG = (this._seqG || 0) + 1;  // counted only for a request that goes out
			vm.setProperty("/gr/busy", true);
			Live.goldenPage(domain, params).then(function (res) {
				if (that._inflight === key) { that._inflight = null; }
				if (seq !== that._seqG) { return; }  // a newer page or filter was asked for meanwhile
				vm.setProperty("/gr/busy", false);
				if (params.facet) { that._sig = sig; that._facets = res; that._lists(); }
				that._last = { key: key, at: Date.now(), res: res };
				that._render(res);
			}, function () {
				if (that._inflight === key) { that._inflight = null; }
				if (seq !== that._seqG) { return; }
				vm.setProperty("/gr/busy", false);
				that._render({ rows: [], total: 0 });
				MessageToast.show(that.text("p.rf.failed"));
			});
		},
		_render: function (res) {
			var that = this, vm = this.viewModel(), g = vm.getProperty("/gr"), rd = this._repoData(), K = this._kind(), ctx = this._ctx(),
				size = g.size, pages = Math.max(1, Math.ceil(res.total / size)), page = Math.min(g.page, pages),
				ST = Sem.GROUPS.record, fc = this._facets || {},
				// Open change requests per record, from the change request API: the row links to the request
				OPEN = {};
			(this.getOwnerComponent().getModel("requests").getProperty("/requests") || []).forEach(function (q) { if (q.record && Req.isOpen(q) && !OPEN[q.record]) { OPEN[q.record] = q; } });
			// the flag filter (e.g. no tax number) has no server filter yet: it applies to the page
			var rows = res.rows.filter(function (r) { return !g.applied.flag || !K.flag || K.flag(r); });
			this._page = rows;
			this._count = res.total;
			vm.setProperty("/gr/page", page);
			vm.setProperty("/gr/count", res.total);
			var sens = this._sens(), stKey = function (r) { return OPEN[r.id] ? "openCr" : r.lifecycle === "Absent" ? "absent" : r.status; };
			this.putRows("/gr/rows", rows.map(function (r) {
				var a = K.a.cell(r, ctx), b = K.b.cell(r, ctx), c = K.c.cell(r, ctx), d = K.d ? K.d.cell(r, ctx) : {},
					bv = b.state ? null : Sens.view(K.b.col, b.v, sens);
				return { id: r.id, name: ctx.ar ? r.name : (r.nameEn || r.name), changed: r.changed, changedBy: r.changedBy,
					a: a.v, aSub: a.sub || "", b: (bv ? bv.text : b.v) || "—", bState: b.state || "None", bMasked: !!(bv && bv.masked), c: c.v, cSub: c.sub || "", cDir: c.subLtr ? "LTR" : "Inherit",
					d: d.v || "", dSub: d.sub || "", dState: d.state || "None", dIcon: d.icon || "",
					icon: r.image || (K.key === "customer" ? SEG_ICON[r.segment] : "") || K.icon, color: (K.key === "customer" ? SEG_COLOR[r.segment] : "") || K.color,
					stars: r.rating ? r.rating.stars : 0, rating: r.rating, ratingTip: r.rating ? that.text("rt.tip", [r.rating.stars, r.rating.score]) : "",
					srcText: r.sources.map(function (s) { return that._srcName(s); }).join(" · "),
					srcList: r.sources.map(function (s) { return that._srcName(s); }),
					qualityText: typeof r.quality === "number" ? r.quality.toFixed(1) : "—", qualityState: typeof r.quality !== "number" ? "None" : r.quality >= 90 ? "Success" : r.quality >= 80 ? "Warning" : "Error",
					// a record no source holds any more (left out of a replace upload) says so (openspec/changes/upload-replace)
					statusText: that.text("gr.st." + stKey(r)), statusState: ST[stKey(r)][0], statusIcon: ST[stKey(r)][1],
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
			var that = this, C = this.colors, K = this._kind(), ctx = this._ctx(), f = g.applied, fc = this._facets || {},
				byVal = function (x, y) { return y.value - x.value; },
				clean = function (o) { var m = {}; Object.keys(o || {}).forEach(function (k) { if (k) { m[k] = o[k]; } }); return m; },
				qa = fc.byQuality || {}, aa = clean((fc.facets || {})[K.a.field]), cc = clean((fc.facets || {})[K.c.field]), ss = clean(fc.bySource),
				aText = function (k) { return K.key === "customer" ? ctx.seg(k) : K.a.label(k, ctx); };
			this.byId("vfGrQ").setOption(VF.donut(this, [{ key: "high", name: this.text("gr.q.high"), value: qa.high || 0, color: C.pos },
				{ key: "mid", name: this.text("gr.q.mid"), value: qa.mid || 0, color: C.crit }, { key: "low", name: this.text("gr.q.low"), value: qa.low || 0, color: C.neg }],
				f.quality ? [f.quality] : []), true);
			this.byId("vfGrA").setOption(VF.hbar(this, Object.keys(aa).map(function (k) { return { key: k, name: aText(k), value: aa[k], color: C.brand }; }).sort(byVal).slice(0, 6),
				f.a, { labelWidth: 120, empty: this.text("gr.noMatch") }), true);
			this.byId("vfGrC").setOption(VF.hbar(this, Object.keys(cc).map(function (k) { return { key: k, name: K.c.label(k, ctx), value: cc[k], color: C.info }; }).sort(byVal).slice(0, 6),
				f.c, { labelWidth: 120, empty: this.text("gr.noMatch") }), true);
			var srcCol = { c4c: C.brand, s4: C.info, csv: "#7858ff" };
			this.byId("vfGrSrc").setOption(VF.donut(this, Object.keys(ss).map(function (k) { return { key: k, name: that._srcName(k), value: ss[k], color: srcCol[k] || C.brand }; }), f.src), true);
		},
		onVfSelect: function (oEvent) {
			var d = oEvent.getParameter("data"), dim = oEvent.getSource().data("dim"), vm = this.viewModel(), a = JSON.parse(JSON.stringify(vm.getProperty("/gr/applied")));
			if (!d || !d.key) { return; }
			if (dim === "quality") { a.quality = a.quality === d.key ? "" : d.key; } else { a[dim] = VF.toggle(a[dim], d.key); }
			if (["a", "c", "src", "quality"].indexOf(dim) > -1) { vm.setProperty("/gr/show/" + (dim === "src" ? "src" : dim), true); }
			vm.setProperty("/gr/applied", a);
			vm.setProperty("/gr/f", JSON.parse(JSON.stringify(a)));
			vm.setProperty("/gr/page", 1);
			this._apply();
		},
		onTab: function () { this.viewModel().setProperty("/gr/page", 1); this._apply(); },
		/* Headline numbers of the repository (whole repository, not the sample), and the domain's open change requests */
		_kpis: function () {
			var that = this, vm = this.viewModel(), rd = this._repoData(), domain = vm.getProperty("/gr/domain"), C = this.getOwnerComponent(),
				T = C.getModel("templates").getData(), D = C.getModel("requests").getData() || { requests: [] },
				open = (D.requests || []).filter(function (r) { var t = Req.template(T, r.template); return t && t.domain === domain && Req.isOpen(r); }).length;
			var k = (rd && rd.kpis || []).map(function (x) {
				var st = x.key === "quality" ? (typeof x.value !== "number" ? "None" : x.value >= 90 ? "Success" : x.value >= 80 ? "Warning" : "Error") : ["review", "blocked", "outOfPrint"].indexOf(x.key) >= 0 && x.value ? "Warning" : "None";
				return { key: x.key, label: that.text("gr.kpi." + x.key), value: that.fmt.num(x.value), unit: typeof x.value === "number" ? x.unit || "" : "", state: st, sub: that.text("gr.kpiSub." + x.key) };
			});
			if (rd) { k.push({ key: "openCr", label: this.text("gr.kpi.openCr"), value: this.fmt.num(open), unit: "", state: open ? "Information" : "None", sub: this.text("gr.kpiSub.openCr") }); }
			vm.setProperty("/gr/kpis", k);
		},
		_header: function () {
			var that = this, vm = this.viewModel(), g = vm.getProperty("/gr"), n = this._active(g.f), stale = !this._same(g.f, g.applied),
				changed = !this._same(g.applied, this._variantFilters(g.variant)), V = this._variants();
			vm.setProperty("/gr/variants", Object.keys(V).map(function (k) { return { key: k, text: that.text("gr.v." + k), current: k === g.variant }; }));
			vm.setProperty("/gr/variantText", this.text("gr.v." + g.variant) + (changed ? " *" : ""));
			vm.setProperty("/gr/adaptText", this.text(n ? "gr.adaptN" : "gr.adapt", [n]));
			vm.setProperty("/gr/stale", stale);
			vm.setProperty("/gr/staleText", this.text("gr.stale"));
			vm.setProperty("/gr/filterSummary", n ? this.text("gr.filtered", [n]) : this.text("gr.noFilters"));
			var rd = this._repoData();
			vm.setProperty("/gr/sampleNote", this.text("gr.pageSub", [g.domainName]));
		},

		/* ---------- filter bar ---------- */
		onFilterChange: function () { this._header(); },
		onGo: function () {
			var vm = this.viewModel();
			vm.setProperty("/gr/applied", JSON.parse(JSON.stringify(vm.getProperty("/gr/f"))));
			vm.setProperty("/gr/page", 1);
			this._apply();
		},
		onRepo: function () {
			var vm = this.viewModel();
			vm.setProperty("/gr/sel", ""); vm.setProperty("/gr/selIds", []);
			this.router().navTo("goldenEntity", { domain: vm.getProperty("/gr/domain"), "?query": { repo: vm.getProperty("/gr/repo") } }, true);
		},
		onVariant: function (oEvent) {
			var k = oEvent.getParameter("item").getKey(), vm = this.viewModel(), f = this._variantFilters(k), V = this._variants();
			vm.setProperty("/gr/variant", k);
			vm.setProperty("/gr/f", f);
			vm.setProperty("/gr/applied", JSON.parse(JSON.stringify(f)));
			vm.setProperty("/gr/page", 1);
			// a variant can only filter on fields the filter bar shows
			Object.keys(V[k]).forEach(function (x) { if (FILTERS.indexOf(x) > -1) { vm.setProperty("/gr/show/" + x, true); } });
			this._apply();
		},
		/* Adapt Filters: choose which fields the filter bar shows (SAP "Adapt Filters" dialog). */
		onAdapt: function () {
			var that = this, vm = this.viewModel(), show = vm.getProperty("/gr/show"),
				oList = new List({ mode: "MultiSelect", includeItemInSelection: true, items: FILTERS.map(function (k) {
					var f = vm.getProperty("/gr/f/" + k), on = Array.isArray(f) ? f.length : !!f;
					return new StandardListItem({ title: ["a", "b", "c"].indexOf(k) > -1 ? vm.getProperty("/gr/h/" + k) : that.text("gr.f." + k), info: on ? that.text("gr.inUse") : "", infoState: "Information", selected: !!show[k] }).data("k", k);
				}) }),
				oDlg = new Dialog({ title: this.text("gr.adaptTitle"), contentWidth: "24rem", content: [oList],
					beginButton: new Button({ text: this.text("gr.ok"), type: "Emphasized", press: function () {
						oList.getItems().forEach(function (it) {
							var k = it.data("k");
							vm.setProperty("/gr/show/" + k, it.getSelected());
							if (!it.getSelected()) { vm.setProperty("/gr/f/" + k, Array.isArray(vm.getProperty("/gr/f/" + k)) ? [] : ""); }
						});
						that.store("repoio-gr-show2", vm.getProperty("/gr/show"));
						oDlg.close();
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
			var repo = this.viewModel().getProperty("/gr/repo");
			if (sub === "lineage") { this.router().navTo("goldenLineage", { repo: repo, id: id }); } else { this.router().navTo("goldenRecord", { repo: repo, id: id }); }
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
		onCopy: function () { MessageToast.show(this.text("gr.t.copy", [this.viewModel().getProperty("/gr/sel")])); },
		onExport: function () { MessageToast.show(this.text("gr.t.export", [this.fmt.num(this._count || 0)])); },
		onShare: function () {
			var url = window.location.href;
			try { navigator.clipboard.writeText(url).catch(function () { /* clipboard blocked */ }); } catch (e) { /* clipboard blocked */ }
			MessageToast.show(this.text("gr.t.share"));
		},
		onColumns: function (oEvent) {
			var vm = this.viewModel(), that = this, oCols = vm.getProperty("/gr/cols"),
				oList = new List({ mode: "MultiSelect", includeItemInSelection: true, items: COLS.filter(function (k) { return k !== "d" || vm.getProperty("/gr/hasD"); }).map(function (k) {
					return new StandardListItem({ title: ["a", "b", "c", "d"].indexOf(k) > -1 ? vm.getProperty("/gr/h/" + k) : that.text("gr.c." + k), selected: !!oCols[k] }).data("col", k);
				}), selectionChange: function (e) {
					e.getParameter("listItems").forEach(function (it) { vm.setProperty("/gr/cols/" + it.data("col"), it.getSelected()); });
					that.store("repoio-gr-cols2", vm.getProperty("/gr/cols"));
				} }),
				oPop = new Popover({ title: this.text("gr.columns"), placement: "Bottom", contentWidth: "15rem", content: [oList], afterClose: function () { oPop.destroy(); } });
			this.getView().addDependent(oPop);
			oPop.openBy(oEvent.getSource());
		}
	});
});
