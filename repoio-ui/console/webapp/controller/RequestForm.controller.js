sap.ui.define([
	"repoio/console/util/live",
	"repoio/console/controller/TemplateStudio.controller",
	"repoio/console/util/templates",
	"repoio/console/util/requests",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/VBox", "sap/m/HBox", "sap/m/Title", "sap/m/Text", "sap/m/Label", "sap/m/Input", "sap/m/Button", "sap/m/Dialog",
	"sap/m/ObjectStatus", "sap/m/MessagePopover", "sap/m/MessageItem", "sap/ui/core/Icon",
	"sap/ui/layout/Grid", "sap/ui/layout/GridData",
	"repoio/console/util/templatesLive"
], function (Live, TemplateStudio, Tpl, Req, JSONModel, MessageToast, MessageBox, VBox, HBox, Title, Text, Label, Input, Button, Dialog,
	ObjectStatus, MessagePopover, MessageItem, Icon, Grid, GridData, Tpls) {
	"use strict";

	var bare = function (o) { return Object.assign({ renderType: "Bare" }, o || {}); },
		STEP_ICON = { review: "sap-icon://role", approval: "sap-icon://approvals", apply: "sap-icon://badge", writeback: "sap-icon://upload-to-cloud" };

	/* The request form (J3). It reuses the template studio's renderer — the same widgets, cascades, conditions, tables and
	   uploads the author previewed — on the published template version. Submitting creates the change request; in the
	   product the change request API validates again on the server and records template and workflow versions. */
	return TemplateStudio.extend("repoio.console.controller.RequestForm", {
		onInit: function () {
			this._m = new JSONModel({ pLang: this.lang() });
			this.getView().setModel(this._m, "ts");
			this.getView().setModel(new JSONModel({ errors: [], dup: { state: "idle" }, flow: [], head: [] }), "rf");
			this.router().getRoute("newRequest").attachPatternMatched(this._onRfMatched, this);
		},
		_rf: function () { return this.getView().getModel("rf"); },
		_D: function () { return this.getOwnerComponent().getModel("requests").getData(); },
		_onRfMatched: function (oEvent) {
			var that = this, a = oEvent.getParameter("arguments"), q = a["?query"] || {}, C = this.getOwnerComponent();
			Promise.all([C.getModel("templates").dataLoaded(), C.getModel("workflows").dataLoaded(), C.getModel("requests").dataLoaded(), this.data().dataLoaded(), C.bundleReady]).then(function () {
				var T = that._T(), t = Req.template(T, a.id), wf = t && Req.workflow(T, C.getModel("workflows").getData(), t.id).use;
				// Only a published template with a published workflow can be requested from (J3 edge case: the catalog explains why not)
				if (!t || t.status !== "published" || !wf || T.grants.indexOf(t.domain) < 0) { that.router().navTo("catalog", {}, true); return; }
				// the choices of the form's lists, for the template's domain and system
				Tpls.values(T, Tpls.listsOf(t), t.domain, t.target).then(function () { that._open(t, wf, q.record); });
			});
		},
		_open: function (t, wf, recId) {
			var T = this._T(), ar = this.lang() === "ar", that = this, w = {};
			["en", "ar", "descEn", "descAr", "sections", "settings", "domain", "type", "target", "accountType", "origin", "customFields"].forEach(function (k) { w[k] = Tpl.clone(t[k] === undefined ? "" : t[k]); });
			w.customFields = w.customFields || [];
			this._t = t; this._w = w; this._wf = wf;
			this.S = new Tpl.Studio(T, t.domain);
			this.S.setCustom(w.customFields, w.sections);
			this._m.setProperty("/pLang", this.lang());
			this._resetValues();
			this._rec = null;
			var type = T.types.filter(function (x) { return x.key === t.type; })[0] || {}, d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === t.domain; })[0],
				sf = this._scopeField(), m = this._rf();
			m.setData({
				name: ar ? t.ar : t.en, desc: ar ? t.descAr : t.descEn, typeIcon: type.icon, errors: [], errCount: "",
				dupOn: t.type === "create" && !!t.settings.matchCheck, dup: { state: "idle" },
				dupScope: this.text("ts.p.matchScope2"),
				wfText: this.text("rf.flow.sub", [ar ? wf.ar : wf.en, wf.version]),
				facts: (d ? this.domainName(d) : t.domain) + " · " + this.text("ts.type." + t.type) + " · " + this._sysName(t.target),
				head: [
					{ label: this.text("cr.c.domain"), value: d ? this.domainName(d) : t.domain, icon: d && d.icon, state: "None" },
					{ label: this.text("cat.f.type"), value: this.text("ts.type." + t.type), icon: type.icon, state: "None" },
					{ label: this.text("rf.target"), value: this._sysName(t.target), icon: "sap-icon://it-system", state: "None" }
				].concat(sf ? [{ label: this.L(sf), value: this.S.scoped(w) ? (w.accountType ? this._valText(this._scopeList(), w.accountType) : this.text("ts.scopeAll")) : this.text("rf.scopeOnForm"),
					icon: this.S.scoped(w) ? "sap-icon://locked" : "sap-icon://edit", state: this.S.scoped(w) ? "Information" : "None" }] : []).concat([
					{ label: this.text("rf.version"), value: "v" + t.version, icon: "sap-icon://history", state: "None" }
				])
			});
			// The steps the request will run, with who acts and their SLA (ADR-0019: the SLA belongs to the step's owner)
			m.setProperty("/flow", Req.steps(this._D(), t, wf).map(function (s) {
				var human = Req.isHuman(s);
				return { icon: STEP_ICON[s.kind], person: human ? s.owner : "", team: human ? "· " + (ar ? s.teamAr : s.teamEn) : "",
					name: s.kind === "apply" ? that.text("cr.step.apply") : s.kind === "writeback" ? that.text("cr.step.writeback", [that._sysName(s.system)]) : (ar ? s.ar : s.en),
					sub: human ? (s.slaH ? that.text("rf.flow.sla", [s.slaH]) : that.text("p.noSla")) : that.text("rf.flow.auto") };
			}));
			// Expected duration: the SLAs of the human steps added up (if every step meets its SLA)
			var slaH = Req.steps(this._D(), t, wf).filter(Req.isHuman).reduce(function (a, s) { return a + (s.slaH || 0); }, 0);
			m.setProperty("/expected", slaH ? this.text("rf.flow.expected", [slaH < 24 ? this.text("rf.h", [slaH]) : (slaH === 24 ? this.text("rf.d1") : this.text("rf.d", [Math.round(slaH / 24 * 10) / 10]))]) : "");
			var rec = recId && (T.records[t.domain] || []).filter(function (r) { return r.id === recId; })[0];
			this._draftKey = "repoio-rf-draft-" + t.id + (recId ? "-" + recId : "");
			if (rec && type.target) { this._applyRecord(rec); } else if (recId && type.target) {
				// a record the console did not read at start: ask the API for it (the golden list pages from the server)
				var that2 = this, list = T.records[t.domain] || (T.records[t.domain] = []);
				this._renderPreview();
				Live.formRecord(t.domain, recId).then(function (r) {
					if (!list.some(function (x) { return x.id === r.id; })) { list.push(r); }
					if (that2._t === t) { that2._applyRecord(r); }
				}, function () { MessageToast.show(that2.text("rf.t.recordOpen", [recId])); });
			} else { this._renderPreview(); }
			// A draft saved earlier on this browser for this template (and record) can be restored
			var dr = this.store(this._draftKey);
			m.setProperty("/draft", dr && dr.values ? { at: dr.at, text: this.text("rf.draft.found", [dr.at]) } : null);
			m.setProperty("/savedText", "");
			this._progress(true);
			this.byId("rfPage").setHeaderExpanded(true);
		},
		/* After every change: how many required fields are left, the draft autosave, and — once every required field is
		   filled — the duplicate check, which runs by itself (not while the requester is still typing) */
		_progress: function (noSave) {
			var that = this, m = this._rf(), res = this.S.testSubmit(this._w, this._pv, this._rec),
				left = res.errors.filter(function (e) { return ["ts.v.required", "ts.v.target", "ts.v.cell", "ts.v.attach"].indexOf(e.key) > -1; }).length;
			m.setProperty("/left", left);
			m.setProperty("/leftText", left ? this.text(left === 1 ? "rf.left1" : "rf.left", [left]) : this.text("rf.leftNone"));
			m.setProperty("/dupWait", this.text(left === 1 ? "rf.dup.wait1" : "rf.dup.wait", [left]));
			clearTimeout(this._dupT);
			if (this._rf().getProperty("/dupOn") && !left && m.getProperty("/dup/state") === "idle") {
				this._dupT = setTimeout(function () { if (!that._rf().getProperty("/left") && that._rf().getProperty("/dup/state") === "idle") { that._dup(); } }, 400);
			}
			if (!noSave) {
				clearTimeout(this._saveT);
				this._saveT = setTimeout(function () { that._saveDraft(); }, 600);
			}
		},
		_saveDraft: function () {
			var d = new Date(), at = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
			this.store(this._draftKey, { at: at, values: Tpl.clone(this._pv || {}), record: this._rec ? this._rec.id : null });
			this._rf().setProperty("/savedText", this.text("rf.draft.saved", [at]));
			return at;
		},
		onDraftRestore: function () {
			var dr = this.store(this._draftKey);
			if (dr && dr.values) { this._pv = Tpl.clone(dr.values); this._rf().setProperty("/dup", { state: "idle" }); this._renderPreview(); this._progress(true); }
			this._rf().setProperty("/draft", null);
		},
		onDraftDiscard: function () { try { localStorage.removeItem(this._draftKey); } catch (e) { /* storage blocked */ } this._rf().setProperty("/draft", null); },
		/* Any change makes an earlier duplicate check stale */
		_set: function (path, v) {
			TemplateStudio.prototype._set.apply(this, arguments);
			this._turn = (this._turn || 0) + 1;
			if (this._rf().getProperty("/dup/state") !== "idle") { this._rf().setProperty("/dup", { state: "idle" }); }
			this._progress();
		},
		_applyRecord: function (r) {
			TemplateStudio.prototype._applyRecord.apply(this, arguments);
			this._rf().setProperty("/dup", { state: "idle" });
			if (this._draftKey) { this._progress(true); }
		},
		/* The form itself: the studio's renderer without the preview chrome */
		_renderPreview: function () {
			var that = this, box = this.byId("rfForm"), w = this._w, lang = this._m.getProperty("/pLang"), type = this.S.type[this._t.type] || {};
			if (!box) { return; }
			box.destroyItems();
			var form = new VBox(bare()).addStyleClass("repoioTsForm repoioRfFormInner");
			if (type.target) {
				var r = this._rec;
				form.addItem(new VBox(bare({ items: [
					new Label({ text: this._pt("ts.pv.target"), required: true }),
					new Input({ width: "100%", valueHelpOnly: true, showValueHelp: true, value: r ? (lang === "ar" ? r.name : (r.nameEn || r.name)) + " · " + r.id : "",
						placeholder: this._pt("ts.pv.pick"), valueHelpRequest: this._pickRecord.bind(this) })
				] })).addStyleClass("repoioTsPvTarget"));
				if (!r) {
					form.addItem(new Text({ text: this.text("rf.pickFirst") }).addStyleClass("repoioUmMuted repoioRfPickFirst"));
					box.addItem(form);
					return;
				}
			}
			w.sections.forEach(function (s) {
				if (s.cond && !that.S.isShown(s, that._pv)) { return; }
				var grid = new Grid({ defaultSpan: "XL6 L6 M12 S12", hSpacing: 1, vSpacing: 0.5 }).addStyleClass("repoioTsPvGrid");
				s.fields.forEach(function (c) {
					if (!that.S.isShown(c, that._pv)) { return; }
					var d = that.S.def(c.path) || {}, wide = ["array", "attachment", "longtext"].indexOf(d.type) >= 0 || that.S.widget(c) === "textarea" || that.S.widget(c) === "radio";
					var ctl = that._ctl(c, d, null, lang), help = c.help && (lang === "ar" ? c.help.ar : c.help.en);
					var cell = new VBox(bare({ items: [new Label({ text: that.L(c.path, null, lang), required: that.S.isRequired(c, that._pv), labelFor: ctl.getId ? ctl.getId() : undefined, wrapping: true }), ctl]
						.concat(help ? [new Text({ text: help }).addStyleClass("repoioMuted repoioTsHelp")] : []) })).addStyleClass("repoioTsPvCell");
					if (wide) { cell.setLayoutData(new GridData({ span: "XL12 L12 M12 S12" })); }
					grid.addContent(cell);
				});
				if (!grid.getContent().length) { return; }
				form.addItem(new VBox(bare({ items: [new Title({ text: lang === "ar" ? s.ar : s.en, level: "H4" }), grid] })).addStyleClass("repoioTsPvSec"));
			});
			form.addItem(new Text({ text: this.text("rf.note", [this._sysName(w.target)]) }).addStyleClass("repoioMuted repoioTsPvNote"));
			box.addItem(form);
		},

		/* ---------- duplicate check ---------- */
		/* The registry compares the chosen fields with the golden records (server side); an answer for older values is dropped */
		_dup: function () {
			var that = this, m = this._rf(), ar = this.lang() === "ar", d = this._t.domain, turn = this._turn = (this._turn || 0) + 1;
			return Tpls.check(this._t.id, this._values()).then(function (o) {
				return Promise.all(o.matches.map(function (x) {
					return Live.formRecord(d, x.masterId).catch(function () { return { id: x.masterId, name: x.masterId }; });
				})).then(function (recs) {
					if (that._turn !== turn) { return; }
					if (o.errors.length) { that._showErrors(o.errors.map(function (e) { return that.L(e.path) + ": " + (ar ? e.messageAr : e.message); })); }
					if (!o.matches.length) { m.setProperty("/dup", { state: o.duplicatesChecked ? "none" : "off" }); return; }
					m.setProperty("/dup", {
						state: "found", choice: -1, reason: "", reasonState: "None", resolved: false, canChange: true, target: recs[0].id,
						headText: that.text("rf.dup.found", [recs.length]), sameText: that.text("rf.dup.same", [recs[0].id]),
						items: recs.map(function (r, i) {
							return { id: r.id, request: false, name: ar ? r.name : (r.nameEn || r.name), sub: "",
								whyText: that.text("rf.dup.why", [o.matches[i].fields.map(function (k) { return that.L(k); }).join(ar ? "، " : ", ")]) };
						})
					});
				});
			}).catch(function (e) { m.setProperty("/dup", { state: "off" }); MessageToast.show(e.detail || that.text("p.rf.failed")); });
		},
		onDupCheck: function () { this._dup(); },
		onDupChoice: function (oEvent) {
			var i = oEvent.getParameter("selectedIndex"), m = this._rf(), that = this;
			m.setProperty("/dup/choice", i);
			if (i === 1) {
				var id = m.getProperty("/dup/target");
				MessageBox.confirm(this.text("rf.dup.switchQ", [id]), { onClose: function (a) {
					if (a === MessageBox.Action.OK) { that.router().navTo("catalog", { "?query": { record: id } }); } else { m.setProperty("/dup/choice", -1); }
				} });
				return;
			}
			this.onDupReason();
		},
		onDupReason: function () {
			var m = this._rf(), ok = m.getProperty("/dup/choice") === 0 && (m.getProperty("/dup/reason") || "").trim().length >= 10;
			m.setProperty("/dup/resolved", ok);
			m.setProperty("/dup/reasonState", ok || !(m.getProperty("/dup/reason") || "") ? "None" : "Warning");
		},
		onDupOpen: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("rf").getObject();
			var repo = !o.request && Live.repoOfRecord(o.id);
			if (o.request) { this.router().navTo("request", { id: o.id }); } else if (repo) { this.router().navTo("goldenRecord", { repo: repo, id: o.id }); } else { MessageToast.show(this.text("rf.t.recordOpen", [o.id])); }
		},

		/* ---------- submit ---------- */
		onErrors: function (oEvent) {
			var that = this, src = oEvent.getSource();
			if (this._ePop) { this._ePop.destroy(); }
			this._ePop = new MessagePopover({ items: this._rf().getProperty("/errors").map(function (e) { return new MessageItem({ type: "Error", title: e }); }) });
			this.getView().addDependent(this._ePop);
			setTimeout(function () { that._ePop.openBy(src); }, 0);
		},
		onSubmit: function (oEvent) {
			var that = this, m = this._rf(), res = this.S.testSubmit(this._w, this._pv, this._rec),
				errs = res.errors.map(function (e) { return that._msg(e); });
			m.setProperty("/errors", errs);
			m.setProperty("/errCount", String(errs.length));
			if (errs.length) { MessageToast.show(this.text("rf.t.errors", [errs.length])); this._showErrors(errs); return; }
			// The duplicate check runs before every submit; a flagged match must be resolved first (J3 step 4)
			var ready = !m.getProperty("/dupOn") || m.getProperty("/dup/state") !== "idle" ? Promise.resolve() : this._dup();
			ready.then(function () {
				if (m.getProperty("/dup/state") === "found" && !m.getProperty("/dup/resolved")) { MessageToast.show(that.text("rf.t.dupFirst")); return; }
				that._create();
			});
		},
		/* What the request carries: everything filled in; for a change or a deactivation only what differs from the record */
		_values: function () {
			var pv = Tpl.clone(this._pv || {}), rec = this._rec, out = {}, none = function (v) { return v === undefined || v === null || v === ""; };
			Object.keys(pv).forEach(function (k) {
				if (!rec || rec[k] === undefined && !none(pv[k]) || rec[k] !== undefined && String(pv[k]) !== String(rec[k]) && !(none(pv[k]) && none(rec[k]))) { out[k] = pv[k]; }
			});
			return out;
		},
		_showErrors: function (errs) {
			var that = this, m = this._rf();
			m.setProperty("/errors", errs);
			m.setProperty("/errCount", String(errs.length));
			this.onErrors({ getSource: function () { return that.byId("rfPage").getFooter().getContent()[0]; } });
		},
		_create: function () {
			var that = this, t = this._t, wf = this._wf, rec = this._rec, m = this._rf();
			m.setProperty("/busy", true);
			Live.createRequest(t, this._values(), rec ? rec.id : null, m.getProperty("/dup/resolved") ? m.getProperty("/dup/reason").trim() : "").then(function (cr) {
				m.setProperty("/busy", false);
				that.onDraftDiscard();
				that._done(cr.crNumber, t, wf);
			}).catch(function (e) {
				m.setProperty("/busy", false);
				// someone added the same record since the form's check: show it and let the requester decide
				if (e.code === "possible_duplicate") { that._dup(); }
				that._showErrors([e.detail || that.text("p.rf.failed")].concat((e.errors || []).map(function (x) { return that.L(x.path) + ": " + (that.lang() === "ar" && x.messageAr ? x.messageAr : x.message); })));
			});
		},
		_done: function (crId, t, wf) {
			var that = this, D = this._D(), r = { id: crId, step: 0, stepStarted: D.now, status: "inApproval" }, now = D.now;
			var steps = Req.steps(D, t, wf), s = steps[0], due = Req.sla(r, steps, now).due;
			var dlg = new Dialog({ title: this.text("rf.done.title"), type: "Message", state: "Success", contentWidth: "30rem",
				content: [new VBox(bare({ items: [
					new Text({ text: r.id, textDirection: "LTR" }).addStyleClass("repoioRfDoneId"),
					new Text({ text: this.text("rf.done.text", [this.lang() === "ar" ? wf.ar : wf.en, wf.version]) }),
					new Text({ text: Req.isHuman(s) ? this.text(due ? "rf.done.next" : "rf.done.nextOpen", [this.lang() === "ar" ? s.ar : s.en, this.personLabel(s.owner), due]) : this.text("rf.done.auto") }).addStyleClass("sapUiTinyMarginTop"),
					new Text({ text: this.text("rf.done.audit", [t.id, t.version, wf.id, wf.version]) }).addStyleClass("repoioUmMuted sapUiTinyMarginTop")
				] }))],
				beginButton: new Button({ text: this.text("rf.done.open"), type: "Emphasized", press: function () { dlg.close(); that.router().navTo("request", { id: crId }); } }),
				endButton: new Button({ text: this.text("rf.done.another"), press: function () { dlg.close(); that.router().navTo("catalog"); } }),
				afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
		},
		onSaveDraft: function () { this._saveDraft(); MessageToast.show(this.text("rf.t.draft")); },
		onCancel: function () { this.router().navTo("catalog"); }
	});
});
