/*
 * Shared helpers for the job runs pages (J10): formatting, status colours, the
 * "Open in Airflow" popover and the governed replay request dialog.
 * In the product these read the runs API; here they read model/runs.json.
 */
sap.ui.define([
	"sap/m/Popover", "sap/m/VBox", "sap/m/HBox", "sap/m/Label", "sap/m/Text", "sap/m/Button", "sap/m/MessageStrip",
	"sap/m/MessageToast", "sap/m/Dialog", "sap/m/RadioButtonGroup", "sap/m/RadioButton", "sap/m/Input", "sap/m/TextArea",
	"sap/ui/layout/form/SimpleForm", "sap/ui/core/Title", "repoio/console/util/people",
	"repoio/console/util/semantic"
], function (Popover, VBox, HBox, Label, Text, Button, MessageStrip, MessageToast, Dialog, RadioButtonGroup, RadioButton,
	Input, TextArea, SimpleForm, CoreTitle, people, Sem) {
	"use strict";

	var MONTHS = {
		en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
		ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]
	};
	var STATE = Sem.GROUPS.outcome;
	var KIND_ICON = { ingest: "sap-icon://download-from-cloud", push: "sap-icon://upload-to-cloud", stream: "sap-icon://process", dq: "sap-icon://quality-issue", hk: "sap-icon://wrench" };
	// Soft semantic tints, the same family as BaseController.colors.
	var COLOR = { succeeded: "#5fae7c", succeededWithFailures: "#e3a256", failed: "#df7a7a", timedOut: "#df7a7a", running: "#89b4e3", queued: "#b4bac0", skipped: "#d5dadd", canceled: "#b4bac0" };

	function parse(s) { return s ? new Date(s.replace(" ", "T")) : null; }
	function pad(n) { return (n < 10 ? "0" : "") + n; }

	var H = {
		COLOR: COLOR,
		parse: parse,
		date: function (s, lang) {
			var d = parse(s);
			if (!d) { return "—"; }
			var t = pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
			return lang === "ar" ? d.getDate() + " " + MONTHS.ar[d.getMonth()] + " " + d.getFullYear() + " " + t
				: MONTHS.en[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear() + " " + t;
		},
		short: function (d, lang) {
			return (lang === "ar" ? d.getDate() + " " + MONTHS.ar[d.getMonth()] : MONTHS.en[d.getMonth()] + " " + d.getDate()) + " " + pad(d.getHours()) + ":00";
		},
		dur: function (sec) {
			if (sec === null || sec === undefined) { return "—"; }
			return pad(Math.floor(sec / 3600)) + ":" + pad(Math.floor(sec % 3600 / 60)) + ":" + pad(sec % 60);
		},
		state: function (s) { return (STATE[s] || STATE.pending)[0]; },
		icon: function (s) { return (STATE[s] || STATE.pending)[1]; },
		kindIcon: function (k) { return KIND_ICON[k] || "sap-icon://process"; },
		kindText: function (c, k) { return c.text("jr.kind." + (k === "push" ? "push" : k)); },
		finished: function (s) { return ["running", "queued"].indexOf(s) < 0; },
		person: function (n, lang) { var p = people.get(n); return p && lang === "en" ? p.en : n; },
		params: function (o) { return Object.keys(o || {}).map(function (k) { return k + "=" + o[k]; }).join(", "); },
		msg: function (c, key, args, lang) {
			return c.text(key, (args || []).map(function (a) { return H.person(a, lang); }));
		},

		/* Error code -> the place where it is fixed (J9 connection, model version, governed replay). */
		fixFor: function (c, code, job) {
			var conn = job.conn || "";
			if (!code || !c.text("jr.fix." + code) || c.text("jr.fix." + code) === "jr.fix." + code) { return null; }
			return { code: code, text: c.text("jr.fix." + code, [conn]) };
		},
		runFix: function (c, code, job, run, lang) {
			if ((code === "AUTH_TOKEN_EXPIRED" || code === "SOURCE_TIMEOUT") && job.conn) { c.router().navTo("connections", { conn: job.conn }); }
			else if (code === "SCHEMA_DRIFT") { MessageToast.show(c.text("jr.t.modelVersion", ["SeriesISSN", job.entity])); c.navKey("modelsRules"); }
			else { H.requestReplay(c, job, run); }
		},

		/* Airflow deep link. The base URL belongs to the Airflow connection (Connections, J9);
		   the prototype has none, so it shows the link template instead of opening it. */
		airflowPath: function (job, run, task) {
			var p = "${AIRFLOW_BASE_URL}/dags/" + job.dagId + "/runs/" + encodeURIComponent(run.dagRunId);
			return task ? p + "/tasks/" + task : p;
		},
		/* Run now (openspec/changes/console-run-now): starts a pull DAG in Airflow through repoio-service, with an
		   optional number of records. A turned-off DAG is turned on only after the user agrees (its schedule starts). */
		runNow: function (c, dagId, title, fnDone, preset) {
			var oNum = new Input({ type: "Number", width: "100%", placeholder: c.text("jr.rn.allPh"), value: preset ? String(preset) : "" }),
				go = function (turnOn, oDlg) {
					var n = oNum.getValue().trim(), max = n === "" ? null : Number(n);
					if (max !== null && (!(max >= 0) || Math.floor(max) !== max)) {
						oNum.setValueState("Error").setValueStateText(c.text("jr.rn.bad"));
						return;
					}
					oDlg.setBusy(true);
					sap.ui.require(["repoio/console/util/api", "sap/m/MessageBox"], function (api, MessageBox) {
						api.post("api/v1/jobs/" + encodeURIComponent(dagId) + "/runs", { maxRecords: max, turnOn: !!turnOn }).then(function (res) {
							var r = res.body || {};
							oDlg.setBusy(false); oDlg.close();
							MessageToast.show(c.text(r.turnedOn ? "jr.rn.startedOn" : "jr.rn.started", [title]));
							if (fnDone) { fnDone(r); }
						}, function (e) {
							oDlg.setBusy(false);
							if (e && e.code === "dag_paused") {
								MessageBox.confirm(c.text("jr.rn.paused"), { actions: [c.text("jr.rn.turnOn"), MessageBox.Action.CANCEL],
									emphasizedAction: c.text("jr.rn.turnOn"), onClose: function (a) { if (a === c.text("jr.rn.turnOn")) { go(true, oDlg); } } });
								return;
							}
							MessageBox.error((e && e.detail) || c.text("p.rf.failed"));
						});
					});
				},
				oDlg = new Dialog({
					title: c.text("jr.rn.title", [title]), contentWidth: "26rem",
					content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
						new Label({ text: c.text("jr.rn.records") }), oNum,
						new Text({ text: c.text("jr.rn.hint") }).addStyleClass("repoioUmMuted")
					] })],
					beginButton: new Button({ text: c.text("jr.a.runNow"), type: "Emphasized", press: function () { go(false, oDlg); } }),
					endButton: new Button({ text: c.text("common.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); }
				});
			c.getView().addDependent(oDlg);
			oDlg.open();
		},

		openAirflow: function (c, oSource, job, run, task) {
			if (job.orch !== "airflow") {
				MessageToast.show(c.text("jr.af.notAirflow", [c.text("jr.orch." + job.orch)]));
				return;
			}
			// A live run carries its Airflow address: open the run (or its task) there
			if (run && /^https?:\/\//.test(run.logUrl || "")) {
				window.open(run.logUrl + (task ? "/tasks/" + encodeURIComponent(task) : ""), "_blank", "noopener");
				return;
			}
			var sPath = H.airflowPath(job, run, task),
				fnRow = function (l, v) {
					return new VBox({ items: [new Label({ text: l }), new Text({ textDirection: "LTR" }).setText(v).addStyleClass("repoioMono")] }).addStyleClass("sapUiTinyMarginBottom");
				},
				oPop = new Popover({
					title: c.text("jr.af.title"), placement: "Bottom", contentWidth: "26rem",
					content: [new VBox({ items: [
						fnRow(c.text("jr.af.dag"), job.dagId),
						fnRow(c.text("jr.af.run"), run.dagRunId),
						task ? fnRow(c.text("jr.af.task"), task) : new Text({ visible: false }),
						fnRow(c.text("jr.af.url"), sPath),
						new MessageStrip({ text: c.text("jr.af.note"), type: "Information", showIcon: true }).addStyleClass("sapUiTinyMarginTop")
					] }).addStyleClass("sapUiSmallMargin")],
					endButton: new Button({ text: c.text("jr.af.copy"), icon: "sap-icon://copy", press: function () {
						try { navigator.clipboard.writeText(sPath); } catch (e) { /* clipboard blocked */ }
						MessageToast.show(c.text("jr.af.copied")); oPop.close();
					} }),
					afterClose: function () { oPop.destroy(); }
				});
			c.getView().addDependent(oPop);
			oPop.openBy(oSource);
		},

		/* Run again: a pull run starts its DAG again with the same number of records; an upload is uploaded again from
		   Connections (openspec/changes/p1-trial). */
		requestReplay: function (c, job, run) {
			if (!job || job.orch !== "airflow" || !job.dagId) { MessageToast.show(c.text("jr.t.notAirflowRun")); c.router().navTo("connections"); return; }
			var max = run && run.params && /^first (\d+) records$/.exec(run.params.file || "");
			H.runNow(c, job.dagId, c.lang() === "ar" ? job.title_ar : job.title_en, function () { H.reloadRuns(); }, max ? Number(max[1]) : null);
		},
		/* Stop a running or queued pull run in Airflow (POST /api/v1/jobs/{dag}/runs/{run}/stop) */
		stop: function (c, job, run, fnDone) {
			if (!job || job.orch !== "airflow" || !job.dagId || !run || !run.dagRunId) { MessageToast.show(c.text("jr.t.notAirflowRun")); return; }
			sap.ui.require(["repoio/console/util/api", "sap/m/MessageBox"], function (api, MessageBox) {
				MessageBox.confirm(c.text("jr.t.stopConfirm", [run.id]), { onClose: function (a) {
					if (a !== MessageBox.Action.OK) { return; }
					api.post("api/v1/jobs/" + encodeURIComponent(job.dagId) + "/runs/" + encodeURIComponent(run.dagRunId) + "/stop", {}).then(function () {
						MessageToast.show(c.text("jr.t.stopped", [run.id]));
						H.reloadRuns(); if (fnDone) { fnDone(); }
					}, function (e) { MessageBox.error((e && e.detail) || c.text("p.rf.failed")); });
				} });
			});
		},
		/* Turn a pull job's schedule off or on in Airflow (POST /api/v1/jobs/{dag}/pause) */
		pause: function (c, job, paused, fnDone) {
			if (!job || !job.dagId) { MessageToast.show(c.text("jr.t.notAirflowRun")); return; }
			sap.ui.require(["repoio/console/util/api", "sap/m/MessageBox"], function (api, MessageBox) {
				api.post("api/v1/jobs/" + encodeURIComponent(job.dagId) + "/pause", { paused: !!paused }).then(function () {
					job.paused = !!paused;
					MessageToast.show(c.text(paused ? "jr.t.paused" : "jr.t.resumed", [c.lang() === "ar" ? job.title_ar : job.title_en]));
					H.reloadRuns(); if (fnDone) { fnDone(); }
				}, function (e) { MessageBox.error((e && e.detail) || c.text("p.rf.failed")); });
			});
		},
		reloadRuns: function () {
			sap.ui.require(["repoio/console/util/live"], function (Live) { setTimeout(function () { Live.reload("runs"); }, 3000); });
		}
	};
	return H;
});
