sap.ui.define([
	"repoio/console/util/liveFormat"
], function (F) {
	"use strict";
	/* Data jobs: console uploads (ingest batches) and Airflow pull runs as the page's jobs and runs (split from
	   util/live.js, CLAUDE.md rule 18). */
	var local = F.local, dur = F.dur, hash8 = F.hash8, NAME = F.NAME, SOURCE_NAMES = F.SOURCE_NAMES;

	/* A source upload or a pull run as an orchestrator run of its job (Data jobs). Messages are what the control plane
	   knows of the run (ingest_batch and its row errors); the full log is the Airflow run (logUrl). */
	function run(b) {
		var at = local(b.submitted_at), end = b.finished_at ? local(b.finished_at) : "",
			pull = b.channel === "pull", status = b.status === "failed" ? "failed" : b.status !== "published" ? "running" : b.rejected_rows ? "succeededWithFailures" : "succeeded",
			src = pull ? "CorporateAccountCollection" : b.file_name || b.channel, tgt = "raw." + b.domain, url = b.run_url || "",
			msgs = [{ ts: at, cat: "info", key: "jr.m.started", args: [pull ? "pull" : "upload"], detail: url }];
		if (pull && b.file_name) { msgs.push({ ts: at, cat: "info", key: "jr.m.limit", args: [b.file_name], detail: "" }); }
		if (b.total_rows) { msgs.push({ ts: end || at, cat: "info", key: "jr.m.batch", args: [String(b.id).slice(0, 8), b.total_rows, pull ? "SAP C4C" : b.file_name || b.channel], detail: "" }); }
		if (b.accepted_rows) { msgs.push({ ts: end || at, cat: "info", key: "jr.m.publish", args: [b.accepted_rows, tgt], detail: "" }); }
		if (b.rejected_rows) { msgs.push({ ts: end || at, cat: "warning", key: "jr.m.rejected", args: [b.rejected_rows], detail: "" }); }
		if (b.error) { msgs.push({ ts: end || at, cat: "error", key: "jr.m.failed", args: [pull ? "pull" : "upload", b.error], detail: url }); }
		if (status === "failed") { msgs.push({ ts: end || at, cat: "error", key: "jr.m.failedLog", args: [], detail: url }); }
		else if (end) { msgs.push({ ts: end, cat: "info", key: "jr.m.done", args: [dur(at, end)], detail: "" }); }
		return { id: String(b.id).slice(0, 8).toUpperCase(), batchId: b.id, job: jobId(b), start: at, end: end,
			sec: end ? Math.max(0, Math.round((Date.parse(b.finished_at) - Date.parse(b.submitted_at)) / 1000)) : 0,
			status: status, launched: pull ? "schedule" : "manual", runAs: b.submitted_by,
			error: b.error || (b.rejected_rows ? b.rejected_rows + " rows rejected" : ""), runType: pull ? "pull" : "upload", params: { file: b.file_name || "" },
			dagRunId: url ? decodeURIComponent(url.replace(/.*\/runs\//, "")) : "", logUrl: url,
			// the pull DAG has one task, "pull"; an upload runs in the ingest API
			tasks: pull ? [{ id: "pull", status: status, start: at, sec: 0 }] : [{ id: "upload", status: status, start: at, sec: 0 }],
			objects: [{ src: src, tgt: tgt, load: pull ? (b.file_name ? "sample" : "delta") : "full", status: status, last: end || at,
				initOps: b.accepted_rows || 0, deltaOps: 0, records: b.accepted_rows || 0, rows: b.total_rows, rejected: b.rejected_rows }],
			messages: msgs, dq: [], quarantined: 0,
			rows: b.total_rows, accepted: b.accepted_rows, rejected: b.rejected_rows, file: b.file_name || "" };
	}

	/* Airflow's run state as Data jobs shows it */
	var AF_STATE = { success: "succeeded", failed: "failed", running: "running", queued: "queued", restarting: "running", up_for_retry: "running" };
	function afTime(t) { return t ? local(t) : ""; }
	function afTasks(a, fallback) {
		return (a.tasks || []).length ? a.tasks.map(function (t) {
			var s = afTime(t.start), e = afTime(t.end);
			return { id: t.taskId, status: AF_STATE[t.state] || (t.state ? "skipped" : "queued"), start: s, sec: s && e ? Math.max(0, Math.round((Date.parse(t.end) - Date.parse(t.start)) / 1000)) : 0 };
		}) : fallback;
	}
	/* A recorded run that Airflow also knows: Airflow's state wins (a run it killed, a batch still marked running) */
	function merge(x, a) {
		var st = AF_STATE[a.state];
		if (st && st !== x.status && !(st === "succeeded" && x.status === "succeededWithFailures")) {
			x.status = st;
			x.objects.forEach(function (o) { o.status = st; });
			if (st === "failed" && !x.messages.some(function (m) { return m.key === "jr.m.failedLog"; })) {
				x.messages.push({ ts: afTime(a.end) || x.start, cat: "error", key: "jr.m.failedLog", args: [], detail: x.logUrl });
			}
		}
		if (!x.end && a.end) { x.end = afTime(a.end); }
		x.launched = a.runType === "manual" ? "manual" : "schedule";
		x.tasks = afTasks(a, x.tasks);
	}
	/* An Airflow run Repo.io has no record of: it stopped before the pull wrote one (or is still waiting to start) */
	function airflowRun(j, a, base) {
		var at = afTime(a.start) || afTime(a.runAfter), end = afTime(a.end), st = AF_STATE[a.state] || "queued",
			url = base.replace(/\/+$/, "") + "/dags/" + encodeURIComponent(j.dagId) + "/runs/" + encodeURIComponent(a.dagRunId),
			msgs = [{ ts: at, cat: "info", key: "jr.m.afRun", args: [a.dagRunId], detail: url }];
		if (st === "failed") { msgs.push({ ts: end || at, cat: "error", key: "jr.m.afOnly", args: [], detail: url }); }
		if (st === "queued") { msgs.push({ ts: at, cat: "info", key: "jr.m.afQueued", args: [], detail: "" }); }
		return { id: "AF" + hash8(a.dagRunId), batchId: "", job: dagJobId(j), start: at, end: end,
			sec: a.start && a.end ? Math.max(0, Math.round((Date.parse(a.end) - Date.parse(a.start)) / 1000)) : 0,
			status: st, launched: a.runType === "manual" ? "manual" : "schedule", runAs: "airflow",
			error: st === "failed" ? "Failed in Airflow before Repo.io recorded the run" : "", runType: "pull", params: { file: (a.conf || {}).max_records ? "first " + a.conf.max_records + " records" : "" },
			dagRunId: a.dagRunId, logUrl: url, tasks: afTasks(a, [{ id: "pull", status: st, start: at, sec: 0 }]),
			objects: [{ src: j.source === "c4c" ? "CorporateAccountCollection" : j.source, tgt: "raw." + j.domain, load: "delta", status: st, last: end || at, initOps: 0, deltaOps: 0, records: 0, rows: 0, rejected: 0 }],
			messages: msgs, dq: [], quarantined: 0, rows: 0, accepted: 0, rejected: 0, file: "" };
	}

	/* The job of an Airflow DAG: <domain>__<repository>__<kind>__<name>, source from its source:… tag */
	function dagSource(j) { var t = (j.tags || []).filter(function (x) { return x.indexOf("source:") === 0; })[0]; return t ? t.slice(7) : j.dagId.split("__")[3].split("_")[0]; }
	function dagJobId(j) { return j.domain + "_" + dagSource(j) + "_pull"; }
	function jobId(b) { return b.domain + "_" + b.source_system + "_" + (b.channel === "pull" ? "pull" : "upload"); }
	/* One job per (domain, source, channel) that has run: console uploads and the C4C pull DAG */
	function jobs(list, dagList, repoName) {
		var seen = {};
		// a pull job is listed once its DAG exists in Airflow, before its first run; the DAG's own facts come first
		var all = (dagList || []).map(function (j) { return { domain: j.domain, source_system: dagSource(j), channel: "pull", _dag: j }; }).concat(list);
		all.forEach(function (b) {
			var k = jobId(b), d = b.domain, src = b.source_system, pull = b.channel === "pull", name = SOURCE_NAMES[src] || src, repo = repoName(d),
				dag = b._dag, parts = dag ? dag.dagId.split("__") : null;
			if (seen[k] || !NAME[d]) { return; }
			seen[k] = { id: k, kind: "ingest", orch: pull ? "airflow" : "upload", entity: d, title_en: NAME[d][1] + " · " + name + (pull ? " pull" : " upload"),
				title_ar: NAME[d][0] + " · " + (pull ? "سحب " : "رفع ") + name, source: name, conn: pull ? (src === "c4c" ? "C4C" : src.toUpperCase()) : "FILE_UPLOADS",
				srcObj: pull ? (src === "c4c" ? "CorporateAccountCollection" : src) : "Sheet", target: "raw." + d, topic: "raw." + d,
				cron: pull ? "*/15 * * * *" : "", freq_en: pull ? (dag && dag.schedule) || "Every 15 minutes" : "On upload",
				freq_ar: pull ? "كل 15 دقيقة" : "عند الرفع", delta: pull ? "ChangedOn" : "", owner: "", exp: 60,
				paused: dag ? dag.paused : null, nextRun: dag && dag.nextRun ? local(dag.nextRun) : "",
				dagId: pull ? (dag ? dag.dagId : "customer__customer-master__sync__c4c_customer_pull") : "", repo: repo,
				// ADR-0005 folders: the DAG's own <domain>/<repository>/<kind>
				folder: parts ? parts[0] + "/" + parts[1].replace(/-/g, "_") + "/" + parts[2] : d + "/" + (repo || d).replace(/-/g, "_") + (pull ? "/sync" : "/upload") };
		});
		return Object.keys(seen).map(function (k) { return seen[k]; });
	}

	return { run: run, merge: merge, airflowRun: airflowRun, jobs: jobs, jobId: jobId, dagJobId: dagJobId };
});
