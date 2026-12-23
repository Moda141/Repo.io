sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"repoio/console/util/repoConnect",
	"repoio/console/util/survivorship",
	"repoio/console/util/rating",
	"repoio/console/util/live",
	"repoio/console/util/semantic",
	"repoio/console/util/createFlows",
	"repoio/console/util/sensitive",
	"repoio/console/util/access",
	"repoio/console/util/audit",
	"sap/m/MessageBox"
], function (BaseController, MessageToast, RepoConnect, Surv, Rating, Live, Sem, Flows, Sens, A, Audit, MessageBox) {
	"use strict";

	var HEALTH_ICON = { healthy: "sap-icon://sys-enter-2", attention: "sap-icon://alert", draft: "sap-icon://edit", archived: "sap-icon://locked" },
		STATE_ICON = { Success: "sap-icon://sys-enter-2", Warning: "sap-icon://alert", Error: "sap-icon://error", Information: "sap-icon://synchronize", None: "" },
		GOLDEN = { pos: "golden.pos", crit: "golden.crit", neg: "golden.neg" };

	/* Repository page (Domain management). Read only; model from Models & rules (model/rules.json), the rest sample data. */
	return BaseController.extend("repoio.console.controller.Repository", Object.assign({}, RepoConnect, {
		onInit: function () {
			this.viewModel().setProperty("/rp", {});
			this.router().getRoute("repository").attachPatternMatched(this._onMatched, this);
		},
		_onMatched: function (oEvent) {
			var that = this, C = this.getOwnerComponent();
			this._id = oEvent.getParameter("arguments").repo;
			Promise.all([this.data().dataLoaded(), C.getModel("rules").dataLoaded(), C.getModel("golden").dataLoaded(), C.getModel("tables").dataLoaded(), C.getModel("users").dataLoaded(), C.getModel("templates").dataLoaded()]).then(function () {
				return that._rate();  // before the page shows: its header holds their average
			}).then(function () {
				that._show();
				if (that._golden) { that.onGoldenFilter(); }
				var op = that.byId("op");
				op.setSelectedSection(op.getSections()[0]);
			});
		},

		/* The stars of the newest records, which the page lists (openspec/changes/record-rating) */
		_rate: function () {
			var G = this.getOwnerComponent().getModel("golden").getProperty("/repos/" + this._id),
				ask = ((G && G.rows) || []).filter(function (g) { return g.lifecycle === "Active"; });
			return !ask.length ? null : Live.ratings(Live.domainOfRepo(this._id), ask.map(function (g) { return g.id; })).then(function (by) {
				ask.forEach(function (g) { g.rating = by[g.id] || null; });
			});
		},
		_show: function () {
			var that = this, T = this.text.bind(this), n = this.fmt.num, ar = this.lang() === "ar", C = this.getOwnerComponent(), D = this.data(),
				r = D.getProperty("/repos/" + this._id);
			if (!r) { this.router().navTo("domains", {}, true); return; }
			var d = D.getProperty("/domains").filter(function (x) { return x.id === r.domainId; })[0], sources = D.getProperty("/sources"),
				M = (C.getModel("rules").getProperty("/models") || []).filter(function (m) { return m.repo === r.id; })[0],
cols = (C.getModel("rules").getProperty("/repoColumns/" + r.id) || []).filter(function (c) {
					// The repository's attributes are its model's own (ADR-0028)
					var mm = (C.getModel("rules").getProperty("/models") || []).filter(function (m) { return m.repo === r.id; })[0];
					// a repository without a model has no attributes: its owners add them in Models & rules
					return !!mm && (c.derived || (mm.attributes || []).some(function (a) { return a.name === c.col; }));
				}),
				goldenIds = (C.getModel("golden").getProperty("/repos/" + r.id + "/details")) || {},
				deployed = r.status === "Deployed";
			this._domainId = r.domainId;
			this._model = M;

			// Attributes: repository columns with their role in matching and survivorship rule (from the match model)
			var role = function (col) {
				if (!M) { return "—"; }
				var c = (M.comparisons || []).filter(function (x) { return x.field === col && x.on; })[0],
					b = (M.blocking || []).some(function (x) { return x.fields.indexOf(col) > -1; }), out = [];
				if (c) { out.push(T("rp.role." + c.method)); }
				if (b) { out.push(T("rp.role.block")); }
				return out.join(" · ") || "—";
			};
			var surv = function (col) {
				if (!M) { return "—"; }
				var rule = Surv.ruleOf(M, col), g = Surv.groupOf(M, col);
				return (g ? g.name + " \u00b7 " : "") + (Surv.key(rule) === "recent" ? T("mr.rule.recent")
					: Surv.orderText(M, rule, function (s) { return sources[s] ? sources[s].name : s; }, that.isRtl()) || T("mr.rule.sourcePriority"));
			};
			this._attrs = cols.map(function (c) {
				var sf = c.cls ? { cls: c.cls, rule: ((M && M.attributes || []).filter(function (a) { return a.name === c.col; })[0] || {}).mask || "full" } : null;
				return { col: c.col, label: ar ? c.ar : c.en, derived: !!c.derived, kindText: T("rp.kind." + (c.kind || "text")), role: role(c.col), surv: surv(c.col),
					clsText: T("sens.cls." + (sf ? sf.cls : "internal")), clsState: sf ? (sf.cls === "restricted" ? "Error" : "Warning") : "None",
					clsIcon: sf ? "sap-icon://locked" : "", maskText: sf ? T("sens.rule." + sf.rule) : "" };
			});

			var prio = (M && M.survivorship ? M.survivorship.priority || [] : r.sourceRows.slice().sort(function (a, b) { return a.priority - b.priority; }).map(function (s) { return s.id; }))
				.map(function (s, i) { return (i + 1) + ". " + (sources[s] ? sources[s].name : s); }).join("  ›  ");
			// A draft model may have no thresholds yet (only attributes): show "—", never fail the page
			var f2 = function (v) { return typeof v === "number" ? v.toFixed(2) : "—"; }, K = M ? M.consolidation || {} : {};
			var matchFacts = M ? [
				{ label: T("rp.autoMerge"), value: K.auto && typeof K.autoMerge === "number" ? "≥ " + f2(K.autoMerge) : K.auto ? "—" : T("rp.off"), dir: "LTR" },
				{ label: T("rp.review"), value: f2(K.review) + " – " + f2(K.autoMerge), dir: "LTR" },
				{ label: T("rp.requestStop"), value: "≥ " + f2((M.requestCheck || {}).stop), dir: "LTR" },
				{ label: T("repo.blocking"), value: (M.blocking || []).map(function (b) { return b.fields.join(" + "); }).join("  ·  "), dir: "LTR" },
				{ label: T("rp.segmentBy"), value: M.segmentBy ? M.segmentBy + " (" + M.segments.length + ")" : "—", dir: "LTR" },
				{ label: T("repo.priority"), value: prio, dir: "Inherit" }
			] : [];

			// Golden records: the golden records API sample when there is one (customer-master), otherwise the repository sample
			var G = C.getModel("golden").getProperty("/repos/" + r.id), STK = { unchanged: "pos", openCr: "crit", review: "crit" };
			var gr = (G ? G.rows.map(function (g) {
				return { id: g.id, name: g.name, sub: that.text("gov." + g.state), image: g.image, quality: g.quality, prob: g.prob, nSrc: g.sources.length,
					srcText: g.sources.map(function (k) { return sources[k] ? sources[k].name : k; }).join(" · "), rating: g.rating, stateKey: STK[g.status] || "pos",
					stateText: T("gr.st." + g.status), state: Sem.state("record", g.status), lastMerge: g.changed };
			}) : (r.goldenRecords || []).map(function (g) {
				return { id: g.id, name: g.name, sub: g.sub, image: "", quality: g.quality, prob: g.prob, nSrc: g.sources.length,
					srcText: g.sources.map(function (s) { return s.name; }).join(" · "), rating: g.rating, stateKey: g.stateKey,
					stateText: T(GOLDEN[g.stateKey] || "golden.pos"), state: g.state, lastMerge: g.lastMerge };
			})).map(function (g) {
				return Object.assign(g, { avatar: g.image || "sap-icon://customer", qualityText: typeof g.quality === "number" ? g.quality.toFixed(2) + "%" : "—", qNum: typeof g.quality === "number" ? g.quality.toFixed(1) : "—",
					qualityState: Sem.quality(g.quality), probText: typeof g.prob === "number" ? (g.prob * 100).toFixed(1) + "%" : "—",
					rated: !!g.rating, stars: g.rating ? g.rating.stars : 0, ratingTip: g.rating ? T("rt.tip", [g.rating.stars, g.rating.score]) : "",
					stateIcon: STATE_ICON[g.state] || "", open: !!goldenIds[g.id], attn: g.stateKey !== "pos" || (g.rating && g.rating.stars < 3) });
			});
			this._golden = gr;
			var nAttn = gr.filter(function (g) { return g.attn; }).length,
				rated = gr.filter(function (g) { return !!g.rating; }),
				avg = rated.length ? rated.reduce(function (x, g) { return x + g.rating.stars; }, 0) / rated.length : 0,
				bk = Rating.buckets(gr), bmax = Math.max.apply(null, bk.concat([1]));
			var bar = function (val, max, label, sub) {
				var pct = max ? Math.min(100, val / max * 100) : 0;
				return "<div class=\"repoioRpMeter\"><div class=\"repoioRpMeterTrack\"><span style=\"width:" + pct.toFixed(1) + "%\">" + label + "</span></div>" +
					"<div class=\"repoioRpMeterSub\">" + sub + "</div></div>";
			};
			var ratingBar = "<div class=\"repoioRpStars\">" + bk.map(function (c, i) {
				return "<div class=\"repoioRpStarCol\" title=\"" + T("rt.bucket", [i, c]) + "\"><span style=\"height:" + Math.round(c / bmax * 100) + "%\"></span><i>" + i + "★</i></div>";
			}).join("") + "</div>";

			// Tables of the participating sources that feed this repository
			var tables = [];
			r.sourceIds.forEach(function (sid) {
				(sources[sid].tables || []).forEach(function (t) {
					if (t.usedIn.some(function (u) { return u.id === r.id; })) {
						tables.push({ source: sid, schema: t.schema, table: t.id, name: t.name, path: sid + " / " + t.schema + " / " + t.id, sourceName: sources[sid].name,
							rowsText: n(t.rows), cols: String(t.cols), qualityText: that.fmt.pct(t.quality), qNum: t.quality === null ? "—" : t.quality.toFixed(1), qualityState: t.qualityState, profiled: t.profiled });
					}
				});
			});

			// Tags classify the repository (PII, tier, business line); they are not statuses, so they stay neutral (Fiori semantic rule).
			var tags = r.tags.map(function (t) { return { text: t, icon: t === "PII" ? "sap-icon://private" : /^Tier/.test(t) ? "sap-icon://tag" : "" }; });
			this.viewModel().setProperty("/rp", {
				name: r.name, sub: T("rp.sub", [r.code]), icon: d ? d.icon : "sap-icon://badge", domainText: this.domainName(d), model: r.model,
				owners: r.owners, ownerNames: r.owners.map(function (o) { return o.name; }), tags: tags, deployed: deployed,
				healthText: T("health." + r.healthKey), healthState: r.healthState, healthIcon: HEALTH_ICON[r.healthKey] || "",
				hasModel: !!M, hasGoldenList: deployed && !!C.getModel("golden").getProperty("/repos/" + r.id),
				code: T("rp.sub", [r.code]), deployedText: deployed ? r.deployed : T("repo.notDeployed"),
				big: [
					{ label: T("domains.col.status"), value: T("health." + r.healthKey), dir: "Inherit", state: r.healthKey === "healthy" ? "Success" : r.healthState, icon: HEALTH_ICON[r.healthKey] || "" },
					{ label: T("domains.col.quality"), value: deployed && typeof r.quality === "number" ? r.quality.toFixed(1) + "%" : "—", dir: "LTR" },
					{ label: T("repo.golden"), value: deployed ? n(r.golden) : "—", dir: "LTR" }
				],
				capBar: bar(deployed ? r.golden : 0, r.cap, deployed ? n(r.golden) : "0", T("rp.capOf", [n(r.cap)])),
				avgStars: Math.round(avg * 2) / 2, rated: rated.length > 0, avgText: rated.length ? T("rp.avg", [avg.toFixed(1), n(rated.length)]) : T("rp.noRatings"), ratingBar: ratingBar,
				attrsTab: T("rp.tab.attrs", [this._attrs.length]), goldenTab: T("rp.tab.golden", [n(deployed ? r.golden : gr.length)]),
				sourcesTab: T("rp.tab.sources", [r.sourceIds.length]), sourcesTitle: T("cds.listTitle", [r.sourceIds.length]), tablesTab: T("rp.tab.tables", [tables.length]), gsort: "quality",
				kpis: [
					{ label: T("domains.col.status"), text: T("health." + r.healthKey), state: r.healthState, icon: HEALTH_ICON[r.healthKey] || "sap-icon://status-inactive" },
					{ label: T("repo.golden"), value: deployed ? n(r.golden) : "—", unit: "", state: "None" },
					{ label: T("repo.sources"), value: String(r.sourceIds.length), unit: "", state: "None" },
					{ label: T("domains.col.quality"), value: deployed && typeof r.quality === "number" ? r.quality.toFixed(1) : "—", unit: deployed && typeof r.quality === "number" ? "%" : "", state: deployed ? r.qualityState : "None" },
					{ label: T("repo.deployed"), value: deployed ? r.deployed : T("repo.notDeployed"), unit: "", state: "None" }
				],
				modelFacts: [
					{ label: T("repo.model"), value: r.model, dir: "Inherit" },
					{ label: T("rp.matchModel"), value: M ? (ar ? M.ar : M.en) : "—", dir: "Inherit" },
					{ label: T("repo.version"), value: M ? "v" + M.version : "—", dir: "LTR" },
					{ label: T("repo.modelStatus"), value: M ? T("rp.mstatus." + M.status) : "—", dir: "Inherit" },
					{ label: T("domain.owner"), value: "—", person: M ? M.owner : (r.owners[0] || {}).name || "", dir: "Inherit" },
					{ label: T("rp.changed"), value: M ? M.changed : "—", dir: "LTR" }
				],
				matchFacts: matchFacts,
				aq: "", attrs: this._attrs, attrsTitle: T("rp.attrsN", [this._attrs.length]),
				gf: "all", gq: "", golden: [], goldenTitle: T("rp.goldenSample", [Math.min(50, gr.length), n(deployed ? r.golden : 0)]),
				gc: { all: T("rp.gc.all", [gr.length]), attn: T("rp.gc.attn", [nAttn]) },
				goldenEmpty: deployed ? T("repo.goldenEmpty") : T("repo.goldenEmptyDraft"),
				goldenFooter: T("repo.goldenFooter", [Math.min(50, gr.length), n(r.golden)]),
				sources: r.sourceRows.slice().sort(function (a, b) { return a.priority - b.priority; }).map(function (s) {
					return { name: s.name, host: s.host, type: s.type, priority: String(s.priority), tables: String(s.tables), rowsText: s.rows === null || s.rows === undefined ? "\u2014" : n(s.rows),
						qualityText: that.fmt.pct(s.quality), qNum: s.quality === null ? "—" : s.quality.toFixed(1), qualityState: s.qualityState,
						contribText: s.pending || s.contributes === null || s.contributes === undefined ? "\u2014" : T("rp.contrib", [s.contributes, s.goldenCount]),
						sync: s.sync, stateText: s.pending ? T("cds.pending") : T("rp.sync." + s.state), state: s.state === "None" ? "None" : s.state,
						stateIcon: s.pending ? "sap-icon://pending" : STATE_ICON[s.state] || "" };
				}),
				tables: tables
			});
			this._fillAccess(r);
		},

		/* Access to sensitive data (ADR-0022 amendment 2026-11-29): named users and teams who see this repository's
		   confidential values unmasked and may reveal restricted ones with a reason. Granted by a repository owner; every change
		   is audited; checked server-side by repoio-service and Trino. */
		_fillAccess: function (r) {
			var that = this, ar = this.lang() === "ar", U = this.getOwnerComponent().getModel("users").getData(), idx = A.index(U.org), me = this.getOwnerComponent().getModel("templates").getProperty("/me"),
				a = (U.sensitiveAccess = U.sensitiveAccess || {})[r.id] = U.sensitiveAccess[r.id] || { teams: [], users: [] },
				uniq = function (e, i, all) { return all.findIndex(function (x) { return x.name === e.name; }) === i; },
				members = function (t) { return U.employees.filter(function (e, i, all) { return e.team === t && uniq(e, i, all); }).length; },
				unit = function (k) { return idx[k] ? A.unitText(idx[k].unit, ar) : k; },
				rows = a.teams.map(function (t) { return { key: "t:" + t, kind: "team", icon: A.TYPE_ICON.team, name: unit(t), sub: that.text("sens.members", [members(t)]) }; })
					.concat(a.users.map(function (n) { var e = U.employees.filter(function (x) { return x.name === n; })[0]; return { key: "u:" + n, kind: "user", person: n, name: that.personLabel(n), sub: e ? unit(e.team) : "" }; })),
				classified = this._attrs.filter(function (x) { return x.clsIcon; }).length;
			this._accessRepo = r;
			this.viewModel().setProperty("/rp/acc", { rows: rows, title: this.text("sens.accTitle", [rows.length]), classified: classified,
				note: this.text(classified ? "sens.accNote" : "sens.accNone", [classified]), canEdit: r.owners.some(function (o) { return o.name === me; }),
				mineText: this.text(Sens.hasAccess(U, r.id, me) ? "sens.mineYes" : "sens.mineNo") });
			this.viewModel().setProperty("/rp/accTab", this.text("sens.tab", [rows.length]));
		},
		onAccessAdd: function () {
			var that = this, ar = this.lang() === "ar", U = this.getOwnerComponent().getModel("users").getData(), idx = A.index(U.org), r = this._accessRepo, a = U.sensitiveAccess[r.id],
				cand = Object.keys(idx).filter(function (k) { return idx[k].unit.type === "team" && a.teams.indexOf(k) < 0; })
					.map(function (k) { return { id: "t:" + k, title: A.unitText(idx[k].unit, ar), description: that.text("um.type.team"), icon: A.TYPE_ICON.team }; })
					.concat(U.employees.filter(function (e, i, all) { return a.users.indexOf(e.name) < 0 && all.findIndex(function (x) { return x.name === e.name; }) === i; })
						.map(function (e) { return { id: "u:" + e.name, title: that.personLabel(e.name), description: idx[e.team] ? A.unitText(idx[e.team].unit, ar) : "", icon: "sap-icon://person-placeholder" }; }));
			A.pick(this, cand, this.text("sens.addTitle", [r.name]), function (ids) {
				ids.forEach(function (id) { if (id[0] === "t") { a.teams.push(id.slice(2)); } else { a.users.push(id.slice(2)); } });
				Audit.log(that, { area: "admin", action: "update", type: "repository", object: r.name, en: "Sensitive data access granted to " + ids.length + " team(s) / user(s)", ar: "منح الوصول للبيانات الحساسة لـ " + ids.length, ref: { route: "repository", args: { repo: r.id } } });
				that._fillAccess(r); MessageToast.show(that.text("sens.t.added", [ids.length]));
			});
		},
		onAccessRemove: function (oEvent) {
			var that = this, o = oEvent.getSource().getBindingContext("view").getObject(), U = this.getOwnerComponent().getModel("users").getData(), r = this._accessRepo, a = U.sensitiveAccess[r.id];
			MessageBox.confirm(this.text("sens.removeConfirm", [o.name, r.name]), { onClose: function (x) {
				if (x !== MessageBox.Action.OK) { return; }
				var k = o.key.slice(2);
				if (o.kind === "team") { a.teams = a.teams.filter(function (t) { return t !== k; }); } else { a.users = a.users.filter(function (u) { return u !== k; }); }
				Audit.log(that, { area: "admin", action: "update", type: "repository", object: r.name, en: "Sensitive data access removed from " + o.name, ar: "إزالة الوصول للبيانات الحساسة من " + o.name, ref: { route: "repository", args: { repo: r.id } } });
				that._fillAccess(r);
			} });
		},
		onAttrSearch: function (e) {
			var q = (e.getParameter("newValue") || "").toLowerCase(), f = this._attrs.filter(function (a) { return !q || (a.label + " " + a.col + " " + a.role).toLowerCase().indexOf(q) > -1; });
			this.viewModel().setProperty("/rp/attrs", f);
			this.viewModel().setProperty("/rp/attrsTitle", this.text("rp.attrsN", [f.length]));
		},
		onGoldenFilter: function () {
			var V = this.viewModel(), k = V.getProperty("/rp/gf"), q = (V.getProperty("/rp/gq") || "").toLowerCase(), sort = V.getProperty("/rp/gsort");
			V.setProperty("/rp/golden", this._golden.filter(function (g) { return (k === "all" || g.attn) && (!q || (g.name + " " + g.id).toLowerCase().indexOf(q) > -1); })
				.sort(function (a, b) {
					if (sort === "quality") { return b.quality - a.quality; }
					if (sort === "name") { return a.name.localeCompare(b.name); }
					return (b.stars - a.stars) || (b.quality - a.quality);
				}).slice(0, 50));  // a preview: the golden records page pages through all of them
		},
		onRating: function (e) {
			var r = e.getSource().getBindingContext("view").getProperty("rating");
			if (r) { Rating.open(this, r, e.getSource()); }
		},
		onGolden: function (e) {
			var o = e.getSource().getBindingContext("view").getObject();
			if (o.open) { this.router().navTo("goldenRecord", { repo: this._id, id: o.id }); }
		},
		onTable: function (e) {
			var o = e.getSource().getBindingContext("view").getObject();
			this.router().navTo("table", { source: o.source, schema: o.schema, table: o.table });
		},
		onConnect: function () { this._openRepoConnect(this._id); },
		onAddSource: function () {
			var that = this;
			Flows.addDataSource(this, this._id, function () { that._show(); });
		},
		onOpenGolden: function () { this.router().navTo("goldenRecords", { repo: this._id }); },
		onOpenModel: function () { this.router().navTo("models", { model: this._model ? this._model.key : undefined }); },
		/* The attributes are edited on the repository's model (ADR-0028) */
		onRequestModel: function () {
			if (this._model) { this.router().navTo("models", { model: this._model.key }); } else { this.router().navTo("models"); }
		},
		onToCatalog: function () { this.router().navTo("domains"); },
		onToDomain: function () {
			var r = this.data().getProperty("/repos/" + this._id);
			if (r) { this.router().navTo("domain", { domain: r.domainId }); } else { this.router().navTo("domains"); }
		},
		onCopyLink: function () {
			var that = this, done = function () { MessageToast.show(that.text("cat.linkCopied")); };
			try { navigator.clipboard.writeText(window.location.href).then(done, done); } catch (err) { done(); }
		}
	}));
});
