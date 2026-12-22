sap.ui.define([
	"repoio/console/util/live",
	"repoio/console/controller/BaseController",
	"repoio/console/util/templates",
	"repoio/console/util/requests",
	"sap/ui/model/json/JSONModel",
	"sap/m/MessageToast",
	"sap/m/Dialog", "sap/m/Button", "sap/m/TextArea", "sap/m/Text", "sap/m/Label", "sap/m/VBox", "sap/m/Select", "sap/ui/core/Item",
	"repoio/console/util/templatesLive"
], function (Live, BaseController, Tpl, Req, JSONModel, MessageToast, Dialog, Button, TextArea, Text, Label, VBox, Select, Item, Tpls) {
	"use strict";

	var SLA = { onTrack: ["Success", "sap-icon://time-entry-request"], dueSoon: ["Warning", "sap-icon://alarm"], overdue: ["Error", "sap-icon://alert"], none: ["None", ""] },
		STEP_ICON = { review: "sap-icon://role", approval: "sap-icon://approvals", apply: "sap-icon://badge", writeback: "sap-icon://upload-to-cloud" },
		EV_ICON = { submitted: "sap-icon://paper-plane", resubmitted: "sap-icon://redo", approved: "sap-icon://accept", rejected: "sap-icon://decline",
			sentBack: "sap-icon://undo", delegated: "sap-icon://forward", applied: "sap-icon://badge", writing: "sap-icon://upload-to-cloud",
			written: "sap-icon://sys-enter-2", conflict: "sap-icon://alert", failed: "sap-icon://error", waiting: "sap-icon://past",
			retry: "sap-icon://refresh", override: "sap-icon://warning", keptSource: "sap-icon://cancel", wbCancelledEv: "sap-icon://cancel", cancelled: "sap-icon://cancel" };

	/* A change request (J4). In the product: the change request API (state, values, audit), the workflow service (steps, holder,
	   SLA) and the write-back command (ADR-0021). Actions here change the page's model for the session. */
	return BaseController.extend("repoio.console.controller.Request", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ can: {} }), "rq");
			this.router().getRoute("request").attachPatternMatched(this._onMatched, this);
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_D: function () { return this.getOwnerComponent().getModel("requests").getData(); },
		_onMatched: function (oEvent) {
			var that = this, id = oEvent.getParameter("arguments").id, C = this.getOwnerComponent();
			Promise.all([C.getModel("templates").dataLoaded(), C.getModel("workflows").dataLoaded(), C.getModel("requests").dataLoaded(), this.data().dataLoaded(), C.bundleReady]).then(function () {
				var r = that._D().requests.filter(function (x) { return x.id === id; })[0], T = that._T(), t = r && Req.templateOf(T, r);
				// The API answers only for granted domains
				if (!r || !t || T.grants.indexOf(t.domain) < 0) { that.router().navTo("openRequests", {}, true); return; }
				that._id = id;
				that._render();
				// the names of the coded values, from the template's reference lists
				Tpls.values(T, Tpls.listsOf(t), t.domain, t.target).then(function (x) { if (x.length && that._id === id) { that._render(); } });
				// The request's append-only history from GET /api/v1/changeRequests/{id}/history
				Promise.all([Live.history(id), Live.comments(id)]).then(function () { if (that._id === id) { that._render(); } });
				that.byId("rqOp").setSelectedSection(null);
			});
		},
		_sysName: function (k) { return k ? (this._T().systemNames || {})[k] || k : this.text("p.noTarget"); },
		_valText: function (list, code) {
			var v = ((this._T().refLists[list] || {}).values || []).filter(function (x) { return x.code === String(code); })[0];
			return v ? (this.lang() === "ar" ? v.ar : v.en) : String(code);
		},
		/* A value as a reader sees it: list labels, record names, rows of a table, attachment names */
		_fmt: function (S, path, v, arrayPath) {
			var that = this, d = S.def(path, arrayPath) || {}, T = this._T(), ar = this.lang() === "ar";
			if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) { return "—"; }
			if (path === "attachments") { return v.map(function (a) { var k = T.attachKinds.filter(function (x) { return x.key === a.kind; })[0]; return (k ? (ar ? k.ar : k.en) + ": " : "") + a.name; }).join("\n"); }
			if (d.type === "array") {
				return v.map(function (row, i) {
					return (i + 1) + ". " + (d.columns || []).filter(function (c) { return row[c.path] !== undefined && row[c.path] !== ""; })
						.map(function (c) { return that._fmt(S, c.path, row[c.path], path); }).join(" · ");
				}).join("\n");
			}
			if (d.list) { return [].concat(v).map(function (x) { return that._valText(d.list, x); }).join(ar ? "، " : ", "); }
			if (d.type === "bool") { return this.text(v ? "common.yes" : "common.no"); }
			if (d.type === "record") {
				var rec = (T.records[S.domain] || []).filter(function (x) { return x.id === v; })[0];
				return rec ? (ar ? rec.name : (rec.nameEn || rec.name)) + " · " + v : String(v);
			}
			if (d.type === "number" && typeof v === "number") { return v.toLocaleString("en-US"); }
			return String(v);
		},
		_render: function () {
			var that = this, T = this._T(), D = this._D(), ar = this.lang() === "ar", me = T.me, r = D.requests.filter(function (x) { return x.id === that._id; })[0],
				t = Req.templateOf(T, r) || { domain: r.domain, type: r.tplType, sections: [], settings: {}, customFields: [] }, wf = (T.workflows || []).filter(function (w) { return w.id === r.workflow; })[0] || { id: r.workflow, en: r.workflow, ar: r.workflow, writeback: "" },
				W = (this.getOwnerComponent().getModel("workflows").getProperty("/workflows") || []).filter(function (w) { return w.id === r.workflow; })[0] || {},
				steps = Req.steps(D, t, wf), h = Req.holder(r, steps), sla = Req.sla(r, steps, D.now), st = Req.STATUS[r.status], ss = SLA[sla.state],
				S = new Tpl.Studio(T, t.domain), type = T.types.filter(function (x) { return x.key === t.type; })[0] || {}, d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === t.domain; })[0],
				TT = this.text.bind(this), sys = this._sysName(wf.writeback || t.target), open = Req.isOpen(r);
			S.setCustom(t.customFields, t.sections);
			this._r = r; this._steps = steps;
			var m = this.getView().getModel("rq"), holderMe = h.person === me, sod = holderMe && r.requester === me && r.status === "inApproval";
			// Steps: done, current, to come (the request's own history says who did each one and when)
			var doneBy = {}; (r.history || []).forEach(function (e) { if (e.ev === "approved" && e.step) { doneBy[e.step] = e; } else if (e.ev === "applied") { doneBy.apply = e; } else if (e.ev === "written") { doneBy.writeback = e; } });
			var stepRows = steps.map(function (s, i) {
				var state = !open && r.status !== "applied" && r.status !== "wbCancelled" ? (i < r.step ? "done" : i === r.step ? "stopped" : "todo")
					: r.status === "applied" || i < r.step ? "done" : i === r.step ? (["conflict", "failed"].indexOf(r.status) >= 0 ? "blocked" : r.status === "waiting" ? "paused" : r.status === "sentBack" ? "todo" : "current") : "todo";
				if (r.status === "wbCancelled") { state = i < r.step ? "done" : i === r.step ? "stopped" : "todo"; }
				var human = Req.isHuman(s), e = doneBy[s.key], sub = "";
				if (state === "done" && e) { sub = TT("rq.step.doneAt", [e.at]); }
				else if (state === "blocked" || (state === "paused" && !human)) { sub = TT("rq.step.since", [r.stepStarted]); }
				else if (state === "current" && human) { sub = sla.due ? TT("or.due", [sla.due]) : ""; }
				else if (state === "todo" && human) { sub = TT("rf.flow.sla", [s.slaH]); }
				return { state: state, stateText: TT("rq.ss." + state), icon: STEP_ICON[s.kind],
					name: s.kind === "apply" ? TT("cr.step.apply") : s.kind === "writeback" ? TT("cr.step.writeback", [that._sysName(s.system)]) : (ar ? s.ar : s.en),
					person: human ? (state === "done" && e ? e.who : i === r.step && r.assignee ? r.assignee : s.owner) : "", sub: sub };
			});
			// Process flow: the request lane, then a lane per step; one card per lane says who acted, when, and how it ended
			var at = function (ev, step) { var e = (r.history || []).filter(function (x) { return x.ev === ev && (!step || x.step === step); }).pop(); return e; },
				rej = at("rejected"), sentBack = r.status === "sentBack", sbe = at("sentBack"), PS = function (k) { return that.personLabel(k); },
				pfLanes = [{ title: TT("rq.pf.request"), icon: "sap-icon://request", state: sentBack ? "paused" : r.status === "cancelled" ? "stopped" : "done" }],
				pfNodes = [{ lane: 0, title: r.id, sub: ar ? t.ar : t.en, statusState: sentBack ? "Warning" : r.status === "cancelled" ? "None" : "Success",
					statusIcon: sentBack ? "sap-icon://undo" : r.status === "cancelled" ? "sap-icon://cancel" : "sap-icon://paper-plane",
					status: sentBack ? TT("rq.pf.sentBack") : r.status === "cancelled" ? TT("cr.st.cancelled") : TT("rq.pf.submitted"),
					lines: sentBack ? [PS(r.requester) + " · " + TT("or.due", [sla.due || ""]), sbe ? TT("rq.pf.by", [PS(sbe.who), sbe.at]) : ""] : [PS(r.requester), r.submitted] }];
			steps.forEach(function (s, i) {
				var row = stepRows[i], human = Req.isHuman(s), e = s.kind === "apply" ? at("applied") : s.kind === "writeback" ? at("written") : doneBy[s.key],
					st = row.state, node = { lane: i + 1, title: row.name, sub: row.person ? PS(row.person) + (human ? " · " + (ar ? s.teamAr : s.teamEn) : "") : TT("rq.system"), lines: [] };
				pfLanes.push({ title: row.name, icon: STEP_ICON[s.kind], state: rej && rej.step === s.key ? "blocked" : st });
				if (rej && rej.step === s.key) { node.status = TT("cr.st.rejected"); node.statusState = "Error"; node.statusIcon = "sap-icon://decline"; node.lines = [TT("rq.pf.by", [PS(rej.who), rej.at])]; }
				else if (st === "done") { node.status = TT(human ? "rq.pf.approved" : s.kind === "apply" ? "rq.pf.applied" : "rq.pf.written"); node.statusState = "Success"; node.statusIcon = "sap-icon://sys-enter-2"; node.lines = [e ? e.at : ""]; }
				else if (st === "blocked") { node.status = TT("cr.st." + r.status); node.statusState = "Error"; node.statusIcon = r.status === "conflict" ? "sap-icon://alert" : "sap-icon://error"; node.lines = [TT("rq.step.since", [r.stepStarted])]; }
				else if (st === "paused") { node.status = TT("cr.st.waiting"); node.statusState = "Warning"; node.statusIcon = "sap-icon://past"; node.lines = [TT("rq.step.since", [(r.wb || {}).waitingSince || r.stepStarted])]; }
				else if (st === "current") { node.status = TT(human ? "rq.pf.inApproval" : "rq.pf.inProcess"); node.statusState = "Information"; node.statusIcon = human ? "sap-icon://pending" : "sap-icon://synchronize"; node.lines = human && sla.due ? [TT("or.due", [sla.due])] : [r.stepStarted]; }
				else if (st === "stopped") { node.status = TT("rq.ss.stopped"); node.statusState = "None"; node.statusIcon = "sap-icon://cancel"; }
				else { node.status = TT("rq.pf.planned"); node.statusState = "None"; node.statusIcon = "sap-icon://appointment-2"; node.planned = true; node.lines = human ? [TT("rf.flow.sla", [s.slaH])] : [TT("rf.flow.auto")]; }
				// Delegation shows on the step it happened in: who handed the task to whom, when, why, and that the SLA stays with the owner
				var dl = (r.history || []).filter(function (x) { return x.ev === "delegated" && (x.step === s.key || (!x.step && i === r.step)); });
				node.deleg = dl.map(function (x, j) {
					var active = st === "current" && j === dl.length - 1 && r.assignee === x.to, back = x.to === s.owner, note = ar ? (x.noteAr || x.note) : (x.noteEn || x.note);
					return { title: TT(back ? "rq.pf.dlBack" : "rq.pf.dlTitle"), sub: TT(back ? "rq.pf.handedBack" : "rq.pf.delegated", [PS(x.who), PS(x.to)]),
						status: TT(back ? "rq.pf.dlBack" : active ? "rq.pf.dlActive" : "rq.pf.dlDone"), statusState: active ? "Information" : "None",
						statusIcon: back ? "sap-icon://undo" : "sap-icon://forward", lines: [x.at, note ? "“" + note + "”" : "", active ? TT("or.slaOwner", [PS(s.owner)]) : ""] };
				});
				if (st === "done" && human && e && (e.onBehalf || (e.who !== s.owner && dl.length))) { node.lines.push(TT("rq.pf.onBehalf", [PS(e.onBehalf || s.owner)])); }
				pfNodes.push(node);
			});
			// Values: what a create request carries, or the fields a change request changes
			var isChange = !!r.changes, values;
			if (isChange) {
				values = r.changes.map(function (c) {
					var custom = S.isCustom(c.path), to = ar || c.toEn === undefined ? c.to : c.toEn;
					return { label: S.label(c.path, that.lang()), tag: custom ? TT("rq.tag.custom") : "", from: c.from === null ? "—" : that._fmt(S, c.path, c.from), to: that._fmt(S, c.path, to),
						highlight: c.from === null ? "Information" : "Warning" };
				});
			} else {
				values = S.fields(t).filter(function (x) { return r.values && r.values[x.cfg.path] !== undefined; }).map(function (x) {
					return { label: S.label(x.cfg.path, that.lang()), tag: S.isCustom(x.cfg.path) ? TT("rq.tag.custom") : "", from: "", to: that._fmt(S, x.cfg.path, r.values[x.cfg.path]), highlight: "None" };
				});
				if (S.scoped(t) && t.accountType && !(r.values || {})[S.scopeField(t.target)]) { values.unshift({ label: S.label(S.scopeField(t.target), this.lang()), tag: TT("rq.tag.fixed"), from: "", to: this._valText((S.def(S.scopeField(t.target)) || {}).list, t.accountType), highlight: "None" }); }
			}
			// Duplicate check outcome
			var mt = r.match || { state: "none" }, dupMap = { clear: ["Success", "sap-icon://sys-enter-2"], notDuplicate: ["Warning", "sap-icon://duplicate"], none: ["None", "sap-icon://hint"] };
			// Write-back
			var wb = r.wb || {}, wbOn = !!wf.writeback && (r.step >= steps.length - 1 || ["applying", "waiting", "conflict", "failed", "applied", "wbCancelled"].indexOf(r.status) >= 0) && r.status !== "rejected" && r.status !== "cancelled",
				wbStatus = { applying: [r.step === steps.length - 1 ? TT("rq.wb.writing", [sys]) : TT("rq.wb.applying"), "Information", "sap-icon://synchronize"],
					waiting: [TT("rq.wb.waiting", [sys]), "Warning", "sap-icon://past"], conflict: [TT("rq.wb.conflict", [sys]), "Error", "sap-icon://alert"],
					failed: [TT("rq.wb.failed", [sys]), "Error", "sap-icon://error"], applied: [TT("rq.wb.done", [sys]), "Success", "sap-icon://sys-enter-2"],
					wbCancelled: [TT("rq.wb.cancelled"), "None", "sap-icon://cancel"] }[r.status] || [TT("rq.wb.later", [sys]), "None", "sap-icon://upload-to-cloud"];
			var banner = "", bannerType = "Information";
			if (r.status === "sentBack" && r.requester === me) { banner = TT("rq.b.sentBackMine"); bannerType = "Warning"; }
			else if (holderMe && r.status === "inApproval" && !sod) { banner = h.delegated ? TT("rq.b.delegated", [this.personLabel(h.slaOwner)]) : TT("rq.b.yours"); }
			else if (holderMe && (r.status === "conflict" || r.status === "failed")) { banner = TT("rq.b.wbYours"); bannerType = "Warning"; }
			m.setData({
				id: r.id, name: ar ? r.name : (r.nameEn || r.name), record: r.record, status: r.status,
				statusText: TT("cr.st." + r.status), statusState: st[0], statusIcon: st[1], sod: sod, banner: banner, bannerType: bannerType,
				holder: h.person || "", holderText: open ? TT("or.withSystem") : TT("rq.closed", [r.closed || ""]),
				holderSub: h.delegated ? TT("or.slaOwner", [this.personLabel(h.slaOwner)]) : h.kind === "requester" ? TT("rq.withRequester") : "",
				slaText: sla.state === "none" ? (r.status === "waiting" ? TT("or.sla.paused") : open ? TT("or.sla.system") : "—") : sla.state === "overdue" ? TT("or.sla.over", [Req.dur(-sla.left, TT)]) : TT("or.sla.left", [Req.dur(sla.left, TT)]),
				slaState: ss[0], slaIcon: ss[1], slaSub: sla.due ? TT("rq.slaSub", [sla.due, sla.total]) : "",
				tplText: (ar ? t.ar : t.en) + (r.template ? " · v" + r.tplVersion : ""), whereText: (d ? this.domainName(d) : t.domain) + " · " + TT("ts.type." + t.type) + " · " + this._sysName(t.target),
				wfText: (ar ? wf.ar : wf.en) + " · " + (r.wfVersion || W.version || "v1"), wfSub: TT("rq.wfSub", [steps.filter(Req.isHuman).length, wf.writeback ? this._sysName(wf.writeback) : TT("rq.noWb")]),
				requester: r.requester, submittedText: TT("rq.submitted", [r.submitted]),
				steps: stepRows, pfLanes: pfLanes, pfNodes: pfNodes,
				valuesTitle: TT(isChange ? "rq.s.changes" : "rq.s.values"), valuesHint: TT(isChange ? "rq.changesHint" : "rq.valuesHint", [sys]), isChange: isChange,
				newCol: TT(isChange ? "rq.c.proposed" : "rq.c.value"), values: values,
				// What the approver decides on, right under the progress: the first changes (or values), the rest in the section below
				summary: values.slice(0, 4).map(function (v) { return { label: v.label, from: isChange && v.from !== "—" ? v.from : "", to: v.to, added: isChange && v.from === "—" }; }),
				summaryTitle: TT(isChange ? "rq.sum.changes" : "rq.sum.values", [values.length]), summaryMore: values.length > 4 ? TT("rq.sum.more", [values.length - 4]) : "",
				comments: (r.comments || []).map(function (c) { return { who: c.who, at: c.at, text: c.text }; }),
				commentsTitle: TT("rq.cm.title", [(r.comments || []).length]),
				dupOn: !!t.settings.matchCheck, dupText: TT("rq.dup." + mt.state, [mt.by ? this.personLabel(mt.by) : ""]), dupState: dupMap[mt.state][0], dupIcon: dupMap[mt.state][1],
				dupNote: mt.state === "notDuplicate" ? "“" + (ar ? (mt.noteAr || mt.note) : (mt.noteEn || mt.note)) + "”" : "",
				dupItems: (mt.candidates || []).map(function (c) { return { id: c.id, name: ar ? c.name : (c.nameEn || c.name), why: (c.why || []).map(function (k) { return S.label(k, that.lang()); }).join(" · ") }; }),
				wbOn: wbOn, wbTitle: TT("rq.wbTitle", [sys]), wbText: wbStatus[0], wbState: wbStatus[1], wbIcon: wbStatus[2],
				wbSub: wb.attempts ? TT("rq.wb.attempts", [wb.attempts]) + (wb.override ? " · " + TT("rq.wb.overridden") : "") + (wb.waitingSince ? " · " + TT("rq.wb.since", [wb.waitingSince]) : "") : "",
				wbMessage: r.status === "conflict" ? TT("rq.wb.conflictMsg", [sys, wb.changedBy || sys, wb.changedAt || ""]) : r.status === "failed" ? (wb.code ? wb.code + " · " : "") + (ar ? wb.messageAr : wb.messageEn) + " " + TT("rq.wb.notRetried")
					: r.status === "waiting" ? (ar ? wb.messageAr : wb.messageEn) + " " + TT("rq.wb.resumes") : "",
				nowCol: TT("rq.c.now", [sys]), keepText: TT("rq.wb.keep", [sys]),
				conflict: (wb.conflict || []).map(function (c) { return { label: S.label(c.path, that.lang()), read: that._fmt(S, c.path, c.read), now: that._fmt(S, c.path, c.now), approved: that._fmt(S, c.path, c.approved) }; }),
				auditLine: TT(r.template ? "rq.audit" : "rq.auditPlain", [r.template, r.tplVersion, r.workflow, r.wfVersion || W.version || "v1"]),
				history: (r.history || []).slice().reverse().map(function (e) {
					var s = steps.filter(function (x) { return x.key === e.step; })[0], stepName = s ? (s.kind === "apply" ? TT("cr.step.apply") : ar ? s.ar : s.en) : "";
					return { who: e.who, at: e.at, icon: EV_ICON[e.ev] || "sap-icon://history",
						text: TT("rq.ev." + e.ev, [stepName, sys, e.to ? that.personLabel(e.to) : ""]), note: ar ? (e.noteAr || e.note || "") : (e.noteEn || e.note || "") };
				}),
				can: {
					approve: holderMe && r.status === "inApproval",
					delegate: holderMe && r.status === "inApproval" && Req.isHuman(steps[r.step]),
					resubmit: r.requester === me && r.status === "sentBack",
					withdraw: r.requester === me && (r.status === "inApproval" || r.status === "sentBack"),
					conflict: holderMe && r.status === "conflict",
					failed: holderMe && r.status === "failed"
				}
			});
			void type;
		},
		_api: function (action, note, toastKey) {
			var that = this, id = this._r.id;
			Live.act(id, action, note).then(function () { return Live.history(id); }).then(function () {
				MessageToast.show(that.text(toastKey, [id]));
				if (that._id === id) { that._render(); }
			}).catch(function (e) {
				sap.ui.require(["sap/m/MessageBox"], function (MessageBox) {
					MessageBox.error(e.status === 412 ? that.text("p.rq.stale") : (e.detail || "") + ((e.errors || [])[0] ? " — " + e.errors[0].message : ""));
				});
				Live.reload("requests").then(function () { if (that._id === id) { that._render(); } });
			});
		},
		_refresh: function () {
			var that = this, r = this._r;
			this.getOwnerComponent().getModel("requests").refresh(true);
			this._render();
			Req.play(r, this._steps, this._D().now, function () {
				that.getOwnerComponent().getModel("requests").refresh(true);
				if (that._id === r.id) { that._render(); }
			});
		},
		/* A short dialog for the decision; a comment is required to reject, send back or override */
		_ask: function (title, label, required, btn, fn) {
			var that = this, ta = new TextArea({ width: "100%", rows: 3, growing: true, liveChange: function () { ok.setEnabled(!required || ta.getValue().trim().length >= 5); } }),
				ok = new Button({ text: btn, type: "Emphasized", enabled: !required, press: function () { dlg.close(); fn(ta.getValue().trim()); } }),
				dlg = new Dialog({ title: title, contentWidth: "28rem", content: [new VBox({ renderType: "Bare", items: [new Label({ text: label, required: required, labelFor: ta.getId() }), ta] }).addStyleClass("sapUiSmallMargin")],
					beginButton: ok, endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
			void that;
		},
		onApprove: function () {
			var that = this, D = this._D(), me = this._T().me;
			this._ask(this.text("rq.approve"), this.text("rq.q.comment"), false, this.text("rq.approve"), function (note) {
				that._api("approve", note, "rq.t.approved");
				void D; void me;
			});
		},
		/* Hand the task to a colleague. In the product the delegate must hold the step's role in the domain and the workflow
		   service suggests one (ADR-0019); the prototype lists the directory minus the holder and the requester (SoD). */
		/* Discussion: questions and answers on the request. Conversation only — it never approves, changes values or moves the
		   workflow, and the audit trail stays the record (CLAUDE.md §6.16). */
		onComment: function (oEvent) {
			var txt = (oEvent.getParameter("value") || "").trim(), that = this, id = this._id, box = oEvent.getSource();
			if (!txt) { return; }
			Live.comments(id, txt).then(function () { if (that._id === id) { that._render(); } }, function (e) { box.setValue(txt); MessageToast.show(e.detail || that.text("p.rf.failed")); });
		},
		onDelegate: function () {
			MessageToast.show(this.text("p.rq.m7")); return; // eslint-disable-line no-unreachable
			var that = this, D = this._D(), me = this._T().me, r = this._r, s = this._steps[r.step],
				U = this.getOwnerComponent().getModel("users").getProperty("/employees") || [], teamOf = function (n) { return (U.filter(function (x) { return x.name === n; })[0] || {}).team; },
				// Suggested delegate: the step owner's team first, then the fewest open tasks in hand. In the product the workflow
				// service suggests it from roles, load and leave (ADR-0019); people decide.
				T = this._T(), load = {};
			(D.requests || []).forEach(function (q) {
				if (!Req.isOpen(q)) { return; }
				var t2 = Req.templateOf(T, q), w2 = t2 && (T.workflows || []).filter(function (w) { return w.id === q.workflow; })[0];
				if (!w2) { return; }
				var hp = Req.holder(q, Req.steps(D, t2, w2)).person; if (hp) { load[hp] = (load[hp] || 0) + 1; }
			});
			var ownTeam = teamOf(s.owner),
				emps = U.filter(function (x, k, a) { return x.name !== me && x.name !== r.requester && a.findIndex(function (y) { return y.name === x.name; }) === k; })
					.sort(function (a, b) { return ((b.team === ownTeam) - (a.team === ownTeam)) || ((load[a.name] || 0) - (load[b.name] || 0)); }),
				best = emps[0],
				sel = new Select({ width: "100%", forceSelection: true, showSecondaryValues: true, items: emps.map(function (x) {
					return new Item({ key: x.name, text: that.personLabel(x.name) + (x.name === s.owner ? " · " + that.text("rq.dl.owner") : "") + (x === best ? " · " + that.text("rq.dl.suggested") : ""),
						additionalText: that.text("rq.dl.load", [load[x.name] || 0]) });
				}) }),
				ta = new TextArea({ width: "100%", rows: 3, growing: true }),
				dlg = new Dialog({ title: this.text("rq.delegate"), contentWidth: "28rem",
					content: [new VBox({ renderType: "Bare", items: [new Label({ text: this.text("rq.dl.to"), required: true, labelFor: sel.getId() }), sel,
						new Label({ text: this.text("rq.q.comment"), labelFor: ta.getId() }).addStyleClass("sapUiSmallMarginTop"), ta,
						new Text({ text: this.text(best.team === ownTeam ? "rq.dl.why" : "rq.dl.why2", [this.personLabel(best.name), load[best.name] || 0]) }).addStyleClass("sapUiTinyMarginTop repoioUmMuted"),
						new Text({ text: this.text("rq.dl.hint", [this.personLabel(s.owner)]) }).addStyleClass("sapUiSmallMarginTop")] }).addStyleClass("sapUiSmallMargin")],
					beginButton: new Button({ text: this.text("rq.delegate"), type: "Emphasized", press: function () {
						var to = sel.getSelectedKey(); dlg.close();
						Req.delegate(r, that._steps, me, to, D.now, ta.getValue().trim());
						MessageToast.show(that.text("rq.t.delegated", [r.id, that.personLabel(to)])); that._refresh();
					} }),
					endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			this.getView().addDependent(dlg);
			dlg.open();
		},
		onReject: function () {
			var that = this, D = this._D(), me = this._T().me;
			this._ask(this.text("rq.reject"), this.text("rq.q.reason"), true, this.text("rq.reject"), function (note) {
				that._api("reject", note, "rq.t.rejected"); void D; void me;
			});
		},
		onSendBack: function () {
			MessageToast.show(this.text("p.rq.m7")); return;
			var that = this, D = this._D(), me = this._T().me; // eslint-disable-line no-unreachable
			this._ask(this.text("rq.sendBack"), this.text("rq.q.what"), true, this.text("rq.sendBack"), function (note) {
				Req.sendBack(that._r, that._steps, me, D.now, note); MessageToast.show(that.text("rq.t.sentBack", [that._r.id])); that._refresh();
			});
		},
		onResubmit: function () {
			MessageToast.show(this.text("p.rq.m7")); return;
			var that = this, D = this._D(), me = this._T().me; // eslint-disable-line no-unreachable
			this._ask(this.text("rq.resubmit"), this.text("rq.q.changed"), true, this.text("rq.resubmit"), function (note) {
				Req.resubmit(that._r, me, D.now, note); MessageToast.show(that.text("rq.t.resubmitted", [that._r.id])); that._refresh();
			});
		},
		onWithdraw: function () {
			var that = this, D = this._D(), me = this._T().me;
			this._ask(this.text("rq.withdraw"), this.text("rq.q.comment"), false, this.text("rq.withdraw"), function (note) {
				that._api("withdraw", note, "rq.t.withdrawn"); void D; void me;
			});
		},
		onConflict: function (oEvent) {
			var that = this, D = this._D(), me = this._T().me, choice = oEvent.getSource().data("choice"), sys = this._sysName((this._r.wb || {}).system);
			this._ask(oEvent.getSource().getText(), this.text("rq.q.conflict." + choice, [sys]), true, oEvent.getSource().getText(), function (note) {
				Req.resolveConflict(that._r, me, D.now, choice, note); MessageToast.show(that.text("rq.t.conflict." + choice, [sys])); that._refresh();
			});
		},
		onFailed: function (oEvent) {
			var that = this, D = this._D(), me = this._T().me, choice = oEvent.getSource().data("choice");
			this._ask(oEvent.getSource().getText(), this.text("rq.q.failed." + choice), choice === "cancel", oEvent.getSource().getText(), function (note) {
				Req.resolveFailed(that._r, me, D.now, choice, note); MessageToast.show(that.text("rq.t.failed." + choice)); that._refresh();
			});
		},
		/* The golden record the request changes, in the repository that holds it */
		onRecord: function () {
			var id = this._r.record, repo = Live.repoOfRecord(id);
			if (repo) { this.router().navTo("goldenRecord", { repo: repo, id: id }); } else { MessageToast.show(this.text("rf.t.recordOpen", [id])); }
		},
		onConnections: function () { this.router().navTo("connections"); },
		onBackToList: function () { this.router().navTo("openRequests"); }
	});
});
