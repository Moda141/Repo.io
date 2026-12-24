sap.ui.define(["repoio/console/util/session"], function (Session) {
	"use strict";
	/* The console's only way to the backend: same-origin calls through nginx, /api → repoio-service and
	   /ingest → repoio-ingest. The session is the HttpOnly cookie (ADR-0026). Errors are problem+json; the promise
	   rejects with { status, code, detail, errors } so a page can show what the API said. */
	var INFLIGHT = {};
	/* The page's loading indicator (the shell shows it on the page area): a write always counts; a read counts while a
	   page opens (a short window after each navigation), so background reads and polls never cover the page. */
	var BUSY = { n: 0, until: 0, fns: [] };
	function emit() { BUSY.fns.forEach(function (fn) { try { fn(BUSY.n); } catch (e) { /* a listener's error is its own */ } }); }
	function track(method) {
		if (method === "GET" && Date.now() > BUSY.until) { return false; }
		BUSY.n++;
		emit();
		return true;
	}
	function untrack(counted) { if (counted) { BUSY.n = Math.max(0, BUSY.n - 1); emit(); } }
	function call(method, path, body, headers) {
		var counted = track(method);
		return send(method, path, body, headers).then(function (r) { untrack(counted); return r; }, function (e) { untrack(counted); throw e; });
	}
	function send(method, path, body, headers) {
		var isForm = (typeof FormData !== "undefined" && body instanceof FormData) || (typeof Blob !== "undefined" && body instanceof Blob),
			h = Object.assign({ "Accept": "application/json" }, headers || {});
		if (body !== undefined && !isForm) { h["Content-Type"] = "application/json"; }
		return fetch(path, {
			method: method, credentials: "same-origin", headers: h,
			body: body === undefined ? undefined : (isForm ? body : JSON.stringify(body))
		}).then(function (r) {
			return r.text().then(function (t) {
				var j = null;
				try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
				if (r.status >= 400) {
					var p = j || {};
					// the session ended while working: the shell shows the sign-in page, and what the page asked goes on after it
					if (r.status === 401 && Session.current()) { return Session.ended().then(function () { return send(method, path, body, headers); }); }
					return Promise.reject({ status: r.status, code: p.code || "http_" + r.status, detail: p.detail || p.title || r.statusText,
						errors: p.errors || [] });
				}
				return { status: r.status, body: j, etag: r.headers.get("ETag") };
			});
		}, function () {
			return Promise.reject({ status: 0, code: "unreachable", detail: "The service did not answer.", errors: [] });
		});
	}
	function q(params) {
		// an array repeats the parameter (rule=a&rule=b); an empty one is left out
		var a = [];
		Object.keys(params || {}).forEach(function (k) {
			[].concat(params[k]).forEach(function (v) {
				if (v !== undefined && v !== null && v !== "") { a.push(encodeURIComponent(k) + "=" + encodeURIComponent(v)); }
			});
		});
		return a.length ? "?" + a.join("&") : "";
	}
	/* Filters that may hold a name, a phone or an e-mail: sent in the body of POST <path>:search, never in an address
	   (openspec/changes/opaque-console-links §3); the service answers it as the GET of the same path */
	var PERSONAL = ["q", "eq", "like"];
	function personal(params) { return PERSONAL.some(function (k) { return [].concat((params || {})[k] || []).some(Boolean); }); }
	function body(params) {
		var o = {};
		Object.keys(params).forEach(function (k) {
			var v = [].concat(params[k]).filter(function (x) { return x !== undefined && x !== null && x !== ""; });
			if (v.length) { o[k] = v.length > 1 ? v : v[0]; }
		});
		return o;
	}
	function read(path, params) { return personal(params) && /^api\//.test(path) ? send("POST", path + ":search", body(params)) : send("GET", path + q(params)); }

	return {
		/* Two reads of the same URL at the same time share one request (the console's models start together and read
		   some lists more than once: 51 requests at start, 20 of them twice) */
		get: function (path, params) {
			var url = path + q(params);
			if (!INFLIGHT[url]) {
				var counted = track("GET"), done = function () { untrack(counted); delete INFLIGHT[url]; };
				INFLIGHT[url] = read(path, params).then(function (r) { done(); return r.body; }, function (e) { done(); throw e; });
			}
			return INFLIGHT[url];
		},
		getWithTag: function (path) { return call("GET", path); },
		/* A read that never shows the loading indicator (status polls) */
		getQuiet: function (path, params) { return read(path, params).then(function (r) { return r.body; }); },
		busy: {
			/* reads started within ms from now count (a page opening) */
			window: function (ms) { BUSY.until = Date.now() + ms; },
			count: function () { return BUSY.n; },
			on: function (fn) { BUSY.fns.push(fn); }
		},
		/* A file as the raw request body (users import): the content type tells the API how to read it. */
		upload: function (path, file) {
			var xlsx = /\.xlsx$/i.test(file.name || "") || /spreadsheetml/.test(file.type || "");
			return call("POST", path, file, { "Content-Type": xlsx ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8" });
		},
		/* A file to save: a refusal rejects with what the API said, instead of saving the error as a file */
		file: function (path) {
			var counted = track("FILE"), done = function () { untrack(counted); };
			return fetch(path, { credentials: "same-origin" }).then(function (r) {
				return r.ok ? r.blob() : r.json().catch(function () { return {}; }).then(function (p) { return Promise.reject({ status: r.status, code: p.code || "http_" + r.status, detail: p.detail || p.title || r.statusText, errors: p.errors || [] }); });
			}, function () { return Promise.reject({ status: 0, code: "unreachable", detail: "The service did not answer.", errors: [] }); })
				.then(function (b) { done(); return b; }, function (e) { done(); throw e; });
		},
		post: function (path, body, headers) { return call("POST", path, body, headers); },
		put: function (path, body, headers) { return call("PUT", path, body, headers); },
		patch: function (path, body, headers) { return call("PATCH", path, body, headers); },
		del: function (path, headers) { return call("DELETE", path, undefined, headers); },
		ifMatch: function (version) { return { "If-Match": "\"" + version + "\"" }; },
		/* The domain list is closed (ARCHITECTURE.md §3) and comes from GET /api/v1/domains; routes use the plural. */
		DOMAINS: ["customer", "vendor", "product", "employee"],  // ADR-0029
		domainOfRoute: function (s) { var d = (s || "").replace(/s$/, ""); return this.DOMAINS.indexOf(d) > -1 ? d : "customer"; },
		message: function (e, ar) {
			if (!e) { return ""; }
			var first = (e.errors || [])[0];
			return (e.detail || "") + (first ? " — " + first.path + ": " + (ar && first.messageAr ? first.messageAr : first.message) : "");
		}
	};
});
