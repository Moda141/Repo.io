sap.ui.define([
	"repoio/proto/controller/BaseController",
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
	"repoio/proto/util/rating",
	"repoio/proto/util/semantic",
	"repoio/proto/util/goldenKinds",
	"repoio/proto/util/requests"
], function (BaseController, MessageToast, Dialog, Button, List, StandardListItem, Popover, SearchField, Table, Column, ColumnListItem, Text, Toolbar, Rating, Sem, Kinds, Req) {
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
	return BaseController.extend("repoio.proto.controller.GoldenRecords", {
		onInit: function () {
			var show = Object.assign({}, DEFAULT_SHOW, this.store("repoio-gr-show2") || {}), cols = this.store("repoio-gr-cols2") || {};
			COLS.forEach(function (k) { if (cols[k] === undefined) { cols[k] = true; } });
			this.viewModel().setProperty("/gr", { repo: "customer-master", domain: "customers", variant: "standard", f: EMPTY(), applied: EMPTY(), show: show, cols: cols,
				page: 1, size: 25, sel: "", h: {}, kpis: [], state: "ok" });
			this.router().getRoute("goldenRecords").attachPatternMatched(this._onMatched, this);
			this.router().getRoute("goldenEntity").attachPatternMatched(this._onMatched, this);
		},
		_onMatched: function (oEvent) {
			var that = this, a = oEvent.getParameter("arguments") || {}, q = a["?query"] || {}, C = this.getOwnerComponent(), oG = C.getModel("golden"),
				oR = C.getModel("rules");
			Promise.all([oG.dataLoaded(), oR.dataLoaded(), this.data().dataLoaded(), C.getModel("templates").dataLoaded(), C.getModel("requests").dataLoaded(), C.bundleReady]).then(function () {
				that._g = oG.getData();
				var repos = that.data().getProperty("/repos") || {}, vm = that.viewModel(), sRepo = a.repo || q.repo,
					domain = a.domain || (sRepo && repos[sRepo] ? repos[sRepo].domainId : "customers");
				// One repository per page: the one asked for, else the domain's first deployed one with records
				var mine = Object.keys(repos).filter(function (k) { return repos[k].domainId === domain; });
				if (!sRepo || mine.indexOf(sRepo) < 0) {
					sRepo = mine.filter(function (k) { return that._g.repos[k] && repos[k].statusKey === "deployed"; })[0] || mine.filter(function (k) { return repos[k].statusKey !== "archived"; })[0] || mine[0] || "";
				}
				if (vm.getProperty("/gr/repo") !== sRepo || vm.getProperty("/gr/domain") !== domain) {
					vm.setProperty("/gr/variant", "standard"); vm.setProperty("/gr/f", EMPTY()); vm.setProperty("/gr/applied", EMPTY()); vm.setProperty("/gr/page", 1); vm.setProperty("/gr/sel", "");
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
				gov: function (k) { return that.text("gov." + k); },
				seg: function (k) { var x = segs.filter(function (s) { return s.key === k; })[0]; return x ? that._t(x) : "—"; },
				n: function (x) { return Number(x).toLocaleString(ar ? "ar-EG" : "en-US"); } };
		},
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
			var rows = rd ? rd.rows : [], uniq = function (f) { return rows.map(f).filter(function (v, i, a) { return v && a.indexOf(v) === i; }); };
			vm.setProperty("/gr/optA", K.key === "customer" ? this._segments().map(function (s) { return { key: s.key, text: that._t(s) }; })
				: uniq(K.a.key).sort().map(function (k) { return { key: k, text: K.a.label(k, ctx) }; }));
			vm.setProperty("/gr/optC", uniq(K.c.key).sort().map(function (k) { return { key: k, text: K.c.label(k, ctx) }; }));
			vm.setProperty("/gr/srcs", uniq(function (r) { return r.sources.join(","); }).join(",").split(",").filter(function (v, i, a) { return v && a.indexOf(v) === i; })
				.map(function (k) { return { key: k, text: that._srcName(k) }; }));
		},
		_match: function (r, f) {
			var K = this._kind(), ctx = this._ctx(), q = (f.q || "").trim().toLowerCase();
			if (q) {
				var a = K.a.cell(r, ctx), c = K.c.cell(r, ctx);
				if ([r.id, r.name, r.nameEn, K.b.text(r), a.v, a.sub, c.v, c.sub].join(" ").toLowerCase().indexOf(q) < 0) { return false; }
			}
			if (f.status && r.status !== f.status) { return false; }
			if (f.id && r.id.toLowerCase().indexOf(f.id.trim().toLowerCase()) < 0) { return false; }
			if (f.name && (r.name + " " + (r.nameEn || "")).toLowerCase().indexOf(f.name.trim().toLowerCase()) < 0) { return false; }
			if (f.b && String(K.b.text(r) || "").replace(/\D/g, "").indexOf(f.b.replace(/\D/g, "")) < 0 && String(K.b.text(r) || "").toLowerCase().indexOf(f.b.trim().toLowerCase()) < 0) { return false; }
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

		_apply: function () {
			var that = this, vm = this.viewModel(), g = vm.getProperty("/gr"), rd = this._repoData(), K = this._kind(), ctx = this._ctx(),
				all = rd ? rd.rows.filter(function (r) { return that._match(r, g.applied); }) : [],
				size = g.size, pages = Math.max(1, Math.ceil(all.length / size)), page = Math.min(g.page, pages),
				ST = Sem.GROUPS.record;
			this._all = all;
			vm.setProperty("/gr/page", page);
			vm.setProperty("/gr/count", all.length);
			vm.setProperty("/gr/rows", all.slice((page - 1) * size, page * size).map(function (r) {
				var a = K.a.cell(r, ctx), b = K.b.cell(r, ctx), c = K.c.cell(r, ctx), d = K.d ? K.d.cell(r, ctx) : {};
				return { id: r.id, name: ctx.ar ? r.name : (r.nameEn || r.name), changed: r.changed, changedBy: r.changedBy,
					a: a.v, aSub: a.sub || "", b: b.v || "—", bState: b.state || "None", c: c.v, cSub: c.sub || "", cDir: c.subLtr ? "LTR" : "Inherit",
					d: d.v || "", dSub: d.sub || "", dState: d.state || "None", dIcon: d.icon || "",
					icon: r.image || (K.key === "customer" ? SEG_ICON[r.segment] : "") || K.icon, color: (K.key === "customer" ? SEG_COLOR[r.segment] : "") || K.color,
					stars: r.rating ? r.rating.stars : 0, rating: r.rating, ratingTip: r.rating ? that.text("rt.tip", [r.rating.stars, r.rating.score]) : "",
					srcText: r.sources.map(function (s) { return that._srcName(s); }).join(" · "),
					srcList: r.sources.map(function (s) { return that._srcName(s); }),
					qualityText: r.quality.toFixed(1), qualityState: r.quality >= 90 ? "Success" : r.quality >= 80 ? "Warning" : "Error",
					statusText: that.text("gr.st." + r.status), statusState: ST[r.status][0], statusIcon: ST[r.status][1], selected: r.id === g.sel };
			}));
			vm.setProperty("/gr/countText", this.text("gr.count", [this.fmt.num(all.length)]));
			vm.setProperty("/gr/noData", rd ? this.text("gr.noMatch") : this.text("gr.noSample"));
			vm.setProperty("/gr/total", rd ? this.fmt.num(rd.total) : "—");
			this._kpis();
			this._header();
		},
		/* Headline numbers of the repository (whole repository, not the sample), and the domain's open change requests */
		_kpis: function () {
			var that = this, vm = this.viewModel(), rd = this._repoData(), domain = vm.getProperty("/gr/domain"), C = this.getOwnerComponent(),
				T = C.getModel("templates").getData(), D = C.getModel("requests").getData() || { requests: [] },
				open = (D.requests || []).filter(function (r) { var t = Req.template(T, r.template); return t && t.domain === domain && Req.isOpen(r); }).length;
			var k = (rd && rd.kpis || []).map(function (x) {
				var st = x.key === "quality" ? (x.value >= 90 ? "Success" : x.value >= 80 ? "Warning" : "Error") : ["review", "blocked", "outOfPrint"].indexOf(x.key) >= 0 && x.value ? "Warning" : "None";
				return { key: x.key, label: that.text("gr.kpi." + x.key), value: that.fmt.num(x.value), unit: x.unit || "", state: st, sub: that.text("gr.kpiSub." + x.key) };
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
			vm.setProperty("/gr/sampleNote", this.text("gr.pageSub", [g.domainName]) + (rd ? " · " + this.text("gr.sampleNote", [this.fmt.num(rd.rows.length), this.fmt.num(rd.total)]) : ""));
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
			vm.setProperty("/gr/sel", "");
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
		onSelect: function (oEvent) {
			var o = oEvent.getParameter("listItem").getBindingContext("view").getObject();
			this.viewModel().setProperty("/gr/sel", o.id);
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
		onExport: function () { MessageToast.show(this.text("gr.t.export", [this.fmt.num((this._all || []).length)])); },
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
