/* Change requests (J3, J4, ADR-0015, ADR-0019, ADR-0020, ADR-0021) — a stand-in, in the prototype, for the change request API.
   In the product the requests, their workflow state, SLA clocks and write-back commands live in the control plane and the
   API returns only the domains the caller's role grants; the console shows what it receives. Nothing here decides a business
   rule of its own: steps come from the workflow, the SLA from the step, the write-back outcome from the write-back command. */
sap.ui.define([], function () {
	"use strict";

	var OPEN = ["draft", "inApproval", "sentBack", "applying", "waiting", "conflict", "failed"],
		STATUS = {
			draft: ["None", "sap-icon://document"], inApproval: ["Information", "sap-icon://pending"], sentBack: ["Warning", "sap-icon://undo"],
			applying: ["Information", "sap-icon://synchronize"], waiting: ["Warning", "sap-icon://past"],
			conflict: ["Error", "sap-icon://alert"], failed: ["Error", "sap-icon://error"],
			applied: ["Success", "sap-icon://sys-enter-2"], rejected: ["Error", "sap-icon://decline"],
			cancelled: ["None", "sap-icon://cancel"], wbCancelled: ["None", "sap-icon://cancel"]
		},
		/* A request sent back to its requester has two working days to come back */
		SENT_BACK_H = 48,
		DUE_SOON_H = 4;

	var parse = function (s) { var p = String(s || "").replace("T", " ").split(/[- :]/).map(Number); return new Date(p[0], (p[1] || 1) - 1, p[2] || 1, p[3] || 0, p[4] || 0); },
		pad = function (n) { return (n < 10 ? "0" : "") + n; },
		fmt = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };

	var R = {
		OPEN: OPEN,
		STATUS: STATUS,
		parse: parse,
		fmt: fmt,
		isOpen: function (r) { return OPEN.indexOf(r.status) >= 0; },
		hours: function (a, b) { return (parse(b) - parse(a)) / 36e5; },
		addHours: function (s, h) { return fmt(new Date(parse(s).getTime() + h * 36e5)); },

		template: function (T, id) { return T.templates.filter(function (t) { return t.id === id; })[0]; },
		/* The template a request shows with: its own, or every attribute of the model when it was made without one */
		templateOf: function (T, r) { return this.template(T, r.template) || (T.fallback || {})[r.domain + ":" + r.tplType]; },
		/* The workflow a request from this template runs: the published workflow whose Template step names it (ADR-0015 §1e).
		   Workflows not yet published are returned apart, so the catalog can say why a template cannot be used yet. */
		workflow: function (T, W, tplId) {
			var lib = (W && W.workflows) || [], out = { use: null, pending: [] };
			(T.workflows || []).filter(function (w) { return (w.templates || []).indexOf(tplId) >= 0; }).forEach(function (w) {
				var d = lib.filter(function (x) { return x.id === w.id; })[0] || {}, o = Object.assign({}, w, { status: d.status || "published", version: d.version || "v1" });
				if (o.status === "published") { if (!out.use) { out.use = o; } } else if (o.status !== "retired") { out.pending.push(o); }
			});
			return out;
		},
		/* Every step of the workflow: its human steps, then the system steps the engine adds — apply to the golden record (not
		   for a custom template that records a request only) and write back to the target system when the workflow does. */
		steps: function (D, tpl, wf) {
			var out = ((D.flows || {})[wf.id] || []).map(function (s) { return Object.assign({}, s); });
			if (tpl && tpl.origin !== "custom") { out.push({ key: "apply", kind: "apply", system: "repoio" }); }
			if (wf.writeback) { out.push({ key: "writeback", kind: "writeback", system: wf.writeback }); }
			return out;
		},
		isHuman: function (s) { return !!s && (s.kind === "review" || s.kind === "approval"); },
		/* Who holds the request now. The SLA owner is the step's owner and stays with them on delegation (ADR-0019). */
		holder: function (r, steps) {
			var s = steps[r.step];
			if (r.status === "sentBack") { return { person: r.requester, slaOwner: r.requester, kind: "requester" }; }
			if (r.status === "conflict" || r.status === "failed") { return { person: r.assignee || r.requester, slaOwner: r.assignee || r.requester, kind: "review" }; }
			if (r.status === "inApproval" && this.isHuman(s)) { return { person: r.assignee || s.owner, slaOwner: s.owner, delegated: !!r.assignee && r.assignee !== s.owner, kind: "step" }; }
			return { person: null, slaOwner: null, kind: "system" };
		},
		/* The SLA clock of the current human task: on track, due soon (< 4 h) or overdue */
		sla: function (r, steps, now) {
			var s = steps[r.step], h = null;
			if (r.status === "sentBack") { h = SENT_BACK_H; } else if (r.status === "inApproval" && this.isHuman(s)) { h = s.slaH; }
			else if (r.status === "conflict" || r.status === "failed") { h = 24; }
			if (h === null || !r.stepStarted) { return { state: "none" }; }
			var due = this.addHours(r.stepStarted, h), left = this.hours(now, due);
			return { state: left < 0 ? "overdue" : left < DUE_SOON_H ? "dueSoon" : "onTrack", due: due, left: left, total: h };
		},
		/* "2 d 3 h", "5 h", "40 min" */
		dur: function (h, T) {
			var m = Math.round(Math.abs(h) * 60), d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
			if (d) { return T("cr.d.dh", [d, hh]); }
			if (hh) { return T("cr.d.h", [hh]); }
			return T("cr.d.m", [Math.max(1, mm)]);
		},
		/* Needs attention: a write-back the system cannot finish on its own, or a task past its SLA */
		attention: function (r, sla) { return r.status === "conflict" || r.status === "failed" || sla.state === "overdue"; },
		newId: function (D) {
			var n = D.requests.reduce(function (a, r) { var x = Number(String(r.id).split("-")[2]) || 0; return Math.max(a, x); }, 0);
			return "CR-2026-" + (n + 1);
		},

		/* ---- transitions (the change request API in the product; audited there) ---- */
		event: function (r, who, now, ev, extra) { r.history = r.history || []; r.history.push(Object.assign({ at: now, who: who, ev: ev }, extra || {})); },
		approve: function (r, steps, who, now, note) {
			var s = steps[r.step];
			this.event(r, who, now, "approved", { step: s.key, note: note || undefined, onBehalf: who !== s.owner ? s.owner : undefined });
			r.assignee = null; r.delegatedBy = null;
			r.step++;
			r.stepStarted = now;
			// The last human step done: the change is applied to the golden record, then written back (ADR-0020 §6)
			if (!this.isHuman(steps[r.step])) {
				r.status = steps[r.step] ? "applying" : "applied";
				if (!steps[r.step]) { r.closed = now; }
			}
		},
		/* The holder hands the task to a colleague; the SLA stays with the step's owner (ADR-0019). Handing it back to the owner clears it. */
		delegate: function (r, steps, who, to, now, note) {
			var s = steps[r.step];
			this.event(r, who, now, "delegated", { step: s.key, to: to, note: note || undefined });
			r.assignee = to === s.owner ? null : to; r.delegatedBy = to === s.owner ? null : who;
		},
		reject: function (r, steps, who, now, note) {
			this.event(r, who, now, "rejected", { step: (steps[r.step] || {}).key, note: note });
			r.status = "rejected"; r.closed = now;
		},
		sendBack: function (r, steps, who, now, note) {
			this.event(r, who, now, "sentBack", { step: (steps[r.step] || {}).key, note: note });
			r.status = "sentBack"; r.stepStarted = now; r.step = 0; r.assignee = null;
		},
		resubmit: function (r, who, now, note) {
			this.event(r, who, now, "resubmitted", { note: note || undefined });
			r.status = "inApproval"; r.step = 0; r.stepStarted = now;
		},
		cancel: function (r, who, now, note) { this.event(r, who, now, "cancelled", { note: note || undefined }); r.status = "cancelled"; r.closed = now; },
		/* Write-back conflict (ADR-0021 §4): write anyway (audited override, with the fresh ETag), keep the source system's
		   value (the write-back is cancelled; the source change flows in through ingestion), or send back */
		resolveConflict: function (r, who, now, choice, note) {
			if (choice === "write") {
				this.event(r, who, now, "override", { note: note });
				r.status = "applying"; r.stepStarted = now; r.wb.attempts = (r.wb.attempts || 0) + 1; r.wb.override = true;
			} else if (choice === "keep") {
				this.event(r, who, now, "keptSource", { note: note });
				r.status = "wbCancelled"; r.closed = now;
			} else {
				this.event(r, who, now, "sentBack", { note: note });
				r.status = "sentBack"; r.step = 0; r.stepStarted = now;
			}
			r.assignee = null;
		},
		/* Prototype only: what the system does after the last approval — apply to the golden record, then write back —
		   played out in a few seconds so the page shows each state. In the product the survivorship job and the write-back
		   dispatcher do this and report back through changes.<entity> and the write-back command. */
		play: function (r, steps, now, onStep) {
			var that = this;
			if (r._playing || r.status !== "applying") { return; }
			r._playing = true;
			var tick = function () {
				if (r.status !== "applying") { r._playing = false; return; }
				var s = steps[r.step];
				if (s && s.kind === "apply") {
					that.event(r, "system", now, "applied");
					r.step++;
					if (steps[r.step]) { that.event(r, "system", now, "writing"); r.wb = r.wb || { system: steps[r.step].system, attempts: 0 }; r.wb.attempts = Math.max(1, r.wb.attempts || 0); }
					else { r.status = "applied"; r.closed = now; r._playing = false; }
				} else {
					that.event(r, "system", now, "written");
					r.status = "applied"; r.closed = now; r._playing = false;
				}
				onStep();
				if (r._playing) { setTimeout(tick, 2500); }
			};
			setTimeout(tick, 2500);
		},
		/* Write-back failed on a business error: retry after the data was fixed, or cancel the write-back */
		resolveFailed: function (r, who, now, choice, note) {
			if (choice === "retry") {
				this.event(r, who, now, "retry", { note: note || undefined });
				r.status = "applying"; r.stepStarted = now; r.wb.attempts = (r.wb.attempts || 0) + 1;
			} else {
				this.event(r, who, now, "wbCancelledEv", { note: note });
				r.status = "wbCancelled"; r.closed = now;
			}
			r.assignee = null;
		}
	};
	return R;
});
