/*
 * A sheet to the ingest API (openspec/changes/large-uploads): written as CSV in pieces and compressed while it is written,
 * so a large sheet is never one huge text; the service answers with the batch and loads it, and this follows it.
 */
sap.ui.define(["repoio/console/util/api"], function (api) {
	"use strict";
	var MB = 1024 * 1024, MOST_SENT = 100 * MB, MOST_DATA = 500 * MB;  // the ingest service's limits
	var ROWS = 5000, EVERY = 1500, LOST = 40;  // rows per piece; ms between two looks at the batch; looks without an answer
	var TYPE = "text/csv";

	function cell(v) {
		v = v === undefined || v === null ? "" : String(v);
		return /[",\n\r]/.test(v) ? "\"" + v.replace(/"/g, "\"\"") + "\"" : v;
	}
	function later(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
	function tooLarge(bytes, most) { return { status: 413, code: "file_too_large", size: Math.ceil(bytes / MB), most: most / MB }; }

	/* {names, rows} → {blob, zipped}; a browser that cannot compress sends the plain CSV */
	function pack(names, rows) {
		var at = -1, bytes = 0, text = new TextEncoder(), zip = typeof CompressionStream === "function";
		var line = function (r) { return names.map(function (n, i) { return cell(r[i]); }).join(","); };
		var plain = new ReadableStream({
			pull: function (c) {
				if (at >= rows.length) { c.close(); return undefined; }
				var from = Math.max(at, 0), part = at < 0 ? "\ufeff" + names.map(cell).join(",") + "\n" : rows.slice(from, from + ROWS).map(line).join("\n") + "\n",
					data = text.encode(part);
				at = at < 0 ? 0 : from + ROWS;
				bytes += data.length;
				if (bytes > MOST_DATA) { c.error(tooLarge(bytes, MOST_DATA)); return undefined; }
				c.enqueue(data);
				return later(0);  // the page stays alive between two pieces
			}
		});
		return new Response(zip ? plain.pipeThrough(new CompressionStream("gzip")) : plain).blob().then(function (b) {
			if (b.size > MOST_SENT) { throw tooLarge(b.size, MOST_SENT); }
			return { blob: new Blob([b], { type: zip ? "application/gzip" : TYPE }), zipped: zip };
		});
	}

	/* Follows the batch to its end; a look the service does not answer is tried again */
	function follow(id, onProgress) {
		var missed = 0;
		var look = function () {
			return later(EVERY).then(function () { return api.get("ingest/v1/batches/" + id); }).then(function (b) {
				missed = 0;
				if (b.status === "failed") { throw { status: 503, code: "load_failed", detail: b.error, errors: [] }; }
				if (b.status === "published") { return b; }
				onProgress(b);
				return look();
			}, function (e) {
				if ((e.status === 0 || e.status >= 500) && ++missed < LOST) { return look(); }
				throw e;
			});
		};
		return look();
	}

	return {
		/**
		 * @param {object} o  {domain, source, fileName, names, rows, key, limit, replace}
		 * @param {function} onProgress  called with the batch while the service loads it
		 * @returns {Promise<object>} the finished batch with its rejected rows (errors)
		 */
		send: function (o, onProgress) {
			return pack(o.names, o.rows).then(function (p) {
				var fd = new FormData(), q = ["source=" + encodeURIComponent(o.source), "key=" + encodeURIComponent(o.key), "background=true"];
				if (o.limit) { q.push("limit=" + o.limit); }
				if (o.replace) { q.push("replace=true"); }
				fd.append("file", p.blob, o.fileName + (p.zipped ? ".gz" : ""));
				return api.post("ingest/v1/" + o.domain + "/files?" + q.join("&"), fd);
			}).then(function (r) {
				if (r.body.status === "published") { return r.body; }  // answered when done
				onProgress(r.body);
				return follow(r.body.batchId, onProgress).then(function (b) {
					if (!b.rejectedRows) { return Object.assign(b, { errors: [] }); }
					return api.get("ingest/v1/batches/" + b.batchId + "/errors").catch(function () { return []; })
						.then(function (e) { return Object.assign(b, { errors: e }); });
				});
			});
		}
	};
});
