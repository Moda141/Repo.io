sap.ui.define([
	"repoio/console/util/live",
	"repoio/console/controller/BaseController",
	"repoio/console/util/lineage",
	"sap/m/MessageToast",
	"sap/m/Popover",
	"sap/m/List",
	"sap/m/StandardListItem",
	"sap/m/VBox",
	"sap/m/Text",
	"repoio/console/util/imageRequest",
	"repoio/console/util/rating",
	"repoio/console/util/semantic",
	"repoio/console/util/goldenKinds",
	"repoio/console/util/requests",
	"repoio/console/util/sensitive",
	"repoio/console/util/audit",
	"sap/m/Dialog", "sap/m/Button", "sap/m/TextArea", "sap/m/Label",
	"repoio/console/util/modelAttrs",
	"repoio/console/util/journey",
	"repoio/console/util/lineageLinks",
	"repoio/console/util/followRecord"
], function (Live, BaseController, Lin, MessageToast, Popover, List, StandardListItem, VBox, Text, ImageRequest, Rating, Sem, Kinds, Req, Sens, Audit, Dialog, Button, TextArea, Label, MA, Journey, Links, Follow) {
	"use strict";

	// history lines the platform writes that are not attributes: a merge (openspec/changes/merged-golden-records), the
	// records of a split golden record, the record's status
	var MERGE_KINDS = { merged_into: "mergedInto", merged_from: "mergedFrom" },
		SYSTEM_LINES = ["merged_into", "merged_from", "records_moved_to", "status", "source_keys"];

	var SEG_ICON = { teacher: "sap-icon://education", retailer: "sap-icon://retail-store", callCenter: "sap-icon://call", student: "sap-icon://family-care",
			charityStudent: "sap-icon://heart" },
		SEG_COLOR = { teacher: "Accent6", retailer: "Accent8", callCenter: "Accent5", student: "Accent3", charityStudent: "Accent2" },
		GROUPS = {
			basic: ["name", "account_type", "promotion_group", "classification_group"],
			basicMore: ["final_subject", "final_stages", "wholesaler_id", "distributor_id"],
			contact: ["mobile_1", "mobile_2", "mobile_3", "phone", "whatsapp", "contact_mobile", "email"],
			address: ["state_id", "main_territory_id", "territory_1_id", "territory_2_id", "sales_district"],
			type: ["parent_name", "national_id", "linked_account_id"]
		},
		LTR = ["mobile_1", "mobile_2", "mobile_3", "phone", "whatsapp", "contact_mobile", "email", "main_territory_id", "territory_1_id", "territory_2_id",
			"sales_district", "national_id", "linked_account_id", "wholesaler_id", "distributor_id", "account_type"];

	/* J2: one golden record, read only. Every value shows where it came from (source, survivorship rule, model version);
	   a correction goes through "Request a change" (J3), never an inline edit. */
	return BaseController.extend("repoio.console.controller.GoldenRecord", Object.assign({}, Follow, {
		onInit: function () {
			// this page exists twice (beside the list, and at the record's own address) and both show /go; the second one can
			// be built in the background after a record is already on screen (Component._warmUp), so it never clears it
			if (!this.viewModel().getProperty("/go")) {
				this.viewModel().setProperty("/go", {});
				this.viewModel().setProperty("/goShowProv", false);
			}
			// The record opens beside its list (GoldenRecords, flexible column layout); the record's own address opens the
			// list with the record beside it
			this.router().getRoute("goldenRecord").attachPatternMatched(this._onMatched, this);
		},
		/* The copy embedded in the list's second column: its host is the list's controller */
		_isEmbedded: function () { return this.getView().getId().indexOf("--grRec") > -1; },
		_onMatched: function (oEvent) {
			if (this._isEmbedded()) { return; }
			var a = oEvent.getParameter("arguments"), that = this;
			this.data().dataLoaded().then(function () {
				var r = (that.data().getProperty("/repos") || {})[a.repo], domain = r ? r.domainId : "customers";
				that.router().navTo("goldenEntity", { domain: domain, "?query": { repo: a.repo, record: a.id } }, true);
			});
		},
		/* Shows one record (called by the list when its row opens) */
		showRecord: function (repo, id, host) {
			var that = this, a = { repo: repo, id: id }, oG = this.getOwnerComponent().getModel("golden"), oR = this.getOwnerComponent().getModel("rules");
			this._host = host;
			this._repo = a.repo; this._id = a.id;
			this._readFollow(a.id);
			Promise.all([oG.dataLoaded(), oR.dataLoaded(), this.data().dataLoaded ? this.data().dataLoaded() : null, this.getOwnerComponent().getModel("templates").dataLoaded(), this.getOwnerComponent().getModel("requests").dataLoaded(), this.getOwnerComponent().getModel("users").dataLoaded()]).then(function () {
				// The record, its source records and change log from GET /api/v1/goldenRecords/{domain}/{masterId}
				return Live.record(Live.domainOfRepo(a.repo), a.id).catch(function () { return null; });
			}).then(function () {
				that._g = oG.getData();
				that._show();
				that.viewModel().setProperty("/go/embedded", !!that._host);
				that._rate(a);
				var op = that.byId("op");
				if (op.getSections().length) { op.setSelectedSection(op.getSections()[0]); }
			});
		},
		_ar: function () { return this.lang() === "ar"; },
		_t: function (o) { return o ? (this._ar() ? o.ar || o.en : o.en || o.ar) : ""; },
		_srcName: function (id) { var s = (this.data().getProperty("/sources") || {})[id]; return s ? s.name : id; },
		_col: function (k) {
			if (this._attrLabel && this._attrLabel[k]) { return this._attrLabel[k]; }
			if (SYSTEM_LINES.indexOf(k) > -1) { return this.text("go.h." + k); }
			var c = (this.getOwnerComponent().getModel("rules").getProperty("/repoColumns/" + this._repo) || []).filter(function (x) { return x.col === k; })[0];
			return c ? this._t(c) : k;
		},
		_model: function () {
			return (this.getOwnerComponent().getModel("rules").getProperty("/models") || []).filter(function (m) { return m.repo === this._repo; }, this)[0];
		},
		/* Codes as words, the same way the entity's list shows them (util/goldenKinds.js) */
		_ctx: function () {
			var that = this, T = this.getOwnerComponent().getModel("templates").getData(), ar = this._ar(), segs = (this._model() || {}).segments || [];
			return { T: this.text.bind(this), ar: ar,
				list: function (l, code) { var v = (((T.refLists || {})[l] || {}).values || []).filter(function (x) { return x.code === String(code); })[0]; return v ? (ar ? v.ar : v.en) : (code || "—"); },
				gov: function (k) { return k && that.getOwnerComponent().bundle.hasText("gov." + k) ? that.text("gov." + k) : (k || "—"); },
				seg: function (k) { var x = segs.filter(function (s) { return s.key === k; })[0]; return x ? that._t(x) : (k || "—"); },
				n: function (x) { return Number(x).toLocaleString("en-US"); },
				mask: function (col, v) { return that._maskFn ? that._maskFn(col, v) : v; } };
		},
		_display: function (k, v) {
			if (!v) { return "—"; }
			if (this._K && this._K.key !== "customer") {
				var c = this._ctx();
				if (k === "state_id") { return c.list("GOVERNORATE", v); }
				if (k === "partner_type") { return this.text("gr.pt." + v); }
				if (k === "grade") { return c.list("GRADE", v); }
				if (k === "subject") { return this.text("gr.subj." + v); }
				if (k === "language") { return this.text("gr.lang." + v); }
				if (k === "series_code") { return this.text("gr.series." + v) + " (" + v + ")"; }
				if (k === "country") { return v === "EG" ? this.text("go.egypt") : v; }
				return v;
			}
			if (k === "state_id") { return this.text("gov." + v) + " (" + v + ")"; }
			if (k === "account_type") {
				var s = ((this._model() || {}).segments || []).filter(function (x) { return x.values.indexOf(v) > -1; })[0];
				return v + (s ? " · " + this._t(s) : "");
			}
			return v;
		},
		/* A model version as it is named: "v3" for a number, the name as it is when it already carries one. */
		_ver: function (v) { return v === null || v === undefined || v === "" ? "\u2014" : /^\d+$/.test(String(v)) ? "v" + v : String(v); },
		_ruleText: function (r) {
			if (!r) { return ""; }
			if (r.indexOf("group:") === 0) { return this.text("mr.grp." + r.slice(6)) + " · " + this.text("go.asGroup"); }
			return r === "create" ? this.text("go.created") : this.text("mr.rule." + r);
		},

		/* The record's stars, after it shows (openspec/changes/record-rating) */
		_rate: function (a) {
			var that = this, rec = this._rec;
			if (!rec || rec.lifecycle !== "Active") { return; }
			Live.ratings(Live.domainOfRepo(a.repo), [a.id]).then(function (by) {
				rec.rating = by[a.id] || null;
				if (rec.rating && that._rec === rec) { that.viewModel().setProperty("/go", Object.assign({}, that.viewModel().getProperty("/go"), that._score(rec))); }
			});
		},
		_score: function (rec) {
			var r = rec.rating, n = ((this._g.repos[this._repo].details || {})[rec.id] || { sourceRows: [] }).sourceRows.length;
			return { rated: !!r, scoreTip: this.text("go.scoreTip", [r ? r.stars : "—", rec.prob === null ? "—" : rec.prob.toFixed(3), n]),
				scoreSub: r ? this.text("go.scoreSub", [r.stars, n]) : this.text("go.matchNote", [n]) };
		},
		_show: function () {
			var that = this, vm = this.viewModel(), rd = this._g.repos[this._repo], rec = rd && rd.rows.filter(function (r) { return r.id === that._id; })[0];
			// a record the API did not answer for (gone, or not readable) shows as not found, never a half-built page
			if (rec && !(rd.details || {})[rec.id]) { rec = null; }
			if (!rec) { this._rec = null; vm.setProperty("/go", { missing: true, rec: { id: this._id, name: this.text("go.notFound") }, basic: [], basicMore: [], contact: [], address: [], typeFields: [],
				sources: [], prov: [], rel: [], history: [], requests: [], dq: [], facet1: [], facet2: [] }); return; }
			var d = rd.details[rec.id], P = {}, seg = ((this._model() || {}).segments || []).filter(function (s) { return s.key === rec.segment; })[0], repo = (this.data().getProperty("/repos") || {})[this._repo],
				K = Kinds.get(this._repo), cust = K.key === "customer";
			d.prov.forEach(function (p) { P[p.col] = p; });
			// The record's fields are the attributes of its repository's model (ADR-0028), in the model's order and with its
			// labels; a repository without a model shows the attributes the record carries
			var attrs = MA.of(this.getOwnerComponent().getModel("rules").getProperty("/models"), this._repo, this._ar(), d.prov.map(function (p) { return p.col; })),
				names = attrs.map(function (a) { return a.name; }),
				GR = { basic: names, contact: [], address: [], type: [], basicMore: [] },
				LTRK = attrs.filter(MA.ltr).map(function (a) { return a.name; }).concat(K.record.ltr || []);
			this._attrLabel = {}; this._attrOrder = names;
			attrs.forEach(function (a) { that._attrLabel[a.name] = a.label; });
			this._K = { record: { ltr: LTRK } };
			this._d = d; this._rec = rec; this._P = P;
			// Sensitive values (ADR-0022): unmasked for people with access to this repository; restricted ones revealed one at a time
			var me = this.getOwnerComponent().getModel("templates").getProperty("/me"),
				access = Sens.hasAccess(this.getOwnerComponent().getModel("users").getData(), this._repo, me),
				shown = (this._revealed && this._revealed.rec === rec.id) ? this._revealed.cols : [];
			this._revealed = { rec: rec.id, cols: shown };
			var sv = function (k, v) { return Sens.view(k, v, access, shown.indexOf(k) > -1); }, mv = function (k, v) { return sv(k, v).text; };
			// The same rule for every place a value appears on the page: survivorship, source values, history, lineage
			var dm = this._dm = { prov: d.prov.map(function (p) { return Object.assign({}, p, { value: mv(p.col, p.value) }); }),
				sourceRows: d.sourceRows.map(function (s) { var o = {}; Object.keys(s.values || {}).forEach(function (k) { o[k] = mv(k, s.values[k]); }); return Object.assign({}, s, { values: o }); }),
				history: d.history || [], masterId: rec.id };
			// Required attributes always show (an empty one as missing); an empty optional one moves under "Show more"
			var REQ = attrs.filter(function (a) { return a.required; }).map(function (a) { return a.name; })
				.concat((K.record.required || []).filter(function (k) { return names.indexOf(k) > -1; })), has = function (k) { return !!(P[k] && P[k].value); }, spare = [];
			var field = function (k) {
				var p = P[k], miss = REQ.indexOf(k) > -1 && !has(k), s = sv(k, p && p.value);
				return { col: k, label: that._col(k), value: miss ? "" : s.masked ? s.text : that._display(k, p && p.value), dir: LTRK.indexOf(k) > -1 || s.masked ? "LTR" : "Inherit", missing: miss,
					masked: !!s.masked, canReveal: !!s.canReveal, clsText: s.cls ? that.text("sens.cls." + s.cls) : "",
					required: REQ.indexOf(k) > -1, provText: p && p.value ? that.text("go.prov", [that._srcName(p.source), that._ruleText(p.rule)]) : "" };
			};
			var g = function (keys) {
				keys.forEach(function (k) { if (!has(k) && REQ.indexOf(k) < 0) { spare.push(k); } });
				return keys.filter(function (k) { return has(k) || REQ.indexOf(k) > -1; }).map(field);
			};
			var missing = REQ.filter(function (k) { return !has(k); });
			// An open change request on this record, from the change request API (requests in the caller's domains)
			var openCr = (this.getOwnerComponent().getModel("requests").getProperty("/requests") || []).filter(function (r) { return r.record === rec.id && Req.isOpen(r); })[0];
			this._openCr = openCr;
			var heads = attrs.filter(function (a) { return a.type !== "name" && ["name", "title"].indexOf(a.name) < 0 && has(a.name); }).slice(0, 3)
				.map(function (a) { var s0 = sv(a.name, P[a.name].value); return { label: a.label, value: s0.masked ? s0.text : that._display(a.name, P[a.name].value), dir: MA.ltr(a) || s0.masked ? "LTR" : "Inherit" }; });
			var st = openCr ? ["Information", "go.banner.openCrLive"] : { unchanged: null, openCr: ["Information", "go.banner.openCr"], review: ["Warning", "go.banner.review"] }[rec.status];
			var score = this._score(rec);
			vm.setProperty("/go", {
				rated: score.rated, scoreTip: score.scoreTip, scoreSub: score.scoreSub,
				rec: Object.assign({}, rec, { name: cust || this._ar() ? rec.name : (rec.nameEn || rec.name) }), repoName: repo ? repo.name : this._repo,
				icon: rec.image || K.icon, color: K.color,
				segIcon: K.icon, hasImage: !!rec.image, imgBanner: this._imgBanner(rec.id), hasLineage: d.sourceRows.length > 0 || d.history.length > 0 || !!rec.mergedInto,
				snapped: heads.map(function (h) { return h.value; }).join(" · "),
				facet1: heads,
				facet2: [{ label: this.text("go.f.sources"), value: rec.sources.map(this._srcName, this).join(" · ") },
					{ label: this.text("go.f.since"), value: rec.since, dir: "LTR" }, { label: this.text("go.f.changed"), value: rec.changed + " ·", dir: "Inherit", person: rec.changedBy }],
				qualityText: typeof rec.quality === "number" ? rec.quality.toFixed(1) : "—", qualityState: typeof rec.quality === "number" ? Sem.quality(rec.quality) : "None",
				probPct: rec.prob === null ? null : Math.round(rec.prob * 100), probText: rec.prob === null ? "—" : rec.prob.toFixed(3), matchNote: this.text("go.matchNote", [d.sourceRows.length]),
				banner: st ? this.text(st[1], openCr ? [openCr.id, this.text("cr.st." + openCr.status)] : d.review ? [d.review.pair, d.review.prob.toFixed(2)] : [d.requests[0] ? d.requests[0].id : ""]) : "",
				bannerType: openCr && ["conflict", "failed"].indexOf(openCr.status) > -1 ? "Warning" : st ? st[0] : "None",
				maskText: !access && Object.keys(P).some(function (k) { return Sens.of(k) && P[k].value; }) ? this.text("sens.record", [repo ? repo.name : this._repo, repo && repo.owners[0] ? this.personLabel(repo.owners[0].name) : ""]) : "",
				// merged into another golden record (openspec/changes/merged-golden-records): says so, with the way to it
				mergedText: rec.mergedInto ? this.text("go.mergedInto", [rec.mergedInto]) : "", mergedLink: rec.mergedInto ? this.text("go.a.openMerged", [rec.mergedInto]) : "",
				missingText: missing.length ? this.text("go.missing", [missing.length, missing.map(this._col, this).join("، ")]) : "", bannerLink: st ? this.text(rec.status === "review" ? "go.a.matchDetection" : "go.a.openRequest") : "",
				basic: g(GR.basic), contact: g(GR.contact), address: g(GR.address), typeFields: g(GR.type), typeTitle: this.text("go.ss.more"),
				sources: dm.sourceRows.map(function (s, i) {
					return { name: that._srcName(s.source), table: s.table, key: s.key, vName: s.values.name || s.values.title, vPhones: [s.values.mobile_1, s.values.mobile_2].filter(Boolean).join(" · "),
						pct: s.prob === null ? null : Math.round(s.prob * 100), probText: s.prob === null ? "—" : s.prob.toFixed(2), probState: s.prob === null ? "None" : s.prob >= 0.95 ? "Success" : "Warning",
						role: that.text(i === 0 ? "go.firstSource" : "go.matched"), synced: s.synced };
				}),
				sourcesTitle: this.text("go.sourcesTitle", [d.sourceRows.length]),
				provAll: dm.prov, provQ: "",
				rel: d.relationships.map(function (r) { return { type: r.type, typeText: that.text("go.rel." + r.type), target: r.target, targetName: r.targetName, since: r.since }; }),
				relTitle: this.text("go.relTitle", [d.relationships.length]),
				// one row per change to a field (the record's creation is not a change): what kind (added, changed, removed), the
				// value before and after, where the change was made (the system, or a change request and its number) and why
				history: d.history.filter(function (h) { return h.col !== "*"; }).map(function (h) {
					var had = h.old !== null && h.old !== undefined && h.old !== "",
						has = h.new !== null && h.new !== undefined && h.new !== "",
						// a merge is its own kind of line: merged into another golden record, or another merged into this one
						kind = MERGE_KINDS[h.col] || (!had ? "added" : !has ? "removed" : "changed");
					return { at: h.at, label: that._col(h.col),
						kind: kind, kindText: that.text("go.kind." + kind),
						kindState: MERGE_KINDS[h.col] ? "Information" : kind === "removed" ? "Error" : kind === "changed" ? "Warning" : "Success",
						from: had ? mv(h.col, h.old) : "\u2014", to: has ? mv(h.col, h.new) : "\u2014",
						// where the change was made: by the platform (a source sync mastered by the model's rules) or by a change request
						src: that.text(h.cr ? "go.src.request" : "go.src.system"),
						why: MERGE_KINDS[h.col] ? [that.text("go.why.merge"), that._ver(h.version)].filter(Boolean).join(" \u00b7 ")
							: [h.source && !h.cr ? that._srcName(h.source) : "", that._ruleText(h.rule), that._ver(h.version)].filter(Boolean).join(" \u00b7 "),
						cr: h.cr || "\u2014" };
				}),
				requests: d.requests.map(function (r) {
					var st = String(r.status || "").replace(/\s+/g, "").toLowerCase();
					return { id: r.id, whatText: r.what ? that.text("go.changeOf", [that._col(r.what)]) : that.label("go.crType.", r.type), by: r.by, at: r.at,
						stepText: r.step ? that.label("go.step.", r.step) : that.label("go.crs.", st) };
				}),
				requestsTitle: this.text("go.requestsTitle", [d.requests.length]),
				dq: d.dq.map(function (x) {
					return { text: that.label("go.dq.", x.key), desc: that.text(x.ok ? "go.dq.pass" : "go.dq.fail"), icon: x.ok ? "sap-icon://message-success" : "sap-icon://message-warning",
						color: x.ok ? "Positive" : "Critical" };
				}),
				dqTitle: this.text("go.dqTitle", [d.dq.filter(function (x) { return x.ok; }).length, d.dq.length]),
				linNote: this.text("go.linNote")
			});
			// "Show more": the extra attributes of the group, then the empty optional ones of every group
			var more = (GR.basicMore || []).filter(function (k) { return has(k) || REQ.indexOf(k) > -1; }).map(field);
			(GR.basicMore || []).forEach(function (k) { if (!has(k) && REQ.indexOf(k) < 0 && spare.indexOf(k) < 0) { spare.push(k); } });
			vm.setProperty("/go/basicMore", more.concat(spare.map(field)));
			this._provRows();
			this._journey(rec, d);
		},
		/* The record's journey and column lineage, from the record answer and the repository's flows
		   (openspec/changes/customer-journey-lineage); values as shown on the rest of the page (masked without access) */
		_journey: function (rec, d) {
			var that = this, vm = this.viewModel(), dm = this._dm || d, lin = this.byId("goLineage");
			vm.setProperty("/go/journey", Journey.events(rec, d, { text: this.text.bind(this), srcName: this._srcName.bind(this), col: this._col.bind(this),
				crStatus: function (st) { return that.label("go.crs.", String(st || "").replace(/\s+/g, "").toLowerCase()); } }));
			// a record merged away (or whose records moved on) keeps its journey; its source records now live elsewhere
			var moved = d.history.filter(function (h) { return h.col === "records_moved_to"; })[0];
			vm.setProperty("/go/linGone", !d.sourceRows.length);
			vm.setProperty("/go/linGoneTo", rec.mergedInto || "");
			vm.setProperty("/go/linGoneText", rec.mergedInto ? this.text("go.lin.mergedAway", [rec.mergedInto])
				: moved ? this.text("go.lin.movedAway", [moved.new]) : this.text("go.lin.noSources"));
			if (!d.sourceRows.length) { return; }
			var L = Journey.lineage(Live.domainOfRepo(this._repo), dm, this.data().getProperty("/repos/" + this._repo + "/flows"),
				this._attrOrder && this._attrOrder.length ? this._attrOrder : dm.prov.map(function (p) { return p.col; }), this._srcName.bind(this), rec.ruleVersion);
			lin.setNodes(L.nodes); lin.setEdges(L.edges); lin.setTexts(Lin.texts(this));
			lin.setValues(Journey.values(dm));
			lin.setUpLevels(3); lin.setDownLevels(0);
			lin.setSelected(L.first ? { node: L.home, col: L.first } : null);
			lin.resetView();
			// the tables linked to its source tables (Associations) join once read
			var id = rec.id;
			Links.read().then(function (all) {
				var W = that._rec && that._rec.id === id ? Links.add(L, all, that._srcName.bind(that)) : L;
				if (W.nodes.length > L.nodes.length) { lin.setNodes(W.nodes); lin.setEdges(W.edges); lin.resetView(); }
			});
		},
		_provRows: function () {
			var that = this, vm = this.viewModel(), q = (vm.getProperty("/go/provQ") || "").toLowerCase(), all = vm.getProperty("/go/provAll") || [];
			var rows = all.map(function (p) {
				return { col: p.col, label: that._col(p.col), value: that._display(p.col, p.value), dir: (that._K ? that._K.record.ltr : LTR).indexOf(p.col) > -1 ? "LTR" : "Inherit",
					srcText: that._srcName(p.source), ruleText: that._ruleText(p.rule), candidates: String(p.candidates), verText: (/^\d+$/.test(String(p.version)) ? "v" + p.version : p.version) + (p.at ? " · " + p.at : ""), locked: !!p.locked };
			}).filter(function (r) { return !q || (r.label + " " + r.col + " " + r.value).toLowerCase().indexOf(q) > -1; });
			// only the attributes of the repository's model, in the model's order (system and source-only columns stay out)
			var order = this._attrOrder || [];
			if (order.length) {
				rows = rows.filter(function (r) { return order.indexOf(r.col) > -1; }).sort(function (a, b) { return order.indexOf(a.col) - order.indexOf(b.col); });
			}
			vm.setProperty("/go/prov", rows);
			vm.setProperty("/go/provTitle", this.text("go.provTitle", [rows.length]));
		},
		onProvSearch: function () { this._provRows(); },

		/* Where a value came from: every source value of the column, which one won and why. */
		onProv: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("view").getObject(), k = o.col, p = this._P[k], that = this;
			if (!p) { return; }
			var items = (this._dm || this._d).sourceRows.map(function (s) {
				var v = s.values[k], win = s.source === p.source;
				return new StandardListItem({ title: that._srcName(s.source), description: v || "—", info: win ? that.text("go.won") : "", infoState: "Success",
					icon: win ? "sap-icon://accept" : "" });
			});
			var oPop = new Popover({ title: this._col(k), placement: "Auto", contentWidth: "20rem",
				content: [new VBox({ items: [
					new Text({ text: this.text("go.provLong", [this._srcName(p.source), this._ruleText(p.rule), this._ver(p.version), p.at]) }).addStyleClass("sapUiSmallMargin"),
					new List({ items: items, showSeparators: "Inner" })] })],
				afterClose: function () { oPop.destroy(); } });
			this.getView().addDependent(oPop);
			oPop.openBy(oEvent.getSource());
		},

		onBackToList: function () { if (this._host) { this._host.closeRecord(); } else { this.router().navTo("goldenRecords", { repo: this._repo }); } },
		onFull: function () { if (this._host) { this._host.fullRecord(); } },
		onPrev: function () { if (this._host) { this._host.stepRecord(-1); } },
		onNext: function () { if (this._host) { this._host.stepRecord(1); } },
		onLineage: function () {
			var s = this.byId("goLineage").getSelected();
			this.router().navTo("goldenLineage", { repo: this._repo, id: this._id, "?query": s ? { col: s.node + "." + s.col } : {} });
		},
		onLinSelect: function () { /* the control keeps the selection; nothing else depends on it here */ },
		onLinNode: function (oEvent) {
			var n = this.byId("goLineage").getNodes().filter(function (x) { return x.key === oEvent.getParameter("node"); })[0];
			if (n && n.linked) { this.router().navTo("table", { source: n.linked.source, schema: "raw", table: n.linked.domain }); return; }
			if (n && n.gone) {
				if (this._host && this._host._go) { this._host._go(n.gone); } else { this.router().navTo("goldenRecord", { repo: this._repo, id: n.gone }); }
				return;
			}
			MessageToast.show(this.text("go.t.node", [oEvent.getParameter("node")]));
		},
		/* "Request a change" opens the Templates catalog with this record: only templates that change a record show (J3) */
		onRequest: function () { this.router().navTo("catalog", { "?query": { record: this._id } }); },
		/* Record image: a change request on image_url (util/imageRequest.js); the record changes only after approval. */
		_imgBanner: function (id) {
			var p = ImageRequest.pending(id);
			return p ? this.text(p.action === "remove" ? "img.banner.remove" : "img.banner.set", [p.cr, p.at]) : "";
		},
		/* Reveal one restricted value: needs access to the repository and a reason; the reveal is written to the audit log.
		   In the product the API returns the clear value only after recording the reason (ADR-0022 §4). */
		_maskFn: function (col, v) {
			var C = this.getOwnerComponent(), rv = this._revealed && this._rec && this._revealed.rec === this._rec.id ? this._revealed.cols : [];
			return Sens.view(col, v, Sens.hasAccess(C.getModel("users").getData(), this._repo, C.getModel("templates").getProperty("/me")), rv.indexOf(col) > -1).text;
		},
		onReveal: function (oEvent) {
			var that = this, col = oEvent.getSource().getBindingContext("view").getProperty("col"), label = this._col(col),
				ta = new TextArea({ width: "100%", rows: 3, growing: true, liveChange: function () { ok.setEnabled(!!ta.getValue().trim()); } }),
				ok = new Button({ text: this.text("sens.reveal"), type: "Emphasized", enabled: false, press: function () {
					var why = ta.getValue().trim(); dlg.close();
					that._revealed.cols.push(col);
					Audit.log(that, { area: "data", action: "read", type: "record", object: that._rec.id + " · " + label,
						en: "Revealed " + label + " (restricted). Reason: " + why, ar: "كشف " + label + " (مقيّد). السبب: " + why, ref: { route: "goldenRecord", args: { repo: that._repo, id: that._rec.id } } });
					that._show(); MessageToast.show(that.text("sens.t.revealed", [label]));
				} }),
				dlg = new Dialog({ title: this.text("sens.revealTitle", [label]), contentWidth: "26rem",
					content: [new VBox({ renderType: "Bare", items: [new Text({ text: this.text("sens.revealHint") }),
						new Label({ text: this.text("sens.reason"), required: true, labelFor: ta.getId() }).addStyleClass("sapUiSmallMarginTop"), ta] }).addStyleClass("sapUiSmallMargin")],
					beginButton: ok, endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg); dlg.open();
		},
		onShowProv: function (oEvent) { this.viewModel().setProperty("/goShowProv", oEvent.getParameter("pressed")); },
		onRating: function (oEvent) { if (this._rec && this._rec.rating) { Rating.open(this, this._rec.rating, oEvent.getSource()); } },
		onImage: function () {
			var that = this, go = this.viewModel().getProperty("/go");
			ImageRequest.open({ ctrl: this, id: go.rec.id, name: go.rec.name, current: go.rec.image || "", icon: go.segIcon,
				onDone: function (r) {
					that.viewModel().setProperty("/go/imgBanner", that._imgBanner(go.rec.id));
					MessageToast.show(that.text("img.t.sent", [r.cr]));
				} });
		},
		onBanner: function () {
			if (this._openCr) { this.router().navTo("request", { id: this._openCr.id }); return; }
			if (this._rec.status === "review") { this.onMatchDetection(); return; }
			// The open change request on this record, or the queue when the sample has no request for it
			var id = (this._d.requests[0] || {}).id, R = this.getOwnerComponent().getModel("requests").getProperty("/requests") || [];
			if (id && R.some(function (r) { return r.id === id; })) { this.router().navTo("request", { id: id }); } else { this.router().navTo("openRequests"); }
		},
		onJourney: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("view").getProperty("target");
			if (!id) { return; }
			if (this._host && this._host._go) { this._host._go(id); } else { this.router().navTo("goldenRecord", { repo: this._repo, id: id }); }
		},
		onMerged: function () {
			var id = this._rec && this._rec.mergedInto;
			if (!id) { return; }
			if (this._host && this._host._go) { this._host._go(id); } else { this.router().navTo("goldenRecord", { repo: this._repo, id: id }); }
		},
		onMatchDetection: function () { this.router().navTo("matches"); },
		onRelBuilder: function () { this.router().navTo("page", { key: "relationshipBuilder" }); },
		onRules: function () { this.router().navTo("models", { model: this._repo }); },
		onShare: function () {
			try { navigator.clipboard.writeText(window.location.href).catch(function () { /* clipboard blocked */ }); } catch (e) { /* clipboard blocked */ }
			MessageToast.show(this.text("gr.t.share"));
		}
	}));
});
