/* The run page: why the run failed (openspec/changes/run-error-details). Mixed into JobRun.controller.js (CLAUDE.md rule 18),
   so `this` is the page's controller. */
sap.ui.define(["sap/m/MessageToast", "repoio/console/util/runError"], function (MessageToast, RunError) {
	"use strict";

	return {
		/* Reads the details of the shown run; a run opened meanwhile keeps its own */
		_fillError: function () {
			var that = this, vm = this.viewModel(), r = this._run, j = this._job, set = function (o) { if (that._run === r) { vm.setProperty("/jd/err", Object.assign({ show: true, busy: false, reason: "", where: "", log: "", note: "", rows: [] }, o)); } },
				said = function (e) { return (e && e.detail) || that.text("p.rf.failed"); };
			if (!RunError.needs(r)) { vm.setProperty("/jd/err", { show: false, rows: [] }); return; }
			if (r.dagRunId && j.dagId) {
				set({ busy: true, reason: r.error });
				RunError.log(j.dagId, r.dagRunId).then(function (x) {
					// the recorded reason is written for people; the raised error is next to where it happened
					var known = r.batchId && r.error;
					set({ reason: known ? r.error : x.reason || that.text("jr.e.noReason"), where: (x.type && x.reason ? x.type + ": " + x.reason + "\n" : "") + x.where, log: x.log,
						note: x.cut ? that.text("jr.e.cut") : x.log ? "" : that.text("jr.e.noLog") });
					if (!known && x.reason) { vm.setProperty("/jd/run/errorText", x.reason); }
				}, function (e) { set({ reason: r.error, note: that.text("jr.e.noAirflow", [said(e)]) }); });
			} else if (r.batchId) {
				set({ busy: true, reason: r.status === "failed" ? r.error : "" });
				RunError.rows(r.batchId, this.lang() === "ar").then(function (rows) { set({ reason: r.status === "failed" ? r.error : "", rows: rows, rowsTitle: that.text("jr.e.rows", [that.fmt.num(rows.length)]) }); },
					function (e) { set({ reason: r.error, note: said(e) }); });
			}
		},
		onCopyError: function () {
			var that = this, e = this.viewModel().getProperty("/jd/err"), text = [e.reason, e.where, e.log].filter(Boolean).join("\n\n");
			navigator.clipboard.writeText(text).then(function () { MessageToast.show(that.text("jr.e.copied")); }, function () { MessageToast.show(that.text("jr.e.notCopied")); });
		}
	};
});
