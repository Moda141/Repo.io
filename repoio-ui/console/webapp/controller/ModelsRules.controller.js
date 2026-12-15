sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/audit",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/Label",
	"sap/m/Select",
	"sap/m/Input",
	"sap/m/Text",
	"sap/m/TextArea",
	"sap/m/MultiComboBox",
	"sap/m/MessageStrip",
	"sap/m/StepInput",
	"sap/m/CheckBox",
	"sap/m/Switch",
	"sap/ui/core/Item",
	"sap/ui/core/ListItem",
	"sap/ui/layout/form/SimpleForm",
	"repoio/console/util/semantic",
	"repoio/console/util/optimise",
	"sap/ui/core/Fragment",
	"sap/m/List",
	"sap/m/StandardListItem"
], function (BaseController, Audit, MessageToast, MessageBox, Dialog, Button, Label, Select, Input, Text, TextArea, MultiComboBox, MessageStrip,
	StepInput, CheckBox, Switch, Item, ListItem, SimpleForm, Sem, Opt, Fragment, List, StandardListItem) {
	"use strict";

	var DEFAULT_LEVELS = { jw: [0.95, 0.9], lev: [1, 2] },
		DOMAIN_ICON = { customers: "sap-icon://customer", vendors: "sap-icon://supplier", products: "sap-icon://course-book", authors: "sap-icon://user-edit",
			employees: "sap-icon://employee", stores: "sap-icon://retail-store" },
		FIRST_TOKEN = ["name_first_token", "title_first_token"],
		KEY_COLS = ["customer_id", "partner_id", "school_id", "product_id", "vendor_id", "author_id"],
		SEG_ICONS = ["sap-icon://group", "sap-icon://education", "sap-icon://retail-store", "sap-icon://call", "sap-icon://family-care", "sap-icon://heart"],
		LRM = "‎";

	/* J5: Models & rules. One match model per repository: shared Splink comparisons, blocking and training; segments (customer
	   types) with their own thresholds; consolidation into golden records; the change request check; survivorship. The page
	   edits a working copy and previews the effect; "Submit for approval" hands the changed models to the rules API as new
	   versions. Nothing here runs the rules. */
	return BaseController.extend("repoio.console.controller.ModelsRules", {
		onInit: function () {
			var self = this; // the signed-in user owns a new draft
			sap.ui.require(["repoio/console/util/directory"], function (Directory) { Directory.me().then(function (u) { self._me = u; }); });
			this.viewModel().setProperty("/mr", { tab: "match", q: "", dirtyCount: 0 });
			this.router().getRoute("models").attachPatternMatched(this._onMatched, this);
		},

		_onMatched: function (oEvent) {
			var that = this, sKey = (oEvent.getParameter("arguments") || {}).model, oM = this.getOwnerComponent().getModel("rules"), oD = this.data();
			Promise.all([oM.dataLoaded(), oD.dataLoaded ? oD.dataLoaded() : null]).then(function () {
				that._src = oM.getData();
				if (!that._w) { that._reset(); }
				var ok = that._w.models.some(function (m) { return m.key === sKey; });
				if (!that._w.models.length) { return; }
				that._sel = ok ? sKey : that._sel || that._w.models[0].key;
				that._refresh();
			});
		},

		/* ---------- working copy ---------- */
		_reset: function () {
			this._w = { models: JSON.parse(JSON.stringify(this._src.models)) };
			// A saved draft still waits for "Submit": it counts as changed
			this._w.models.forEach(function (m) { if (m.apiStatus === "draft") { m.dirty = true; } });
			if (this._sel && !this._w.models.some(function (m) { return m.key === this._sel; }.bind(this))) { this._sel = this._w.models[0].key; }
		},
		_ar: function () { return this.lang() === "ar"; },
		_t: function (o) { return o ? (this._ar() ? o.ar || o.en : o.en || o.ar) : ""; },
		_and: function () { return this._ar() ? "، " : ", "; },
		_n: function (v) { return Number(v).toFixed(2); },
		_int: function (v) { return Math.round(v).toLocaleString("en-US"); },
		/* Fields are the columns of the model's repository (its staged table, including the columns the standardise step derives). */
		_cols: function (m) { return (m && this._src.repoColumns[m.repo]) || []; },
		_field: function (k, m) {
			var c = this._cols(m || this._model()).filter(function (x) { return x.col === k; })[0];
			return c || { en: k, ar: k, col: k, kind: "text" };
		},
		_colText: function (c) { return this._t(c) + (c.derived ? " · " + this.text("mr.f.derived") : ""); },
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return d ? this.domainName(d) : id;
		},
		_repo: function (id) { return (this.data().getProperty("/repos") || {})[id]; },
		_repoText: function (id) { var r = this._repo(id); return r ? r.name : id; },
		_srcName: function (id) { var s = (this.data().getProperty("/sources") || {})[id]; return s ? s.name : id; },
		_model: function () { var k = this._sel; return this._w.models.filter(function (m) { return m.key === k; })[0]; },
		_active: function (m) { return this._src.models.filter(function (x) { return x.key === m.key; })[0]; },
		/* A segment's own threshold, or the model's. k: autoMerge | review (consolidation) | request (change request stop). */
		_eff: function (m, s, k) {
			if (s && s.own && s.own[k] !== undefined && s.own[k] !== null) { return s.own[k]; }
			return k === "request" ? m.requestCheck.stop : m.consolidation[k];
		},
		_seg: function (m, k) { return (m.segments || []).filter(function (s) { return s.key === k; })[0]; },

		_refresh: function () {
			var that = this, vm = this.viewModel(), q = (vm.getProperty("/mr/q") || "").trim().toLowerCase();
			vm.setProperty("/mr/models", this._w.models.filter(function (m) {
				return !q || [m.en, m.ar, m.repo, m.domain].concat((m.segments || []).map(function (s) { return s.en + " " + s.ar; })).join(" ").toLowerCase().indexOf(q) > -1;
			}).map(function (m) {
				return { key: m.key, text: that._t(m), icon: m.icon || DOMAIN_ICON[m.domain] || "sap-icon://database",
					sub: that._domainText(m.domain) + " · " + (Object.keys((m.match || {}).segments || {}).length
						? that.text("mr.segN", [Object.keys(m.match.segments).length]) : that.text("mr.seg.byNone")),
					info: m.dirty ? that.text("mr.st.changed") : m.pending ? that.text("mr.st.pending") : that.text("mr.st." + m.status, [m.version]),
					infoState: m.dirty || m.pending ? "Warning" : m.status === "active" ? "Success" : "None", selected: m.key === that._sel };
			}));
this._show();
			this._attrs();
			var n = this._w.models.filter(function (m) { return m.dirty; }).length;
			vm.setProperty("/mr/dirtyCount", n);
			vm.setProperty("/mr/dirtyText", this.text("mr.dirtyText", [n]));
		},

		_show: function () {
			var that = this, m = this._model(), vm = this.viewModel();
			if (!m) { vm.setProperty("/mr/m", null); return; }
			var next = m.status === "active" ? Number(m.version) + 1 : m.version;
			m.text = this._t(m);
			m.desc = this._ar() ? m.descAr || m.descEn : m.descEn || m.descAr;
			m.meta = this.text("mr.meta", [this._domainText(m.domain), this._repoText(m.repo)]);
			m.metaChanged = this.text("mr.metaChanged", [m.changed]);
			m.statusText = m.dirty ? this.text("mr.st.changedLong", [next]) : m.pending ? this.text("mr.st.pendingLong", [next, m.status === "active" ? m.version : "—"])
				: this.text("mr.st." + m.status + "Long", [m.version]);
			m.statusState = m.dirty || m.pending ? "Warning" : m.status === "active" ? "Success" : "Information";
			m.statusIcon = m.dirty ? "sap-icon://edit" : m.pending ? "sap-icon://pending" : m.status === "active" ? "sap-icon://accept" : "sap-icon://document";
			m.canDelete = m.status === "draft";
			m.useConsolidate = this.text("mr.use.consolidate", [this._repoText(m.repo)]);
			m.useRequest = this.text("mr.use.request");
			m.useSurvive = this.text("mr.use.survive");
			this._showMatch(m);
			this._showRules(m);
			this._showSegments(m);
			this._showConsolidation(m);
			this._showRequest(m);
			this._showSurvivorship(m);
			vm.setProperty("/mr/m", m);
			this._samples();
		},

		/* ---------- match rules (openspec/changes/match-rules-in-model) ----------
		   The repository's owners choose how its records match: a role and a comparison per attribute, a segment's own
		   roles, the separator of an overlap, and the stopwords of a similar-text attribute. The server checks them at
		   publish and the stream turns them into Splink settings; this screen only edits and shows the cost. */
		_showRules: function (m) {
			var that = this, vm = this.viewModel(), mt = m.match || (m.match = {}), attrs = m.attributes || [], segs = mt.segments || {},
				prev = vm.getProperty("/mr/rr") || {};
			if (this._rrModel !== m.key) { this._rrScope = ""; this._rrModel = m.key; prev = {}; this._rmLoad(m); this._trLoad(m); }
			if (this._rrScope && !segs[this._rrScope]) { this._rrScope = ""; }
			var scope = this._rrScope, own = scope ? (segs[scope] || {}).roles : null, roles = own && Object.keys(own).length ? own : mt.roles || {};
			vm.setProperty("/mr/rr", {
				segBy: mt.segmentBy || "", scope: scope,
				segByItems: [{ key: "", text: this.text("mr.rr.segNone") }].concat(attrs.filter(function (a) { return a.type === "code" || a.type === "text"; })
					.map(function (a) { return { key: a.name, text: that._attrLabel(a) }; })),
				scopes: [{ key: "", text: this.text("mr.rr.scopeModel") }].concat(Object.keys(segs).sort().map(function (v) { return { key: v, text: v }; })),
				scopeHint: !scope ? this.text("mr.rr.hintModel") : own && Object.keys(own).length ? this.text("mr.rr.hintSeg", [scope]) : this.text("mr.rr.hintInherit", [scope]),
				roleItems: ["identifier", "similar", "agree", "evidence", "none"].map(function (k) { return { key: k, text: that.text("mr.rr.r." + k) }; }),
				compareItems: ["exact", "overlap", "similar"].map(function (k) { return { key: k, text: that.text("mr.rr.c." + k) }; }),
				rows: attrs.map(function (a) {
					var r = roles[a.name] || {}, role = r.role || "none";
					return { attr: a.name, label: that._attrLabel(a), tech: a.name + " · " + that.text("p.mr.type." + a.type), role: role,
						compare: r.compare || "exact", separator: r.separator || "", canCompare: role === "agree" || role === "evidence" };
				}),
				stop: attrs.filter(function (a) { return that._rrSimilar(mt, a.name); }).map(function (a) {
					var w = (mt.stopwords || {})[a.name] || [];
					return { attr: a.name, label: that._attrLabel(a), wordsText: w.length ? w.join(that._ar() ? "، " : ", ") : that.text("mr.rr.stopNone") };
				}),
				blocks: prev.blocks || [], costTitle: prev.costTitle || "", costNote: prev.costNote || "",
				hasRoles: Object.keys(mt.roles || {}).length > 0,
				// the Segments tab lists the rules' segments; a segment without roles of its own uses the model's
				segCount: Object.keys(segs).length, segTitle: this.text("mr.rr.segTitle", [Object.keys(segs).length]),
				segRows: Object.keys(segs).sort().map(function (v) {
					var r = (segs[v] || {}).roles || {}, n = Object.keys(r).length;
					return { key: v, text: v, rolesText: n ? that.text("mr.rr.segOwn", [n]) : that.text("mr.rr.segInherit") };
				})
			});
		},
		/* ---------- re-match (openspec/changes/rematch-with-model) ----------
		   A preview masters every staged record of the domain with this version's rules into shadow tables; the owner
		   reads the counts and applies it once the version is published. The stream does the work; this polls its run. */
		_live: function () {
			return new Promise(function (resolve) { sap.ui.require(["repoio/console/util/live"], resolve); });
		},
		_rmLoad: function (m, poll) {
			var that = this;
			clearTimeout(this._rmTimer);
			// a poll updates the run in place; only another model starts from nothing (no flicker while a run progresses)
			if (!poll) { this._rmShow(null); }
			if (!m || !m.apiId) { return; }
			var key = m.key;
			this._live().then(function (Live) { return Live.rematch(m.apiId); }).then(function (run) {
				if (that._sel === key) { that._rmShow(run); }
			}, function () { /* no run to show */ });
		},
		_rmShow: function (run) {
			var that = this, vm = this.viewModel(), m = this._model() || {}, st = run ? run.status : "",
				busy = ["queued", "running", "cancel_requested", "apply_requested", "applying"].indexOf(st) > -1,
				hasRoles = Object.keys((m.match || {}).roles || {}).length > 0, sm = (run && run.summary) || {},
				row = function (x, label) {
					return { label: label, records: that._int(x.records), before: that._int(x.before), after: that._int(x.after),
						join: that._int(x.join), leave: that._int(x.leave), retire: x.retire === undefined ? "" : that._int(x.retire),
						review: x.review === undefined ? "" : that._int(x.review), moveState: x.move ? "Warning" : "None" };
				};
			vm.setProperty("/mr/rm", {
				has: !!run, busy: busy, status: st,
				statusText: run ? this.text("mr.rm.st." + st, [run.modelName + " v" + run.modelVersion]) : this.text("mr.rm.none"),
				statusType: st === "failed" ? "Error" : st === "done" ? (run.canApply ? "Success" : "Warning") : st === "applied" ? "Success" : "Information",
				percent: run && run.totalRecords ? Math.round(100 * run.doneRecords / run.totalRecords) : 0,
				progressText: run && run.totalRecords ? this._int(run.doneRecords) + " / " + this._int(run.totalRecords) : "",
				showProgress: st === "running" || st === "queued",
				error: (run && run.error) || "",
				canStart: !!m.apiId && hasRoles && !busy, canCancel: st === "queued" || st === "running",
				canApply: !!(run && run.canApply), applyNote: st === "done" && !run.canApply ? this.text("mr.rm.publishFirst") : "",
				rows: sm.total ? [row(sm.total, this.text("mr.rm.total"))].concat((sm.segments || []).map(function (x) { return row(x, x.segment || that.text("mr.rm.noSeg")); })) : [],
				moves: ((sm.samples || {}).move || []).map(function (x) {
					return { key: x.sourceKey, from: x.from || that.text("mr.rm.unlinked"), to: x.to || that.text("mr.rm.newGolden") };
				}),
				retireText: ((sm.samples || {}).retire || []).length ? this.text("mr.rm.retired", [sm.samples.retire.join(", ")]) : "",
				when: run && run.finishedAt ? this.text("mr.rm.when", [this._int(sm.seconds || 0), run.requestedBy]) : "",
				runId: run ? run.id : null, summary: sm
			});
			clearTimeout(this._rmTimer);
			if (busy) { this._rmTimer = setTimeout(function () { that._rmLoad(that._model(), true); }, 10000); }
		},
		onRmStart: function () {
			var that = this;
			this._rrSaved().then(function (m) {
				return that._live().then(function (Live) { return Live.rematchStart(m.apiId); });
			}).then(function (run) { that._rmShow(run); MessageToast.show(that.text("mr.rm.started")); },
				function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		onRmRefresh: function () { this._rmLoad(this._model()); },
		onRmCancel: function () {
			var that = this, id = this.viewModel().getProperty("/mr/rm/runId");
			this._live().then(function (Live) { return Live.rematchCancel(id); }).then(function (run) { that._rmShow(run); },
				function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		onRmApply: function () {
			var that = this, rm = this.viewModel().getProperty("/mr/rm"), t = (rm.summary || {}).total || {};
			MessageBox.confirm(this.text("mr.rm.applyConfirm", [this._int(t.move || 0), this._int(t.retire || 0), this._int(t.after || 0)]), {
				title: this.text("mr.rm.apply"), emphasizedAction: MessageBox.Action.OK, onClose: function (x) {
					if (x !== MessageBox.Action.OK) { return; }
					that._live().then(function (Live) { return Live.rematchApply(rm.runId); }).then(function (run) { that._rmShow(run); },
						function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
				} });
		},
		/* ---------- training (openspec/changes/match-training) ----------
		   The stream learns the draft's weights from its data and measures them on the stewards' decisions. */
		_trLoad: function (m) {
			var that = this;
			clearTimeout(this._trTimer);
			this._trShow(null);
			if (!m || !m.apiId) { return; }
			var key = m.key;
			this._live().then(function (Live) { return Live.training(m.apiId); }).then(function (t) {
				if (that._sel === key) { that._trShow(t); }
			}, function () { /* no training to show */ });
		},
		_trLevel: function (label) {
			var l = String(label || "");
			if (/^Exact match/i.test(l)) { return this.text("mr.tr.lv.exact"); }
			if (/share a value/i.test(l)) { return this.text("mr.tr.lv.share"); }
			if (/contains the other/i.test(l)) { return this.text("mr.tr.lv.contains"); }
			var jw = /Jaro-Winkler.*>=\s*([0-9.]+)/i.exec(l);
			if (jw) { return this.text("mr.tr.lv.similar", [jw[1]]); }
			if (/All other/i.test(l)) { return this.text("mr.tr.lv.else"); }
			return l;
		},
		_trShow: function (t) {
			var that = this, vm = this.viewModel(), m = this._model() || {}, st = t ? t.status : "", busy = st === "queued" || st === "running",
				res = (t && t.result) || {}, w = res.weights || {}, q = res.quality || {}, labels = {},
				num = function (x, d) { return x === null || x === undefined ? "—" : Number(x).toFixed(d); },
				pct = function (x) { return x === null || x === undefined ? that.text("mr.tr.na") : (100 * x).toFixed(1) + "%"; };
			(m.attributes || []).forEach(function (a) { labels[a.name] = that._attrLabel(a); });
			var attrOf = function (col) {
				if (col === "blk_phones") { return that.text("mr.rr.phones"); }
				var a = col.replace(/^(nm_|ov_)/, "");
				return labels[a] || a;
			};
			this._trWeights = st === "done" && res.saved !== false ? w : null; // the Splink settings preview shows them
			var levels = [];
			Object.keys(w.comparisons || {}).forEach(function (col) {
				(w.comparisons[col] || []).forEach(function (lv, i) {
					levels.push({ attr: i === 0 ? attrOf(col) : "", label: that._trLevel(lv.label), weight: num(lv.weight, 2),
						state: lv.weight > 0 ? "Success" : lv.weight < 0 ? "Error" : "None", m: num(lv.m, 4), u: num(lv.u, 5) });
				});
			});
			vm.setProperty("/mr/tr", {
				has: !!t, busy: busy,
				canStart: !!m.apiId && !busy && Object.keys((m.match || {}).roles || {}).length > 0 && (m.apiStatus === "draft" || !!m.dirty),
				statusText: !t ? this.text(m.apiStatus === "draft" || m.dirty ? "mr.tr.none" : "mr.tr.needDraft")
					: this.text("mr.tr.st." + st, [this._int(t.records || 0), this._int(res.seconds || 0), t.requestedBy]),
				statusType: st === "failed" ? "Error" : st === "done" ? "Success" : "Information",
				error: (t && t.error) || "",
				quality: q.pairs ? [
					{ label: this.text("mr.tr.atAuto", [q.autoMerge.threshold]), p: pct(q.autoMerge.precision), r: pct(q.autoMerge.recall) },
					{ label: this.text("mr.tr.atReview", [q.review.threshold]), p: pct(q.review.precision), r: pct(q.review.recall) }] : [],
				qualityNote: q.pairs ? this.text("mr.tr.measured", [this._int(q.pairs), this._int(q.confirmed)]) : "",
				// what the stream learned and why: the prior, the obvious-duplicate check, and the notes (kept or skipped parts)
				priorText: st === "done" && w.prior ? this.text("mr.tr.prior", [Number(w.prior).toExponential(2),
					res.typicalMatch === null || res.typicalMatch === undefined ? "\u2014" : (100 * res.typicalMatch).toFixed(1) + "%"]) : "",
				notSaved: st === "done" && res.saved === false ? (res.notes || []).filter(function (n) { return /^not saved/.test(n); }).join(" ") || this.text("mr.tr.notSaved") : "",
				notesText: st === "done" && (res.notes || []).some(function (n) { return !/^not saved/.test(n); })
					? this.text("mr.tr.notes", [(res.notes || []).filter(function (n) { return !/^not saved/.test(n); }).join(" · ")]) : "",
				levels: levels
			});
			if (st === "done" && res.saved === false) { vm.setProperty("/mr/tr/statusText", this.text("mr.tr.st.notSaved", [this._int(t.records || 0), this._int(res.seconds || 0), t.requestedBy])); vm.setProperty("/mr/tr/statusType", "Warning"); }
			if (st === "done" && !q.pairs) { vm.setProperty("/mr/tr/statusText", vm.getProperty("/mr/tr/statusText") + " " + this.text("mr.tr.noDecisions")); }
			clearTimeout(this._trTimer);
			if (busy) { this._trTimer = setTimeout(function () { that._trLoad(that._model()); }, 10000); }
		},
		onTrStart: function () {
			var that = this;
			this._rrSaved().then(function (m) {
				return that._live().then(function (Live) { return Live.trainingStart(m.apiId); });
			}).then(function (t) { that._trShow(t); MessageToast.show(that.text("mr.tr.started")); },
				function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		onTrRefresh: function () { this._trLoad(this._model()); },
		onExit: function () { clearTimeout(this._rmTimer); clearTimeout(this._trTimer); },
		_rrSimilar: function (mt, attr) {
			var is = function (roles) { return ((roles || {})[attr] || {}).role === "similar"; };
			return is(mt.roles) || Object.keys(mt.segments || {}).some(function (v) { return is((mt.segments[v] || {}).roles); });
		},
		/* The roles the edit applies to: the model's, or the segment's own (a segment's first edit starts from the model's) */
		_rrRoles: function () {
			var mt = this._model().match, scope = this._rrScope;
			mt.roles = mt.roles || {};
			if (!scope) { return mt.roles; }
			var seg = mt.segments[scope] = mt.segments[scope] || {};
			if (!seg.roles || !Object.keys(seg.roles).length) { seg.roles = JSON.parse(JSON.stringify(mt.roles)); }
			return seg.roles;
		},
		_rrChanged: function () { this._model().dirty = true; this._refresh(); },
		_rrRow: function (oEvent) { return oEvent.getSource().getBindingContext("view").getObject(); },
		onRrSegBy: function (oEvent) {
			var mt = this._model().match;
			mt.segmentBy = oEvent.getParameter("selectedItem").getKey() || null;
			if (!mt.segmentBy) { mt.segments = {}; this._rrScope = ""; }
			this._rrChanged();
		},
		onRrScope: function (oEvent) { this._rrScope = oEvent.getParameter("item").getKey(); this._refresh(); },
		onRrAddSeg: function () {
			var that = this, mt = this._model().match, oVal = new Input({ width: "100%", placeholder: "Z01" }),
				oDlg = new Dialog({ title: this.text("mr.rr.addSegTitle"), contentWidth: "24rem",
					content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
						new Label({ text: this.text("mr.rr.segValue", [mt.segmentBy]), required: true }), oVal,
						new Text({ text: this.text("mr.rr.segValueHint") }).addStyleClass("repoioUmMuted")] })],
					beginButton: new Button({ text: this.text("mr.rr.addSeg"), type: "Emphasized", press: function () {
						var v = oVal.getValue().trim();
						if (!v || (mt.segments || {})[v]) { oVal.setValueState("Error").setValueStateText(that.text(v ? "mr.rr.segTaken" : "mr.v.required")); return; }
						mt.segments = mt.segments || {};
						mt.segments[v] = { roles: JSON.parse(JSON.stringify(mt.roles || {})) };
						that._rrScope = v;
						oDlg.close();
						that._rrChanged();
					} }),
					endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		/* From the Segments tab: edit a segment's roles in the Match tab */
		onRrEditSeg: function (oEvent) {
			this._rrScope = this._rrRow(oEvent).key;
			this.viewModel().setProperty("/mr/tab", "match");
			this._refresh();
		},
		onRrDelSeg: function (oEvent) {
			var that = this, mt = this._model().match, ctx = oEvent && oEvent.getSource().getBindingContext("view"),
				v = ctx && ctx.getObject().key !== undefined && ctx.getPath().indexOf("/segRows/") > -1 ? ctx.getObject().key : this._rrScope;
			MessageBox.confirm(this.text("mr.rr.delSegConfirm", [v]), { onClose: function (x) {
				if (x !== MessageBox.Action.OK) { return; }
				delete mt.segments[v];
				that._rrScope = "";
				that._rrChanged();
			} });
		},
		onRrRole: function (oEvent) {
			var row = this._rrRow(oEvent), roles = this._rrRoles(), role = oEvent.getParameter("selectedItem").getKey();
			if (role === "none") { delete roles[row.attr]; } else {
				var r = roles[row.attr] || {};
				r.role = role;
				if (role !== "agree" && role !== "evidence") { delete r.compare; delete r.separator; }
				roles[row.attr] = r;
			}
			this._rrChanged();
		},
		onRrCompare: function (oEvent) {
			var row = this._rrRow(oEvent), roles = this._rrRoles(), r = roles[row.attr] || (roles[row.attr] = { role: row.role });
			r.compare = oEvent.getParameter("selectedItem").getKey();
			if (r.compare !== "overlap") { delete r.separator; }
			this._rrChanged();
		},
		onRrSep: function (oEvent) {
			var row = this._rrRow(oEvent), roles = this._rrRoles(), r = roles[row.attr] || (roles[row.attr] = { role: row.role, compare: "overlap" });
			r.separator = oEvent.getParameter("value");
			this._rrChanged();
		},
		/* The rules are read from the saved model, so an edited one is saved as the draft first */
		_rrSaved: function () {
			var that = this, m = this._model();
			if (m.apiId && !m.dirty) { return Promise.resolve(m); }
			return new Promise(function (resolve, reject) {
				sap.ui.require(["repoio/console/util/live"], function (Live) {
					Live.saveModel(m, false).then(function () {
						that._src = that.getOwnerComponent().getModel("rules").getData();
						var fresh = that._src.models.filter(function (x) { return x.key === m.key; })[0];
						if (fresh) {
							var copy = JSON.parse(JSON.stringify(fresh)), i = that._w.models.map(function (x) { return x.key; }).indexOf(m.key);
							copy.dirty = true;
							that._w.models[i] = copy;
							resolve(copy);
						} else { resolve(m); }
					}, reject);
				});
			});
		},
		_rrProfile: function () {
			var that = this;
			this.getView().setBusy(true);
			return this._rrSaved().then(function (m) {
				return new Promise(function (resolve, reject) {
					sap.ui.require(["repoio/console/util/live"], function (Live) { Live.matchProfile(m.apiId).then(resolve, reject); });
				});
			}).then(function (p) { that.getView().setBusy(false); return p; }, function (e) {
				that.getView().setBusy(false);
				MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
				throw e;
			});
		},
		onRrEstimate: function () {
			var that = this;
			this._rrProfile().then(function (p) {
				var attrs = {}, vm = that.viewModel();
				(that._model().attributes || []).forEach(function (a) { attrs[a.name] = that._attrLabel(a); });
				vm.setProperty("/mr/rr/blocks", (p.blocks || []).map(function (b) {
					return { keyText: (b.key === "phones" ? that.text("mr.rr.phones") : attrs[b.key] || b.key) + " · " + that.text("mr.rr.k." + b.kind.replace(" ", "")),
						valuesText: that._int(b.values), largestText: that._int(b.largest), pairsText: that._int(b.pairs),
						pairsState: b.pairs > 2000000 ? "Warning" : "None", overText: that._int(b.overLimit), overState: b.overLimit ? "Warning" : "None" };
				}));
				vm.setProperty("/mr/rr/costTitle", that.text("mr.rr.costTitle", [that._int(p.total)]));
				vm.setProperty("/mr/rr/costNote", (p.notes || []).join(" "));
				that._refresh();
			});
		},
		onRrStop: function (oEvent) {
			var that = this, row = this._rrRow(oEvent), attr = row.attr;
			this._rrProfile().then(function (p) {
				var mt = that._model().match, have = (mt.stopwords || {})[attr] || [], sug = (p.stopwords || {})[attr] || [],
					sugWords = sug.map(function (w) { return w.word; }),
					oList = new List({ mode: "MultiSelect", noDataText: that.text("mr.rr.stopNoSug"), items: sug.map(function (w) {
						return new StandardListItem({ title: w.word, info: that.text("mr.rr.stopCount", [that._int(w.count)]), selected: have.indexOf(w.word) > -1 });
					}) }),
					oMore = new TextArea({ width: "100%", rows: 2, value: have.filter(function (w) { return sugWords.indexOf(w) < 0; }).join(", ") }),
					oDlg = new Dialog({ title: that.text("mr.rr.stopDlg", [row.label]), contentWidth: "30rem",
						content: [new MessageStrip({ text: that.text("mr.rr.stopHint", [that._int(p.total)]), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin"),
							oList, new Label({ text: that.text("mr.rr.stopMore") }).addStyleClass("sapUiSmallMarginBegin"), oMore],
						beginButton: new Button({ text: that.text("common.save"), type: "Emphasized", press: function () {
							var words = oList.getSelectedItems().map(function (i) { return i.getTitle(); })
								.concat(oMore.getValue().split(/[,،\n]/).map(function (w) { return w.trim(); }).filter(Boolean));
							mt.stopwords = mt.stopwords || {};
							mt.stopwords[attr] = words.filter(function (w, i) { return words.indexOf(w) === i; });
							oDlg.close();
							that._rrChanged();
						} }),
						endButton: new Button({ text: that.text("common.cancel"), press: function () { oDlg.close(); } }),
						afterClose: function () { oDlg.destroy(); } });
				that.getView().addDependent(oDlg);
				oDlg.open();
			});
		},

		/* ---------- 1. match ---------- */
		_showMatch: function (m) {
			var that = this, tr = m.training || { eval: {} }, gate = tr.gate || { precision: 0.95, recall: 0.9 };
			m.comparisons.forEach(function (c) { that._decorateCmp(c); });
			m.cmpCount = m.comparisons.length;
			m.blocking.forEach(function (b) { that._decorateBlk(b); });
			m.trainText = tr.run ? this.text("mr.eval.run", [tr.run, this._int(tr.pairs), this._int(tr.stewardPairs)]) : this.text("mr.eval.never");
			m.gateText = this.text("mr.eval.gate", [this._n(gate.precision), this._n(gate.recall)]);
			var row = function (key, text) {
				var e = (tr.eval || {})[key];
				return { text: text, p: e ? e[0].toFixed(3) : "—", r: e ? e[1].toFixed(3) : "—",
					pState: !e ? "None" : e[0] >= gate.precision ? "Success" : "Error", rState: !e ? "None" : e[1] >= gate.recall ? "Success" : "Error" };
			};
			m.evalRows = [row("all", this.text("mr.eval.all"))].concat((m.segments || []).map(function (s) { return row(s.key, that.text("mr.eval.seg", [that._t(s)])); }));
		},
		_decorateCmp: function (c) {
			var f = this._field(c.field), mt = this._src.methods[c.method];
			c.fieldText = this._t(f);
			c.col = f.col;
			c.hint = this._ar() ? f.hintAr || "" : f.hintEn || "";
			c.methodText = this._t(mt);
			c.splink = "cl." + mt.splink;
			c.levelsText = this._levelsText(c);
			c.weightText = c.weight === undefined || c.weight === null ? this.text("mr.cmp.untrained") : "+" + Number(c.weight).toFixed(1);
		},
		_levelsText: function (c) {
			if (c.method === "exact") { return this.text("mr.lv.exact"); }
			if (c.method === "array") { return this.text("mr.lv.array"); }
			if (c.method === "overlap") { return this.text("mr.lv.overlap"); }
			var lv = c.levels || DEFAULT_LEVELS[c.method];
			return lv.map(function (v) { return (c.method === "lev" ? "≤ " : "≥ ") + v; }).join(" · ") + " · " + this.text("mr.lv.else");
		},
		_decorateBlk: function (b) {
			var that = this, eq = b.fields.filter(function (k) { return that._field(k).kind !== "array"; }),
				arr = b.fields.filter(function (k) { return that._field(k).kind === "array"; }), parts = [];
			if (eq.length) { parts.push(this.text("mr.blk.same", [eq.map(function (k) { return that._t(that._field(k)); }).join(this._ar() ? " و" : " and ")])); }
			arr.forEach(function (k) { parts.push(that.text("mr.blk.share", [that._t(that._field(k))])); });
			b.text = parts.join(this._ar() ? "، و" : ", and ");
			// Equal values use Splink's block_on; a value in common needs a SQL condition (DuckDB list functions).
			b.sql = !arr.length ? "block_on(" + eq.map(function (k) { return "\"" + that._field(k).col + "\""; }).join(", ") + ")"
				: "\"" + eq.map(function (k) { var c = that._field(k).col; return "l." + c + " = r." + c; })
					.concat(arr.map(function (k) { var c = that._field(k).col; return "array_length(list_intersect(l." + c + ", r." + c + ")) >= 1"; })).join(" AND ") + "\"";
		},
		cmpTitle: function (n) { return this.text("mr.cmp.title", [n || 0]); },
		segTitle: function (n) { return this.text("mr.seg.title", [n || 0]); },
		ruleTitle: function (n) { return this.text("mr.sv.fields", [n || 0]); },

		/* ---------- 2. segments ---------- */
		_showSegments: function (m) {
			var that = this, segBy = this._field(m.segmentBy, m);
			m.codeCols = [{ key: "", text: this.text("mr.seg.byNone") }].concat(this._cols(m).filter(function (c) { return c.kind === "code"; })
				.map(function (c) { return { key: c.col, text: that._t(c) }; }));
			m.segCount = (m.segments || []).length;
			var mark = function (v, own) { return that._n(v) + (own ? "" : " · " + that.text("mr.seg.inherited")); };
			m.segRows = (m.segments || []).map(function (s) {
				var own = s.own || {}, exc = (s.exceptions || []).filter(function (e) { return e.on; });
				return { key: s.key, icon: s.icon || SEG_ICONS[0], text: that._t(s),
					filterText: segBy.col + " = " + (s.values || []).join(" | "),
					tplText: (s.templates || []).length ? s.templates.map(function (t) { return that._t(t); }).join(that._and()) : that.text("mr.seg.noTpl"),
					autoText: m.consolidation.auto ? mark(that._eff(m, s, "autoMerge"), own.autoMerge !== undefined) : that.text("mr.con.off"),
					reviewText: mark(that._eff(m, s, "review"), own.review !== undefined),
					requestText: mark(that._eff(m, s, "request"), own.request !== undefined),
					autoOwn: own.autoMerge !== undefined, reviewOwn: own.review !== undefined, requestOwn: own.request !== undefined,
					scopeText: that.text(s.scope === "all" ? "mr.seg.scopeAll" : "mr.seg.scopeSame"),
					excText: exc.map(function (e) { return that.text("mr.exc." + e.key); }).join(that._and()),
					canDelete: !(s.templates || []).length };
			});
		},
		onAddSeg: function () { this._segDialog(null); },
		onEditSeg: function (oEvent) {
			var k = oEvent.getSource().getBindingContext("view").getProperty("key");
			this._segDialog(this._seg(this._model(), k));
		},
		onDelSeg: function (oEvent) {
			var m = this._model(), s = this._seg(m, oEvent.getSource().getBindingContext("view").getProperty("key"));
			m.segments.splice(m.segments.indexOf(s), 1);
			this.onEdit();
		},
		_segDialog: function (oSeg) {
			var that = this, m = this._model(), own = (oSeg && oSeg.own) || {}, hasParent = this._cols(m).some(function (c) { return c.col === "parent_name_std"; }),
				oEn = new Input({ width: "100%", value: oSeg ? oSeg.en : "" }),
				oAr = new Input({ width: "100%", value: oSeg ? oSeg.ar : "" }),
				oVals = new Input({ width: "100%", value: oSeg ? (oSeg.values || []).join(", ") : "", textDirection: "LTR",
					placeholder: this.text("mr.seg.valuesPh") }),
				oOwn = new CheckBox({ text: this.text("mr.seg.own"), selected: !!(oSeg && oSeg.own) }),
				step = function (v) { return new StepInput({ value: v, min: 0.5, max: 0.99, step: 0.01, displayValuePrecision: 2, width: "100%" }); },
				oAuto = step(this._eff(m, oSeg, "autoMerge")), oRev = step(this._eff(m, oSeg, "review")), oReq = step(this._eff(m, oSeg, "request")),
				oScope = new Select({ width: "100%", selectedKey: oSeg ? oSeg.scope || "segment" : "segment", items: [
					new Item({ key: "segment", text: this.text("mr.seg.scopeSame") }), new Item({ key: "all", text: this.text("mr.seg.scopeAll") })] }),
				oSib = new Switch({ state: !!(oSeg && (oSeg.exceptions || []).some(function (e) { return e.key === "siblings" && e.on; })), customTextOn: " ", customTextOff: " ",
					enabled: hasParent }),
				sync = function () { var b = oOwn.getSelected(); [oAuto, oRev, oReq].forEach(function (x) { x.setEnabled(b); }); };
			oOwn.attachSelect(sync);
			sync();
			var oDlg = new Dialog({
				title: this.text(oSeg ? "mr.seg.editTitle" : "mr.seg.addTitle", [this._t(m)]), contentWidth: "32rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.f.nameEn"), required: true }), oEn,
					new Label({ text: this.text("mr.f.nameAr"), required: true }), oAr,
					new Label({ text: this.text("mr.seg.values", [this._field(m.segmentBy, m).col]), required: true }), oVals,
					new Text({ text: this.text("mr.seg.valuesHint") }).addStyleClass("repoioUmMuted"),
					new Label({ text: this.text("mr.seg.scope") }), oScope,
					new Text({ text: this.text("mr.seg.scopeHint") }).addStyleClass("repoioUmMuted"),
					new Label({ text: "" }), oOwn,
					new Label({ text: this.text("mr.seg.auto") }), oAuto,
					new Label({ text: this.text("mr.seg.review") }), oRev,
					new Label({ text: this.text("mr.seg.request") }), oReq,
					new Label({ text: this.text("mr.exc.siblings") }), oSib,
					new Text({ text: this.text(hasParent ? "mr.exc.siblings.d" : "mr.exc.needsParent") }).addStyleClass("repoioUmMuted")
				] })],
				beginButton: new Button({ text: this.text("common.save"), type: "Emphasized", press: function () {
					var en = oEn.getValue().trim(), ar = oAr.getValue().trim(), vals = oVals.getValue().split(/[,،|\s]+/).filter(Boolean), bad = false;
					[[oEn, en], [oAr, ar]].forEach(function (x) { x[0].setValueState(x[1] ? "None" : "Error").setValueStateText(that.text("mr.v.required")); bad = bad || !x[1]; });
					var taken = (m.segments || []).filter(function (s) { return s !== oSeg; }).reduce(function (a, s) { return a.concat(s.values || []); }, []),
						clash = vals.filter(function (v) { return taken.indexOf(v) > -1; });
					oVals.setValueState(!vals.length || clash.length ? "Error" : "None")
						.setValueStateText(clash.length ? that.text("mr.v.segTaken", [clash.join(", ")]) : that.text("mr.v.required"));
					bad = bad || !vals.length || clash.length > 0;
					var a = oAuto.getValue(), r = oRev.getValue(), q = oReq.getValue();
					if (oOwn.getSelected() && !(r < a && r < q)) {
						oRev.setValueState("Error").setValueStateText(that.text("mr.v.segBands")); bad = true;
					} else { oRev.setValueState("None"); }
					if (bad) { return; }
					var o = oSeg || { key: en.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "segment", templates: [],
						icon: SEG_ICONS[(m.segments || []).length % SEG_ICONS.length] };
					o.en = en; o.ar = ar; o.values = vals; o.scope = oScope.getSelectedKey();
					o.own = oOwn.getSelected() ? { autoMerge: a, review: r, request: q } : null;
					o.exceptions = hasParent ? [{ key: "siblings", on: oSib.getState() }] : [];
					if (!oSeg) {
						while (that._seg(m, o.key)) { o.key += "-2"; }
						m.segments.push(o);
					}
					oDlg.close();
					that.onEdit();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},

		/* ---------- 3. consolidation ---------- */
		_bandsHtml: function (lo, hi, labels, autoOn, cls) {
			// Three bands over 0.50–1.00 (a picture of the thresholds, nothing is computed here).
			var pct = function (v) { return Math.max(0, Math.min(100, (v - 0.5) / 0.5 * 100)); }, a = pct(lo), b = autoOn ? pct(hi) : 100,
				esc = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); },
				seg = function (cls, w, t) { return "<span class=\"repoioMrBand " + cls + "\" style=\"flex-basis:" + w.toFixed(1) + "%\" title=\"" + esc(t) + "\"><span>" + esc(t) + "</span></span>"; },
				tick = function (v) { return "<span style=\"left:" + pct(v).toFixed(1) + "%\">" + v.toFixed(2) + "</span>"; };
			return "<div class=\"repoioMrBands" + (cls ? " " + cls : "") + "\" dir=\"ltr\"><div class=\"repoioMrBandRow\">" + seg("repoioMrBandLo", a, labels[0]) + seg("repoioMrBandMid", b - a, labels[1]) +
				(autoOn ? seg("repoioMrBandHi", 100 - b, labels[2]) : "") + "</div><div class=\"repoioMrBandAxis\">" + tick(0.5) + tick(lo) +
				(autoOn ? tick(hi) : "") + tick(1) + "</div></div>";
		},
		/* Pairs per band, from the score histogram of the last run (sample), split by segment share. */
		_conCount: function (m) {
			var segs = (m.segments || []).length ? m.segments : [null], h = m.stats.pairs, out = { auto: 0, review: 0, distinct: 0 };
			segs.forEach(function (s) {
				var share = s ? s.share || 1 / segs.length : 1, a = Math.round(this._eff(m, s, "autoMerge") * 100), r = Math.round(this._eff(m, s, "review") * 100);
				h.forEach(function (c, i) {
					var v = 50 + i, k = v >= a && m.consolidation.auto ? "auto" : v >= r ? "review" : "distinct";
					out[k] += c * share;
				});
			}, this);
			return out;
		},
		_showConsolidation: function (m) {
			var c = m.consolidation, act = this._active(m), T = this.text.bind(this);
			m.conState = c.auto && c.review >= c.autoMerge ? "Error" : "None";
			m.conBands = this._bandsHtml(c.review, c.autoMerge, [T("mr.band.distinct"), T("mr.band.review"), T("mr.band.auto")], c.auto);
			var d = this._conCount(m), a = act ? this._conCount(act) : { auto: 0, review: 0, distinct: 0 }, that = this;
			m.conEst = [["auto", "Success", "sap-icon://combine"], ["review", "Warning", "sap-icon://inspect"], ["distinct", "None", "sap-icon://split"]].map(function (x) {
				var dv = Math.round(d[x[0]]), av = Math.round(a[x[0]]), delta = dv - av;
				return { text: T("mr.band." + x[0]), state: x[1], icon: x[2], activeText: act ? that._int(av) : "—",
					draftText: that._int(dv) + (act && delta ? " (" + (delta > 0 ? "+" : "") + that._int(delta) + ")" : ""), deltaState: delta ? "Warning" : "None" };
			});
			m.conEstNote = this.text("mr.con.estNote", [this._int(m.stats.pairs.reduce(function (s, v) { return s + v; }, 0))]);
		},

		/* ---------- 4. request check ---------- */
		_showRequest: function (m) {
			var that = this, rc = m.requestCheck, fields = this._cols(m).map(function (c) { return c.col; }), T = this.text.bind(this);
			m.reqState = rc.review >= rc.stop ? "Error" : "None";
			m.reqBands = this._bandsHtml(rc.review, rc.stop, [T("mr.band.continue"), T("mr.band.flag"), T("mr.band.stop")], true, "repoioMrReq");
			m.checks = rc.checks.map(function (c) {
				var cat = that._src.checkCatalog.filter(function (x) { return x.key === c.key; })[0] || {};
				c.kind = cat.kind;
				c.text = T("mr.chk." + c.key);
				c.desc = T("mr.chk." + c.key + ".d");
				c.againstText = T("mr.against." + cat.against) + (rc.staged && cat.against !== "openCr" ? " · " + T("mr.against.staged") : "");
				c.bandText = T("mr.gate.byBands", [that._n(rc.review), that._n(rc.stop)]);
				c.available = !cat.needs || fields.indexOf(cat.needs) > -1;
				c.unavailable = c.available ? "" : T("mr.chk.needs", [that._t(that._field(cat.needs, m))]);
				if (!c.available) { c.on = false; }
				return c;
			});
			// Last 30 days of requests, by their highest match probability (sample histogram); number checks come on top.
			var h = m.stats.requests, st = Math.round(rc.stop * 100), rv = Math.round(rc.review * 100), n = { stop: 0, flag: 0, go: 0 };
			h.forEach(function (c, i) { var v = 50 + i; n[v >= st ? "stop" : v >= rv ? "flag" : "go"] += c; });
			m.reqEstText = T("mr.test.est", [this._int(n.stop), this._int(n.flag)]);
		},

		/* ---------- 5. survivorship ---------- */
		_ruleItems: function (kind) {
			var that = this;
			return this._src.rules.filter(function (r) { return r !== "union" || kind === "array"; }).map(function (r) { return { key: r, text: that.text("mr.rule." + r) }; });
		},
		_showSurvivorship: function (m) {
			var that = this, sv = m.survivorship, p = sv.priority;
			m.prioRows = p.map(function (id, i) { return { key: id, rank: String(i + 1), text: that._srcName(id), canUp: i > 0, canDown: i < p.length - 1 }; });
			m.groupRows = sv.groups.map(function (g) {
				g.text = that.text("mr.grp." + g.key);
				g.colsText = g.cols.map(function (k) { return that._t(that._field(k, m)); }).join(that._and());
				g.ruleItems = that._ruleItems("text");
				return g;
			});
			m.ruleRows = sv.rules.map(function (r) {
				var f = that._field(r.col, m);
				r.fieldText = that._t(f); r.colTech = f.col; r.ruleItems = that._ruleItems(f.kind);
				r.means = that.text("mr.rule." + r.rule + ".d", [that._srcName(p[0])]);
				return r;
			});
			m.ruleRows.forEach(function (r) { r.col = r.colTech; });
			m.ruleCount = m.ruleRows.length;
			this._preview(m);
		},
		onPrioUp: function (oEvent) { this._movePrio(oEvent, -1); },
		onPrioDown: function (oEvent) { this._movePrio(oEvent, 1); },
		_movePrio: function (oEvent, d) {
			var p = this._model().survivorship.priority, i = p.indexOf(oEvent.getSource().getBindingContext("view").getProperty("key")), j = i + d;
			if (j < 0 || j >= p.length) { return; }
			p.splice(j, 0, p.splice(i, 1)[0]);
			this.onEdit();
		},
		/* Preview only: which source value the survivorship job would keep on one golden record under this draft. */
		_preview: function (m) {
			var that = this, pv = (this._src.preview || {})[m.repo], sv = m.survivorship, T = this.text.bind(this);
			if (!pv) { m.preview = []; return; }
			m.previewTitle = T("mr.sv.previewTitle", [pv.id]);
			m.preview = pv.values.map(function (row) {
				var grp = row.col.indexOf("group:") === 0 ? row.col.slice(6) : null, g = grp && sv.groups.filter(function (x) { return x.key === grp; })[0],
					r = g ? g : sv.rules.filter(function (x) { return x.col === row.col; })[0], rule = r ? r.rule : "sourcePriority",
					cands = row.v.map(function (v) { return { src: v[0], val: v[1], date: v[2], ok: v[3] }; }),
					live = cands.filter(function (c) { return c.val && (!sv.dqGate || c.ok); }), win, why;
				var rank = function (c) { var i = sv.priority.indexOf(c.src); return i < 0 ? 99 : i; },
					tie = function (a, b) { return sv.tieBreak === "recent" ? (b.date > a.date ? 1 : -1) : rank(a) - rank(b); };
				if (!live.length) { win = null; why = T("mr.sv.why.none"); }
				else if (rule === "union") {
					var vals = [];
					live.forEach(function (c) { c.val.split(/[،,]\s*/).forEach(function (x) { if (vals.indexOf(x) < 0) { vals.push(x); } }); });
					win = { val: vals.join("، "), src: live.map(function (c) { return c.src; }).join("+") }; why = T("mr.sv.why.union", [live.length]);
				} else {
					live.sort(function (a, b) {
						if (rule === "recent") { return a.date === b.date ? rank(a) - rank(b) : b.date > a.date ? 1 : -1; }
						if (rule === "complete") { return b.val.length - a.val.length || tie(a, b); }
						if (rule === "frequent") {
							var fa = live.filter(function (x) { return x.val === a.val; }).length, fb = live.filter(function (x) { return x.val === b.val; }).length;
							return fb - fa || tie(a, b);
						}
						return rank(a) - rank(b);
					});
					win = live[0];
					why = T("mr.sv.why." + rule, [that._srcName(win.src), win.date]);
				}
				var dropped = cands.filter(function (c) { return c.val && sv.dqGate && !c.ok; }).length;
				if (dropped) { why += " · " + T("mr.sv.why.dq", [dropped]); }
				return { fieldText: g ? T("mr.grp." + grp) : that._t(that._field(row.col, m)),
					candText: cands.map(function (c) { return that._srcName(c.src) + ": " + (c.val ? LRM + c.val + LRM : "—") + " (" + c.date + (c.ok ? "" : ", " + T("mr.sv.dqFail")) + ")"; }).join("\n"),
					winText: win ? win.val : "—", why: why };
			});
		},

		onModel: function (oEvent) {
			var k = oEvent.getParameter("listItem").getBindingContext("view").getProperty("key");
			this.router().navTo("models", { model: k }, true);
		},
		onSearch: function () { this._refresh(); },
		onEdit: function () {
			var m = this._model();
			if (m) { m.dirty = true; m.pending = false; }
			this._refresh();
		},

		/* ---------- create, edit and delete a model: one per repository ---------- */
/* ---------- attributes (openspec/changes/repository-attributes, ADR-0028) ----------
		   The people who create repositories define each attribute: technical name, labels, type, sensitivity and masking
		   rule. The domain's contract fields are suggestions only. Every change is saved to the model's draft, so the
		   server answers which comparisons the attributes allow and refuses what it would not master. */
		_catalogue: function (m) {
			var d = m ? String(m.domain).replace(/s$/, "") : "";
			return this.getOwnerComponent().getModel("sync").getProperty("/catalogues/" + d) || null;
		},
		_attrLabel: function (a) { return (this._ar() ? a.ar || a.en : a.en || a.ar) || a.name; },
		_attrs: function () {
			var that = this, m = this._model(), vm = this.viewModel();
			if (!m) { vm.setProperty("/mr/attrs", []); vm.setProperty("/mr/attrCount", ""); vm.setProperty("/mr/attrTitle", ""); return; }
			var req = m.required || [];
			vm.setProperty("/mr/attrs", (m.attributes || []).map(function (a) {
				var level = a.sensitivity || "none";
				return { name: a.name, label: that._attrLabel(a), typeText: that.text("p.mr.type." + a.type), isName: a.type === "name",
					req: a.type === "name" || req.indexOf(a.name) > -1, sensText: that.text("p.mr.sens." + level) + (level === "none" ? "" : " · " + that.text("sens.rule." + a.mask)),
					sensState: level === "restricted" ? "Error" : level === "confidential" ? "Warning" : "None", sensIcon: level === "none" ? "" : "sap-icon://locked" };
			}));
			vm.setProperty("/mr/attrCount", String((m.attributes || []).length));
			vm.setProperty("/mr/attrTitle", this.text("p.mr.attrs.title", [(m.attributes || []).length]));
		},
		onAttrToggle: function () {
			var m = this._model(), rows = this.viewModel().getProperty("/mr/attrs") || [];
			m.required = rows.filter(function (r) { return r.req && !r.isName; }).map(function (r) { return r.name; });
			m.dirty = true;
			this._refresh();
		},
		onAddAttr: function () { this._attrDialog(null); },
		onEditAttr: function (oEvent) {
			var n = oEvent.getSource().getBindingContext("view").getProperty("name");
			this._attrDialog((this._model().attributes || []).filter(function (a) { return a.name === n; })[0]);
		},
		onDelAttr: function (oEvent) {
			var that = this, m = this._model(), n = oEvent.getSource().getBindingContext("view").getProperty("name"),
				a = (m.attributes || []).filter(function (x) { return x.name === n; })[0];
			MessageBox.confirm(this.text("p.mr.attrs.removeConfirm", [this._attrLabel(a)]), { onClose: function (x) {
				if (x !== MessageBox.Action.OK) { return; }
				var next = JSON.parse(JSON.stringify(m));
				next.attributes = next.attributes.filter(function (y) { return y.name !== n; });
				next.required = (next.required || []).filter(function (y) { return y !== n; });
				that._saveDraft(next);
			} });
		},
		_attrDialog: function (oAttr) {
			var that = this, m = this._model(), cat = this._catalogue(m) || { attributes: [] },
				have = (m.attributes || []).map(function (a) { return a.name; }),
				TYPES = ["name", "text", "code", "digits", "phone", "email", "number", "date", "boolean"],
				MASK = { phone: "phone", email: "email", digits: "last4" }, maskTouched = !!oAttr,
				opt = function (prefix, k) { return new Item({ key: k, text: that.text(prefix + k) }); },
				oSug = new Select({ width: "100%", selectedKey: "", visible: !oAttr,
					items: [new Item({ key: "", text: that.text("p.mr.attrs.sugNone") })].concat(cat.attributes.filter(function (s) { return have.indexOf(s.name) < 0; })
						.map(function (s) { var f = that._field(s.name, m); return new Item({ key: s.name, text: (that._t(f) || s.name) + " · " + s.name }); })) }),
				oName = new Input({ width: "100%", value: oAttr ? oAttr.name : "", enabled: !oAttr, placeholder: "governorate", textDirection: "LTR" }),
				oEn = new Input({ width: "100%", value: oAttr ? oAttr.en || "" : "" }),
				oAr = new Input({ width: "100%", value: oAttr ? oAttr.ar || "" : "", textDirection: "RTL" }),
				oType = new Select({ width: "100%", selectedKey: oAttr ? oAttr.type : "text", items: TYPES.map(opt.bind(null, "p.mr.type.")) }),
				oSens = new Select({ width: "100%", selectedKey: oAttr ? oAttr.sensitivity : "none", items: ["none", "confidential", "restricted"].map(opt.bind(null, "p.mr.sens.")) }),
				oSensHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				oMask = new Select({ width: "100%", selectedKey: oAttr ? oAttr.mask : "full", items: ["full", "phone", "email", "last4"].map(opt.bind(null, "sens.rule.")) }),
				sync = function () {
					var lv = oSens.getSelectedKey();
					oMask.setEnabled(lv !== "none");
					oSensHint.setText(that.text("p.mr.sens." + lv + "Hint"));
				};
			oSug.attachChange(function () {
				var s = cat.attributes.filter(function (x) { return x.name === oSug.getSelectedKey(); })[0];
				if (!s) { return; }
				var f = that._field(s.name, m);
				oName.setValue(s.name); oEn.setValue(f.en || s.name); oAr.setValue(f.ar || "");
				oType.setSelectedKey(s.type); oSens.setSelectedKey(s.sensitivity); oMask.setSelectedKey(s.mask); maskTouched = false;
				sync();
			});
			oType.attachChange(function () { if (!maskTouched) { oMask.setSelectedKey(MASK[oType.getSelectedKey()] || "full"); } });
			oMask.attachChange(function () { maskTouched = true; });
			oSens.attachChange(sync);
			sync();
			var oDlg = new Dialog({
				title: this.text(oAttr ? "p.mr.attrs.editTitle" : "p.mr.attrs.addTitle"), contentWidth: "32rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("p.mr.attrs.sug"), visible: !oAttr }), oSug,
					new Label({ text: this.text("p.mr.attrs.techName"), required: true }), oName,
					new Text({ text: this.text("p.mr.attrs.techHint") }).addStyleClass("repoioUmMuted"),
					new Label({ text: this.text("p.mr.attrs.labelEn"), required: true }), oEn,
					new Label({ text: this.text("p.mr.attrs.labelAr") }), oAr,
					new Label({ text: this.text("p.mr.attrs.kind"), required: true }), oType,
					new Label({ text: this.text("p.mr.attrs.sens"), required: true }), oSens, oSensHint,
					new Label({ text: this.text("p.mr.attrs.mask") }), oMask
				] })],
				beginButton: new Button({ text: this.text(oAttr ? "common.save" : "p.mr.attrs.add"), type: "Emphasized", press: function () {
					var name = oName.getValue().trim(), en = oEn.getValue().trim(), bad = false;
					oName.setValueState("None"); oEn.setValueState("None");
					if (!/^[a-z][a-z0-9_]{0,39}$/.test(name)) { oName.setValueState("Error").setValueStateText(that.text("p.mr.attrs.techBad")); bad = true; }
					else if (!oAttr && have.indexOf(name) > -1) { oName.setValueState("Error").setValueStateText(that.text("p.mr.attrs.taken")); bad = true; }
					if (!en) { oEn.setValueState("Error").setValueStateText(that.text("mr.v.required")); bad = true; }
					var type = oType.getSelectedKey();
					if (type === "name" && (m.attributes || []).some(function (a) { return a.type === "name" && a.name !== name; })) {
						oType.setValueState("Error").setValueStateText(that.text("p.mr.attrs.oneName")); bad = true;
					}
					if (bad) { return; }
					var def = { name: name, en: en, ar: oAr.getValue().trim() || null, type: type, sensitivity: oSens.getSelectedKey(),
							mask: oSens.getSelectedKey() === "none" ? (MASK[type] || "full") : oMask.getSelectedKey() },
						next = JSON.parse(JSON.stringify(m));
					next.attributes = (next.attributes || []).filter(function (a) { return a.name !== name; });
					if (oAttr) { next.attributes.splice((m.attributes || []).map(function (a) { return a.name; }).indexOf(name), 0, def); } else { next.attributes.push(def); }
					that._saveDraft(next, oDlg);
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		/* Saves the working model as the repository's draft (a published model gets its next version) and reloads it: the
		   server checks the attributes and says which comparisons they allow. */
		_saveDraft: function (next, oDlg) {
			var that = this;
			sap.ui.require(["repoio/console/util/live"], function (Live) {
				(oDlg || that.getView()).setBusy(true);
				Live.saveModel(next, false).then(function () {
					(oDlg || that.getView()).setBusy(false);
					if (oDlg) { oDlg.close(); }
					that._src = that.getOwnerComponent().getModel("rules").getData();
					var fresh = that._src.models.filter(function (x) { return x.key === next.key; })[0];
					if (fresh) {
						var copy = JSON.parse(JSON.stringify(fresh)), i = that._w.models.map(function (x) { return x.key; }).indexOf(next.key);
						copy.dirty = true;
						if (i > -1) { that._w.models[i] = copy; } else { that._w.models.push(copy); }
					}
					MessageToast.show(that.text("p.mr.attrs.saved"));
					that._refresh();
				}, function (e) {
					(oDlg || that.getView()).setBusy(false);
					MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
				});
			});
		},
		onCreate: function () { this._modelDialog(null); },
		onEditModel: function () { this._modelDialog(this._model()); },
		_modelDialog: function (oModel) {
			var that = this, repos = this.data().getProperty("/repos") || {},
				taken = this._w.models.map(function (m) { return m.repo; }),
				oEn = new Input({ width: "100%", value: oModel ? oModel.en : "", placeholder: this.text("mr.f.nameEnPh") }),
				oAr = new Input({ width: "100%", value: oModel ? oModel.ar : "", placeholder: this.text("mr.f.nameArPh") }),
				oDomain = new Select({ width: "100%", selectedKey: oModel ? oModel.domain : "customers", enabled: !oModel,
					items: (this.data().getProperty("/domains") || []).map(function (d) { return new Item({ key: d.id, text: that.domainName(d) }); }) }),
				oRepo = new Select({ width: "100%", enabled: !oModel, showSecondaryValues: true }),
				oRepoHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				oDesc = new TextArea({ width: "100%", rows: 2, value: oModel ? (this._ar() ? oModel.descAr : oModel.descEn) : "" }),
				repoHint = function () {
					var r = oRepo.getSelectedKey();
					oRepoHint.setText(r ? that.text("mr.f.repoHint", [that._cols({ repo: r }).length]) : that.text(oRepo.getItems().length ? "mr.f.repoAllTaken" : "mr.f.noRepo"));
				},
				fillRepo = function () {
					var d = oDomain.getSelectedKey(), ids = Object.keys(repos).filter(function (k) { return repos[k].domainId === d && (oModel ? k === oModel.repo : taken.indexOf(k) < 0); });
					oRepo.destroyItems();
					ids.forEach(function (k) { oRepo.addItem(new ListItem({ key: k, text: repos[k].name, additionalText: repos[k].model })); });
					oRepo.setSelectedKey(oModel ? oModel.repo : ids[0] || "");
					oRepo.setValueState(ids.length ? "None" : "Warning");
					repoHint();
				};
			oDomain.attachChange(fillRepo);
			oRepo.attachChange(repoHint);
			fillRepo();
			var oDlg = new Dialog({
				title: this.text(oModel ? "mr.editTitle" : "mr.createTitle"), contentWidth: "30rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.f.nameEn"), required: true }), oEn,
					new Label({ text: this.text("mr.f.nameAr"), required: true }), oAr,
					new Label({ text: this.text("mr.f.domain"), required: true }), oDomain,
					new Label({ text: this.text("mr.f.repo"), required: true }), oRepo, oRepoHint,
					new Label({ text: this.text("mr.f.desc") }), oDesc
				] })].concat(oModel ? [] : [new MessageStrip({ text: this.text("mr.f.onePerRepo"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin")]),
				beginButton: new Button({ text: this.text(oModel ? "common.save" : "mr.createBtn"), type: "Emphasized", press: function () {
					var en = oEn.getValue().trim(), ar = oAr.getValue().trim(), bad = false;
					[[oEn, en], [oAr, ar]].forEach(function (x) { x[0].setValueState(x[1] ? "None" : "Error").setValueStateText(that.text("mr.v.required")); bad = bad || !x[1]; });
					var clash = that._w.models.some(function (m) { return m !== oModel && (m.en.toLowerCase() === en.toLowerCase() || m.ar === ar); });
					if (!bad && clash) { oEn.setValueState("Error").setValueStateText(that.text("mr.v.unique")); bad = true; }
					if (!oRepo.getSelectedKey()) { oRepo.setValueState("Error").setValueStateText(that.text("mr.f.noRepoPick")); bad = true; }
					if (bad) { return; }
					var desc = oDesc.getValue().trim();
					if (oModel) {
						oModel.en = en; oModel.ar = ar;
						if (that._ar()) { oModel.descAr = desc; } else { oModel.descEn = desc; }
						oModel.dirty = true; oModel.pending = false;
					} else {
						oModel = that._newModel(en, ar, oDomain.getSelectedKey(), oRepo.getSelectedKey(), desc);
						that._w.models.push(oModel);
that._sel = oModel.key;
						that.viewModel().setProperty("/mr/tab", "attributes");
						MessageToast.show(that.text("mr.t.created", [that._t(oModel)]));
					}
					oDlg.close();
					that.router().navTo("models", { model: oModel.key }, true);
					that._refresh();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		/* A new model starts from the repository's columns: the name and phone comparisons, one blocking rule, the default
		   bands, and source priority for every column. Weights come from the first training run. */
_newModel: function (en, ar, domain, repo, desc) {
			var cat = this._catalogue({ domain: domain });
			if (cat) {
				return { key: repo, en: en, ar: ar, domain: domain, repo: repo, descEn: desc, descAr: desc, status: "draft", version: "1", changed: "", owner: "",
					icon: DOMAIN_ICON[domain], dirty: true, apiId: null, apiStatus: null, attributes: [], required: [],
					comparisons: [],  // the attributes decide them: the server answers once the first one is added
					blocking: (cat.blocking || []).map(function (b) { return { fields: [b] }; }),
					training: { run: "", pairs: 0, stewardPairs: 0, since: 0, gate: { precision: null, recall: null }, eval: {} }, segmentBy: "", segments: [],
					consolidation: { auto: true, autoMerge: 0.95, review: 0.8, learn: false }, requestCheck: { stop: 0.9, review: 0.8, checks: [], staged: false },
survivorship: { priority: ((this._repo(repo) || {}).sourceIds || []).slice(), dqGate: true, stewardLock: true, tieBreak: "recent", backfill: false, groups: [], rules: [] },
					stats: { golden: 0, pairs: [], requests: [] }, impact: {} };
			}
			var cols = this._cols({ repo: repo }), has = function (k) { return cols.some(function (c) { return c.col === k; }); },
				first = FIRST_TOKEN.filter(has)[0], name = ["name_std", "title_std"].filter(has)[0], fields = cols.map(function (c) { return c.col; }),
				r = this._repo(repo) || {};
			return {
				key: repo, en: en, ar: ar, domain: domain, repo: repo, descEn: this._ar() ? "" : desc, descAr: this._ar() ? desc : "",
				status: "draft", version: "1", changed: this._src.now || "2026-11-16", owner: this._me || "", icon: DOMAIN_ICON[domain], dirty: true,
				comparisons: [name && { field: name, method: "jw", levels: [0.95, 0.9], weight: null, on: true },
					has("phones") && { field: "phones", method: "array", weight: null, on: true }].filter(Boolean),
				blocking: first ? [{ fields: [first] }] : [],
				training: { gate: { precision: 0.95, recall: 0.9 }, eval: {} },
				segmentBy: "", segments: [],
				consolidation: { auto: false, autoMerge: 0.95, review: 0.8, learn: true },
				requestCheck: { stop: 0.9, review: 0.8, staged: true, checks: this._src.checkCatalog.map(function (c) {
					return { key: c.key, on: c.key !== "similarOpenCr" && (!c.needs || fields.indexOf(c.needs) > -1), outcome: c.kind === "score" ? "band" : "stop" };
				}) },
				survivorship: { priority: (r.sourceIds || []).slice(), dqGate: true, stewardLock: true, tieBreak: "recent", backfill: false, groups: [],
					rules: cols.filter(function (c) { return !c.derived && KEY_COLS.indexOf(c.col) < 0; }).map(function (c) { return { col: c.col, rule: "sourcePriority" }; }) },
				stats: { golden: r.golden || 0, pairs: [], requests: [] }, impact: {}
			};
		},
		onDeleteModel: function () {
			var that = this, m = this._model();
			MessageBox.confirm(this.text("mr.delConfirm", [this._t(m)]), { actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL], emphasizedAction: MessageBox.Action.DELETE,
				onClose: function (a) {
					if (a !== MessageBox.Action.DELETE) { return; }
					that._w.models.splice(that._w.models.indexOf(m), 1);
					that._sel = that._w.models[0] && that._w.models[0].key;
					MessageToast.show(that.text("mr.t.deleted", [that._t(m)]));
					that.router().navTo("models", { model: that._sel }, true);
					that._refresh();
				} });
		},

		/* ---------- comparisons ---------- */
		onAddCmp: function () { this._cmpDialog(null); },
		onEditCmp: function (oEvent) { this._cmpDialog(oEvent.getSource().getBindingContext("view").getObject()); },
		onDelCmp: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("view").getObject(), m = this._model();
			m.comparisons.splice(m.comparisons.indexOf(o), 1);
			this.onEdit();
		},
		_cmpDialog: function (oCmp) {
			var that = this, m = this._model(), M = this._src.methods, F = {},
				used = m.comparisons.filter(function (c) { return c !== oCmp; }).map(function (c) { return c.field; }),
				fieldKeys = this._cols(m).map(function (c) { return c.col; }).filter(function (k) { return FIRST_TOKEN.indexOf(k) < 0 && used.indexOf(k) < 0; });
			this._cols(m).forEach(function (c) { F[c.col] = c; });
			if (!fieldKeys.length) { MessageToast.show(this.text("mr.cmp.allUsed")); return; }
			var oField = new Select({ width: "100%", selectedKey: oCmp ? oCmp.field : fieldKeys[0], showSecondaryValues: true,
					items: fieldKeys.map(function (k) { return new ListItem({ key: k, text: that._colText(F[k]), additionalText: k }); }) }),
				oMethod = new Select({ width: "100%" }),
				oLevels = new Input({ width: "100%", textDirection: "LTR" }),
				oLvLabel = new Label({ text: this.text("mr.cmp.levelsIn") }),
				oHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				oMHint = new Text({ text: "" }).addStyleClass("repoioUmMuted"),
				syncLv = function (bKeep) {
					var k = oMethod.getSelectedKey(), show = !!M[k].levels;
					// What the method compares, so the steward can pick between "any value in common" and the detailed levels
					oMHint.setText(that.text("mr.md." + k));
					oLevels.setVisible(show); oLvLabel.setVisible(show);
					if (show) { oLevels.setValue(((bKeep && oCmp && oCmp.method === k && oCmp.levels) || DEFAULT_LEVELS[k]).join(", ")); }
					oLvLabel.setText(that.text(k === "lev" ? "mr.cmp.levelsLev" : "mr.cmp.levelsIn"));
				},
				sync = function (bKeep) {
					var f = F[oField.getSelectedKey()], kinds = Object.keys(M).filter(function (x) { return M[x].kinds.indexOf(f.kind) > -1; }),
						cur = bKeep && oCmp ? oCmp.method : oMethod.getSelectedKey();
					oMethod.destroyItems();
					kinds.forEach(function (x) { oMethod.addItem(new Item({ key: x, text: that._t(M[x]) + " · " + M[x].splink })); });
					oMethod.setSelectedKey(kinds.indexOf(cur) > -1 ? cur : kinds[0]);
					oHint.setText(that._ar() ? f.hintAr || "" : f.hintEn || "");
					syncLv(bKeep);
				};
			oField.attachChange(function () { sync(false); });
			oMethod.attachChange(function () { syncLv(false); });
			sync(true);
			var oDlg = new Dialog({
				title: this.text(oCmp ? "mr.cmp.editTitle" : "mr.cmp.addTitle", [this._t(m)]), contentWidth: "30rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.cmp.field"), required: true }), oField, oHint,
					new Label({ text: this.text("mr.cmp.method"), required: true }), oMethod, oMHint,
					oLvLabel, oLevels
				] }), new MessageStrip({ text: this.text("mr.cmp.retrain"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin")],
				beginButton: new Button({ text: this.text("common.save"), type: "Emphasized", press: function () {
					var k = oMethod.getSelectedKey(), lv = null;
					if (M[k].levels) {
						lv = oLevels.getValue().split(/[,،\s]+/).filter(Boolean).map(Number);
						var ok = lv.length && lv.every(function (v) { return k === "lev" ? v >= 0 && v === Math.round(v) : v > 0 && v < 1; });
						if (!ok) { oLevels.setValueState("Error").setValueStateText(that.text(k === "lev" ? "mr.v.levelsLev" : "mr.v.levels")); return; }
						lv.sort(function (a, b) { return k === "lev" ? a - b : b - a; });
					}
					var o = oCmp || { on: true };
					if (!oCmp || oCmp.field !== oField.getSelectedKey() || oCmp.method !== k) { o.weight = null; } // learned at the next training run
					o.field = oField.getSelectedKey(); o.method = k; o.levels = lv;
					if (!oCmp) { m.comparisons.push(o); }
					oDlg.close();
					that.onEdit();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},

		/* ---------- blocking rules: which pairs Splink scores at all ---------- */
		onAddBlk: function () {
			var that = this, m = this._model(),
				oFields = new MultiComboBox({ width: "100%", showSecondaryValues: true,
					items: this._cols(m).map(function (c) { return new ListItem({ key: c.col, text: that._colText(c), additionalText: c.col }); }) });
			var oDlg = new Dialog({
				title: this.text("mr.blk.addTitle", [this._t(m)]), contentWidth: "28rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.blk.fields"), required: true }), oFields,
					new Text({ text: this.text("mr.blk.fieldsHint") }).addStyleClass("repoioUmMuted")
				] })],
				beginButton: new Button({ text: this.text("mr.blk.add"), type: "Emphasized", press: function () {
					var a = oFields.getSelectedKeys();
					if (!a.length) { oFields.setValueState("Error").setValueStateText(that.text("mr.v.blk")); return; }
					m.blocking.push({ fields: a });
					oDlg.close();
					that.onEdit();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		onDelBlk: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("view").getObject(), m = this._model();
			m.blocking.splice(m.blocking.indexOf(o), 1);
			this.onEdit();
		},

		/* ---------- decision optimisation (ADR-0013): suggestions only, applied to the draft model version ---------- */
		_opt: function () { return this.getOwnerComponent().getModel("optimise"); },
		_frag: function (name) {
			var that = this;
			this._frags = this._frags || {};
			if (!this._frags[name]) {
				this._frags[name] = Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment." + name, controller: this }).then(function (d) {
					that.getView().addDependent(d); return d;
				});
			}
			return Promise.all([this._frags[name], this._opt().dataLoaded()]).then(function (a) { return a[0]; });
		},
		onOptClose: function (oEvent) { oEvent.getSource().getParent().close(); },
		_pct: function (v, d) { return (v * 100).toFixed(d === undefined ? 1 : d); },
		_num1: function (v) { return v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(1); },

		/* §1 Cost-based thresholds per segment */
		onSuggestThresholds: function (oEvent) {
			var that = this, m = this._model(), ctx = oEvent.getSource().getBindingContext("view"), vm = this.viewModel();
			this._frag("ThresholdSuggest").then(function (d) {
				var data = (that._opt().getProperty("/thresholds") || {})[m.repo];
				if (!data) { MessageToast.show(that.text("opt.ts.noLabels", [that._t(m)])); return; }
				var segs = (m.segments || []).filter(function (s) { return data[s.key]; });
				vm.setProperty("/mr/ts", { title: that.text("opt.ts.title", [that._t(m)]), segs: segs.map(function (s) { return { key: s.key, text: that._t(s) }; }),
					seg: ctx && ctx.getProperty("key") && data[ctx.getProperty("key")] ? ctx.getProperty("key") : segs[0].key,
					c: JSON.parse(JSON.stringify(that._opt().getProperty("/costs"))) });
				that._tsCompute();
				d.open();
			});
		},
		onTsChange: function () { this._tsCompute(); },
		_tsCompute: function () {
			var that = this, vm = this.viewModel(), T = this.text.bind(this), ts = vm.getProperty("/mr/ts"), m = this._model(), s = this._seg(m, ts.seg),
				data = this._opt().getProperty("/thresholds/" + m.repo + "/" + ts.seg), bands = this._opt().getProperty("/bands"),
				cur = { review: this._eff(m, s, "review"), auto: m.consolidation.auto ? this._eff(m, s, "autoMerge") : 1 },
				r = Opt.thresholds(data, bands, ts.c, cur), b = r.best, c = r.current, flagged = data.ece > 0.25,
				over = function (e) { return e.reviews > ts.c.capacity + 1e-9 || e.fmRate * 100 > ts.c.fmCeiling + 1e-9; },
				thr = function (v) { return v >= 1 ? T("opt.ts.noAuto") : v.toFixed(2); };
			this._ts = r;
			var rows = [
				{ label: T("opt.ts.review"), cur: thr(c.review), best: b ? thr(b.review) : "—" },
				{ label: T("opt.ts.auto"), cur: thr(c.auto), best: b ? thr(b.auto) : "—" },
				{ label: T("opt.ts.fm"), cur: this._num1(c.fm), best: b ? this._num1(b.fm) : "—", curState: c.fmRate * 100 > ts.c.fmCeiling ? "Error" : "None" },
				{ label: T("opt.ts.fs"), cur: this._num1(c.fs), best: b ? this._num1(b.fs) : "—" },
				{ label: T("opt.ts.reviews"), cur: this._num1(c.reviews), best: b ? this._num1(b.reviews) : "—", curState: c.reviews > ts.c.capacity ? "Error" : "None" },
				{ label: T("opt.ts.fmRate"), cur: this._pct(c.fmRate, 2) + "%", best: b ? this._pct(b.fmRate, 2) + "%" : "—", curState: c.fmRate * 100 > ts.c.fmCeiling ? "Error" : "None" },
				{ label: T("opt.ts.cost"), cur: this._num1(c.cost), best: b ? this._num1(b.cost) : "—", strong: true, bestState: b && b.cost < c.cost - 1e-9 ? "Success" : "None" }
			];
			var note = "", noteType = "None";
			if (!b) { note = T("opt.ts.infeasible"); noteType = "Error"; }
			else if (over(c)) { note = T("opt.ts.curOver", [this._num1(c.reviews), ts.c.capacity, this._pct(c.fmRate, 2), ts.c.fmCeiling]); noteType = "Warning"; }
			else if (b.cost < c.cost - 1e-9) { note = T("opt.ts.saves", [this._num1(c.cost - b.cost), this._pct((c.cost - b.cost) / c.cost, 0)]); noteType = "Success"; }
			else { note = T("opt.ts.same"); noteType = "Information"; }
			if (b && b.review >= this._eff(m, s, "request")) { note += " " + T("opt.ts.raiseRequest", [this._n(this._eff(m, s, "request")), this._n(Math.min(b.review + 0.01, 0.99))]); }
			vm.setProperty("/mr/ts/rows", rows);
			vm.setProperty("/mr/ts/note", note);
			vm.setProperty("/mr/ts/noteType", noteType);
			vm.setProperty("/mr/ts/canApply", !!b && !flagged && (b.review !== c.review || b.auto !== c.auto));
			vm.setProperty("/mr/ts/calText", flagged ? T("opt.ts.calBad", [data.labelled, data.ece.toFixed(2)]) : T("opt.ts.calOk", [data.labelled, data.matches, data.ece.toFixed(2)]));
			vm.setProperty("/mr/ts/calType", flagged ? "Warning" : "Information");
			// Charts: expected cost per day by auto-merge threshold (best review at each), and calibration
			var C = this.colors, rtl = this.isRtl(), pts = r.curve.filter(function (p) { return p.auto >= 0.8; });
			this.byId("tsChart").setOption({
				animation: false, grid: { left: 10, right: 16, top: 16, bottom: 10, containLabel: true },
				xAxis: { type: "category", inverse: rtl, data: pts.map(function (p) { return p.auto >= 1 ? T("opt.ts.noAutoShort") : p.auto.toFixed(2); }),
					axisLabel: { color: C.label, interval: 3 } },
				yAxis: { type: "value", position: rtl ? "right" : "left", axisLabel: { color: C.label }, splitLine: { lineStyle: { color: C.grid } } },
				tooltip: { trigger: "axis", valueFormatter: function (v) { return v === null || v === undefined ? "—" : Math.round(v).toLocaleString("en-US"); } },
				series: [{ type: "line", name: T("opt.ts.cost"), data: pts.map(function (p) { return p.cost === null ? null : Math.round(p.cost * 10) / 10; }), connectNulls: false,
					symbolSize: 4, lineStyle: { color: C.brand, width: 2 }, itemStyle: { color: C.brand },
					markLine: { symbol: "none", label: { color: C.text, formatter: "{b}" }, data: [
						{ name: T("opt.ts.current"), xAxis: pts.findIndex(function (p) { return Math.abs(p.auto - c.auto) < 1e-9; }), lineStyle: { color: C.neutral, type: "dashed" },
							label: { position: "insideStartTop" } },
						b ? { name: T("opt.ts.suggested"), xAxis: pts.findIndex(function (p) { return Math.abs(p.auto - b.auto) < 1e-9; }), lineStyle: { color: C.pos },
							label: { position: "insideEndTop" } } : null
					].filter(function (x) { return x && x.xAxis > -1; }) } }]
			});
			this.byId("tsCal").setOption({
				animation: false, grid: { left: 10, right: 16, top: 12, bottom: 10, containLabel: true },
				xAxis: { type: "value", min: 0.5, max: 1, inverse: rtl, axisLabel: { color: C.label } },
				yAxis: { type: "value", min: 0, max: 1, position: rtl ? "right" : "left", axisLabel: { color: C.label }, splitLine: { lineStyle: { color: C.grid } } },
				tooltip: { trigger: "item" },
				series: [
					{ type: "line", name: T("opt.ts.perfect"), data: [[0.5, 0.5], [1, 1]], symbol: "none", lineStyle: { color: C.neutral, type: "dashed" } },
					{ type: "line", name: T("opt.ts.observed"), data: data.reliability.map(function (x) { return [x.score, x.observed]; }), symbolSize: 6,
						lineStyle: { color: flagged ? C.crit : C.brand }, itemStyle: { color: flagged ? C.crit : C.brand } }
				]
			});
		},
		onTsApply: function () {
			var vm = this.viewModel(), ts = vm.getProperty("/mr/ts"), m = this._model(), s = this._seg(m, ts.seg), b = this._ts.best,
				req = this._eff(m, s, "request");
			s.own = { autoMerge: Math.round(b.auto * 100) / 100, review: Math.round(b.review * 100) / 100, request: b.review >= req ? Math.min(Math.round((b.review + 0.01) * 100) / 100, 0.99) : req };
			this.byId("tsDlg").close();
			MessageToast.show(this.text("opt.ts.applied", [this._t(s)]));
			this.onEdit();
		},

		/* §3 Blocking rule selection within the comparison budget */
		onSuggestBlocking: function () {
			var that = this, m = this._model();
			this._frag("BlockingSuggest").then(function (d) {
				var b = (that._opt().getProperty("/blocking") || {})[m.repo];
				if (!b) { MessageToast.show(that.text("opt.ts.noLabels", [that._t(m)])); return; }
				that._bsBest = Opt.blocking(b);
				that._bsOn = that._bsBest.chosen.slice();
				that._bsCompute();
				d.open();
			});
		},
		_bsKey: function (f) { return f.slice().sort().join("|"); },
		_bsCompute: function () {
			var that = this, vm = this.viewModel(), T = this.text.bind(this), m = this._model(), b = this._opt().getProperty("/blocking/" + m.repo),
				best = this._bsBest, cov = Opt.coverage(b, this._bsOn), cur = m.blocking.map(function (x) { return that._bsKey(x.fields); }),
				curOn = b.candidates.map(function (c) { return cur.indexOf(that._bsKey(c.fields)) > -1; }), curCov = Opt.coverage(b, curOn),
				over = cov.comparisons > b.budget;
			vm.setProperty("/mr/bs", {
				title: T("opt.bs.title", [this._t(m)]), intro: T("opt.bs.intro", [this._int(b.budget), this._int(b.batch), b.truePairs]),
				recall: this._pct(cov.covered / b.truePairs), recallState: cov.covered >= best.covered ? "Success" : "None",
				recallText: T("opt.bs.recallText", [cov.covered, b.truePairs]),
				compText: this._int(cov.comparisons), compPct: Math.min(100, cov.comparisons / b.budget * 100), compState: over ? "Error" : "Success",
				budgetText: T("opt.bs.ofBudget", [this._int(b.budget)]),
				curRecall: this._pct(curCov.covered / b.truePairs), curText: T("opt.bs.curText", [curCov.covered, this._int(curCov.comparisons)]),
				unreach: T("opt.bs.unreach", [b.truePairs - best.reachable, best.reachable - best.covered]),
				canApply: !over && this._bsOn.some(Boolean),
				rows: b.candidates.map(function (c, i) {
					var r = { fields: c.fields };
					that._decorateBlk(r);
					return { i: i, on: !!that._bsOn[i], text: r.text, fieldsText: c.fields.join(" + "), compText: that._int(c.comparisons),
						compState: c.comparisons > b.budget ? "Error" : "None", capText: T("opt.bs.cap", [c.captured.length]),
						suggested: best.chosen[i], current: curOn[i], over: c.comparisons > b.budget };
				})
			});
		},
		onBsToggle: function (oEvent) {
			var i = oEvent.getSource().getBindingContext("view").getProperty("i");
			this._bsOn[i] = oEvent.getParameter("selected");
			this._bsCompute();
		},
		onBsReset: function () { this._bsOn = this._bsBest.chosen.slice(); this._bsCompute(); },
		onBsApply: function () {
			var m = this._model(), b = this._opt().getProperty("/blocking/" + m.repo), on = this._bsOn;
			m.blocking = b.candidates.filter(function (c, i) { return on[i]; }).map(function (c) { return { fields: c.fields.slice() }; });
			this.byId("bsDlg").close();
			MessageToast.show(this.text("opt.bs.applied", [m.blocking.length]));
			this.onEdit();
		},

		/* ---------- the Splink settings the matching service builds from this model (read-only preview) ---------- */
		_splinkText: function (m) {
			/* The Splink settings the stream builds from this model's match rules (repoio-stream rules.py): the same blocking
			   rules, comparisons and starting weights, or the weights learned by the draft's last training when it saved them. */
			var that = this, mt = m.match || {}, types = {}, learned = (this._trWeights || {}).comparisons || {};
			(m.attributes || []).forEach(function (a) { types[a.name] = a.type; });
			var W = { id: [[0.9, 0.1], [0.0002, 0.9998]], similar: [[0.4, 0.3, 0.15, 0.1, 0.05], [0.0002, 0.0005, 0.002, 0.02, 0.9773]],
				agree: [[0.95, 0.05], [0.1, 0.9]], evidence: [[0.8, 0.2], [0.2, 0.8]], evSimilar: [[0.6, 0.25, 0.15], [0.05, 0.15, 0.8]] };
			var mu = function (col, w) {
				var lv = learned[col];
				if (lv && lv.length === w[0].length && lv.every(function (x) { return x.m !== null && x.m !== undefined && x.u !== null && x.u !== undefined; })) {
					return [lv.map(function (x) { return +Number(x.m).toPrecision(4); }), lv.map(function (x) { return +Number(x.u).toPrecision(4); })];
				}
				return w;
			};
			var cfg = function (w, i) { return ".configure(m_probability=" + w[0][i] + ", u_probability=" + w[1][i] + ")"; };
			var plan = function (roles) {
				var p = { ids: [], phones: [], similar: [], agree: [], evidence: [], sep: {} };
				Object.keys(roles || {}).forEach(function (a) {
					var r = roles[a] || {}, cmp = r.compare || "exact";
					if (r.role === "identifier") { (types[a] === "phone" ? p.phones : p.ids).push(a); }
					else if (r.role === "similar") { p.similar.push(a); }
					else if (r.role === "agree") { p.agree.push([a, cmp]); }
					else if (r.role === "evidence") { p.evidence.push([a, cmp]); }
					if (cmp === "overlap") { p.sep[a] = r.separator || ","; }
				});
				return p;
			};
			var agreeSql = function (p) {
				return ["l.blk_seg = r.blk_seg"].concat(p.agree.map(function (x) {
					var c = x[1] === "overlap" ? "ov_" + x[0] : x[0];
					return x[1] === "overlap" ? "(l." + c + " IS NULL OR r." + c + " IS NULL OR len(list_intersect(l." + c + ", r." + c + ")) > 0)"
						: "(l." + c + " IS NULL OR r." + c + " IS NULL OR l." + c + " = r." + c + ")";
				})).join(" AND ");
			};
			var blocking = function (p, cross) {
				var cond = cross ? "l.blk_seg <> r.blk_seg" : agreeSql(p), out = p.ids.map(function (a) { return "        CustomRule(\"l." + a + " = r." + a + " AND " + cond + "\"),"; });
				if (p.phones.length) { out.push("        CustomRule(\"l.blk_phones = r.blk_phones AND " + cond + "\", arrays_to_explode=[\"blk_phones\"]),"); }
				if (p.similar.length && !cross) { out.push("        CustomRule(\"l.blk_words = r.blk_words AND " + cond + "\", arrays_to_explode=[\"blk_words\"]),"); }
				return out;
			};
			var exact = function (col, w) { w = mu(col, w); return ["        cl.CustomComparison(output_column_name=\"" + col + "\", comparison_levels=[",
				"            cll.NullLevel(\"" + col + "\"),", "            cll.ExactMatchLevel(\"" + col + "\")" + cfg(w, 0) + ",",
				"            cll.ElseLevel()" + cfg(w, 1) + ",", "        ]),"].join("\n"); };
			var overlap = function (col, w, sep) { w = mu(col, w); return ["        cl.CustomComparison(output_column_name=\"" + col + "\", comparison_levels=[  # " +
				(sep ? "values split on \"" + sep + "\"" : "the phone set"),
				"            cll.CustomLevel(\"" + col + "_l IS NULL OR " + col + "_r IS NULL OR len(" + col + "_l) = 0 OR len(" + col + "_r) = 0\").configure(is_null_level=True),",
				"            cll.CustomLevel(\"len(list_intersect(" + col + "_l, " + col + "_r)) > 0\", \"share a value\")" + cfg(w, 0) + ",",
				"            cll.ElseLevel()" + cfg(w, 1) + ",", "        ]),"].join("\n"); };
			var text = function (a) { var c = "nm_" + a, w = mu(c, W.similar), stop = (mt.stopwords || {})[a] || [];
				return ["        cl.CustomComparison(output_column_name=\"" + c + "\", comparison_levels=[  # the normalised name" +
					(stop.length ? "; common words left out of the blocking keys: " + stop.join(", ") : ""),
					"            cll.NullLevel(\"" + c + "\"),", "            cll.ExactMatchLevel(\"" + c + "\")" + cfg(w, 0) + ",",
					"            cll.CustomLevel(\"contains(' ' || " + c + "_l || ' ', ' ' || " + c + "_r || ' ') OR contains(' ' || " + c + "_r || ' ', ' ' || " + c + "_l || ' ')\", \"one contains the other\")" + cfg(w, 1) + ",",
					"            cll.JaroWinklerLevel(\"" + c + "\", 0.92)" + cfg(w, 2) + ",", "            cll.JaroWinklerLevel(\"" + c + "\", 0.8)" + cfg(w, 3) + ",",
					"            cll.ElseLevel()" + cfg(w, 4) + ",", "        ]),"].join("\n"); };
			var comparisons = function (p) {
				var out = p.ids.map(function (a) { return exact(a, W.id); });
				if (p.phones.length) { out.push(overlap("blk_phones", W.id)); }
				out = out.concat(p.similar.map(text));
				[[p.agree, W.agree], [p.evidence, W.evidence]].forEach(function (g) {
					g[0].forEach(function (x) {
						if (x[1] === "overlap") { out.push(overlap("ov_" + x[0], g[1], p.sep[x[0]])); }
						else if (x[1] === "similar") { var w = mu(x[0], W.evSimilar); out.push("        cl.JaroWinklerAtThresholds(\"" + x[0] + "\", [0.9]).configure(m_probabilities=" + JSON.stringify(w[0]) + ", u_probabilities=" + JSON.stringify(w[1]) + "),"); }
						else { out.push(exact(x[0], g[1])); }
					});
				});
				return out;
			};
			var roleLine = function (p) {
				return "#   identifiers: " + (p.ids.concat(p.phones).join(", ") || "—") + " · similar: " + (p.similar.join(", ") || "—") +
					" · must agree: " + (p.agree.map(function (x) { return x[0]; }).join(", ") || "—") + " · evidence: " + (p.evidence.map(function (x) { return x[0]; }).join(", ") || "—");
			};
			var base = plan(mt.roles), segs = mt.segments || {}, segKeys = Object.keys(segs),
				prior = (this._trWeights && this._trWeights.prior) || null,
				out = ["# " + this._t(m) + " · " + m.repo + " · " + this.text("mr.ver.short", [m.dirty && m.status === "active" ? Number(m.version) + 1 : m.version]),
					"# Built from the model's match rules, as the stream builds it (repoio-stream rules.py). Weights: " +
						(Object.keys(learned).length ? "learned by training." : "the starting weights (not trained yet)."),
					"from splink import SettingsCreator",
					"from splink.blocking_rule_library import CustomRule",
					"import splink.comparison_library as cl",
					"import splink.comparison_level_library as cll",
					"",
					roleLine(base),
					"settings = SettingsCreator(",
					"    link_type=\"dedupe_only\",  # consolidation: the repository's own records (the request check: link_only)",
					"    unique_id_column_name=\"uid\",",
					"    probability_two_random_records_match=" + (prior ? Number(prior).toPrecision(3) : "PRIOR") + ",  # " + (prior ? "learned" : "the model's configured prior"),
					"    blocking_rules_to_generate_predictions=["].concat(blocking(base, false), ["    ],", "    comparisons=["], comparisons(base),
					["    ],", "    retain_intermediate_calculation_columns=False,", ")"]);
			if (mt.segmentBy) {
				out.push("", "# Segments by " + mt.segmentBy + ": records are compared within their segment (blk_seg); " +
					(base.ids.length || base.phones.length ? "identifiers and phones are also compared across segments:" : "nothing is compared across segments."));
				if (base.ids.length || base.phones.length) { out = out.concat(blocking(base, true).map(function (l) { return "#" + l.slice(1); })); }
				segKeys.forEach(function (v) {
					var r = (segs[v] || {}).roles;
					out.push("#   " + v + ": " + (r && Object.keys(r).length ? "its own roles" : "the model's roles") + (r && Object.keys(r).length ? "\n" + roleLine(plan(r)) : ""));
				});
			}
			out.push("", "# Consolidation: " + (m.consolidation.auto ? "auto-merge >= " + this._n(m.consolidation.autoMerge) + " · " : "no auto-merge · ") + "review >= " + this._n(m.consolidation.review),
				"# Request check: stop >= " + this._n(m.requestCheck.stop) + " · flag for the approver >= " + this._n(m.requestCheck.review));
			return out.join("\n");
		},
		onSplink: function () {
			var that = this, m = this._model(), s = this._splinkText(m);
			var oDlg = new Dialog({
				title: this.text("mr.splinkTitle", [this._t(m)]), contentWidth: "48rem",
				content: [new MessageStrip({ text: this.text("mr.splinkNote"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin"),
					new TextArea({ value: s, editable: false, width: "100%", rows: 26, textDirection: "LTR" }).addStyleClass("repoioMrCode")],
				beginButton: new Button({ text: this.text("mr.copy"), icon: "sap-icon://copy", press: function () {
					try { navigator.clipboard.writeText(s).catch(function () { /* clipboard blocked */ }); } catch (e) { /* clipboard blocked */ }
					MessageToast.show(that.text("mr.t.copied"));
				} }),
				endButton: new Button({ text: this.text("common.close"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); }
			});
			this.getView().addDependent(oDlg);
			oDlg.open();
		},

		/* ---------- 6. impact: sample change requests under the active version and this draft ---------- */
		_reqResult: function (s, m) {
			var that = this, seg = this._seg(m, s.segment), rc = m.requestCheck, stop = this._eff(m, seg, "request"), worst = "passed", why = [], skipped = [];
			(s.hits || []).forEach(function (h) {
				var c = rc.checks.filter(function (x) { return x.key === h.check; })[0], cat = that._src.checkCatalog.filter(function (x) { return x.key === h.check; })[0] || {};
				if (!c || !c.on) { return; }
				if (h.exception && seg && (seg.exceptions || []).some(function (e) { return e.key === h.exception && e.on; })) { skipped.push(h); return; }
				var r = cat.kind === "score" ? (h.score >= stop ? "stopped" : h.score >= rc.review ? "review" : "passed") : c.outcome === "review" ? "review" : "stopped";
				if (r === "passed") { return; }
				why.push("• " + that.text("mr.chk." + h.check) + ": " + (that._ar() ? h.ar : h.en));
				if (r === "stopped" || worst === "passed") { worst = r; }
			});
			return { result: worst, why: why, skipped: skipped };
		},
		_samples: function () {
			var that = this, ar = this._ar(), m = this._model(), act = m && this._active(m),
				meta = Sem.GROUPS.gate;
			this.viewModel().setProperty("/mr/samples", this._src.samples.filter(function (s) { return m && s.model === m.key; }).map(function (s) {
				var d = that._reqResult(s, m), a = act ? that._reqResult(s, act) : null, seg = that._seg(m, s.segment);
				return {
					id: s.id, by: s.by, name: s.name, phonesText: s.phones.join(" · "), segText: seg ? that._t(seg) : s.template,
					activeText: a ? that.text("mr.res." + a.result) : "—", activeState: a ? meta[a.result][0] : "None", activeIcon: a ? meta[a.result][1] : "",
					draftText: that.text("mr.res." + d.result), draftState: meta[d.result][0], draftIcon: meta[d.result][1],
					changed: !!a && a.result !== d.result, highlight: meta[d.result][0],
					why: d.why.length ? d.why.join("\n") : that.text("mr.res.none", [Number(s.best).toFixed(2)]),
					note: d.skipped.length ? (ar ? s.noteAr : s.noteEn) || that.text("mr.res.exception") : ""
				};
			}));
			if (m) { this.viewModel().setProperty("/mr/m/svImpact", this._svImpact(m, act)); }
		},
		/* Golden records whose values would change under this draft's survivorship (sample counts from a simulation run). */
		_svImpact: function (m, act) {
			if (!act) { return []; }
			var that = this, sv = m.survivorship, av = act.survivorship, out = [], imp = m.impact || {}, T = this.text.bind(this),
				ruleOf = function (s, col) { var r = s.rules.filter(function (x) { return x.col === col; })[0]; return r && r.rule; },
				cnt = function (col, rule) { return (imp[col] || {})[rule] || 0; };
			sv.rules.forEach(function (r) {
				var was = ruleOf(av, r.col);
				if (was && was !== r.rule) {
					out.push({ text: that._t(that._field(r.col, m)), fromTo: T("mr.imp.ruleChange", [T("mr.rule." + was), T("mr.rule." + r.rule)]), n: cnt(r.col, r.rule) });
				}
			});
			sv.groups.forEach(function (g) {
				var was = av.groups.filter(function (x) { return x.key === g.key; })[0];
				if (was && was.rule !== g.rule) {
					out.push({ text: T("mr.grp." + g.key), fromTo: T("mr.imp.ruleChange", [T("mr.rule." + was.rule), T("mr.rule." + g.rule)]),
						n: Math.max.apply(null, g.cols.map(function (c) { return cnt(c, g.rule); })) });
				}
			});
			if (sv.priority.join() !== av.priority.join()) {
				var cols = sv.rules.filter(function (r) { return r.rule === "sourcePriority"; }).map(function (r) { return r.col; });
				out.push({ text: T("mr.sv.prio"), fromTo: T("mr.imp.ruleChange", [av.priority.map(this._srcName, this).join(" › "), sv.priority.map(this._srcName, this).join(" › ")]),
					n: cols.reduce(function (s, c) { return s + cnt(c, "sourcePriority"); }, 0) });
			}
			if (sv.dqGate !== av.dqGate) { out.push({ text: T("mr.sv.dq"), fromTo: T(sv.dqGate ? "mr.imp.on" : "mr.imp.off"), n: null }); }
			if (sv.stewardLock !== av.stewardLock) { out.push({ text: T("mr.sv.lock"), fromTo: T(sv.stewardLock ? "mr.imp.on" : "mr.imp.off"), n: null }); }
			if (sv.tieBreak !== av.tieBreak) { out.push({ text: T("mr.sv.tie"), fromTo: T("mr.imp.ruleChange", [T("mr.rule." + av.tieBreak), T("mr.rule." + sv.tieBreak)]), n: null }); }
			return out.map(function (o) {
				o.countText = o.n === null ? T("mr.imp.atRun") : T("mr.imp.count", [that._int(o.n), (o.n / Math.max(1, m.stats.golden) * 100).toFixed(1)]);
				return o;
			});
		},

		/* ---------- draft ---------- */
		onDiscard: function () {
			this._reset();
			MessageToast.show(this.text("mr.t.discarded"));
			this.router().navTo("models", { model: this._sel }, true);
			this._refresh();
		},
		_problem: function (m) {
			var c = m.consolidation, rc = m.requestCheck;
			if (!(m.attributes || []).some(function (a) { return a.type === "name"; })) { return ["attributes", "p.mr.v.noName"]; }
			if (!m.comparisons.some(function (x) { return x.on; }) || !m.blocking.length) { return ["match", "mr.v.submit"]; }
			if (c.auto && c.review >= c.autoMerge) { return ["consolidate", "mr.v.bandsSubmit"]; }
			if (rc.review >= rc.stop) { return ["gate", "mr.v.reqBandsSubmit"]; }
			if ((m.segments || []).length && !m.segmentBy) { return ["segments", "mr.v.segBy"]; }
			return null;
		},
		onSubmit: function () {
			var that = this, changed = this._w.models.filter(function (m) { return m.dirty; }),
				bad = changed.filter(function (m) { return that._problem(m); })[0];
			if (bad) {
				var p = this._problem(bad);
				this._sel = bad.key;
				this.router().navTo("models", { model: bad.key }, true);
				this.viewModel().setProperty("/mr/tab", p[0]);
				this._refresh();
				MessageBox.error(this.text(p[1], [this._t(bad)]));
				return;
			}
// Publish through the API: the model is validated, versioned and assigned to its repository; the mastering job then
			// merges the domain's raw records with it (openspec/changes/model-driven-mastering)
			sap.ui.require(["repoio/console/util/live"], function (Live) {
				that.getView().setBusy(true);
				changed.reduce(function (p, m) { return p.then(function () { return Live.saveModel(m, true); }); }, Promise.resolve()).then(function () {
					that.getView().setBusy(false);
					that._src = that.getOwnerComponent().getModel("rules").getData();
					that._reset();
					MessageToast.show(that.text("p.mr.published", [changed.length]));
					that._refresh();
				}, function (e) {
					that.getView().setBusy(false);
					MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
				});
			});
		}
	});
});
