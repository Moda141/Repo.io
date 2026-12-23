sap.ui.define(["repoio/console/util/api", "repoio/console/util/refApi"], function (api, Ref) {
	"use strict";

	/* Request templates on the platform (openspec/changes/request-templates): the registry's templates in the studio's words,
	   the fields of each domain from its published model, and the calls of a template's life. None ships with the platform. */
	var URL = "api/v1/request-templates",
		TYPE = { name: "text", text: "text", code: "text", digits: "text", phone: "phone", email: "email", number: "number", date: "date", "boolean": "bool" },
		MATCH = ["name", "phone", "digits", "email", "code"],
		PLURAL = { customer: "customers", vendor: "vendors", product: "products", employee: "employees" },
		BODY = ["en", "ar", "descEn", "descAr", "target", "accountType", "origin", "sections", "settings", "customFields"];

	function copy(o) { return JSON.parse(JSON.stringify(o)); }
	function single(d) { return String(d).replace(/s$/, ""); }
	function path(id) { return URL + "/" + encodeURIComponent(id); }
	function camel(n) { return n.replace(/_([a-z0-9])/g, function (m, c) { return c.toUpperCase(); }); }

	/* A version's body with every part the studio reads */
	function open(v) {
		var b = Object.assign({ en: "", ar: "", descEn: "", descAr: "", target: "", accountType: "", origin: "source", sections: [], settings: {}, customFields: [] }, copy(v.body));
		b.settings = Object.assign({ matchCheck: false, matchFields: [] }, b.settings);
		return Object.assign(b, { status: v.status, version: v.version, revision: v.revision, owner: v.author, approver: v.approver || "", updated: Ref.when(v.updatedAt), note: v.note || "" });
	}
	function template(t) {
		var base = { id: t.id, domain: PLURAL[t.domain], type: t.type, draft: null, history: [], usage: { requests: t.requests, rejected: t.rejected, weeks: [], corrected: [] } };
		if (!t.published) { return Object.assign(base, open(t.open)); }
		Object.assign(base, open(t.published), { status: t.archived ? "archived" : "published" });
		if (t.open) { base.draft = open(t.open); }
		return base;
	}
	/* What is stored: only the template's own parts, without the studio's empty helpers */
	function body(w) {
		var b = {};
		BODY.forEach(function (k) { if (w[k] !== undefined) { b[k] = copy(w[k]); } });
		(b.sections || []).forEach(function (s) { (s.fields || []).forEach(function (f) { if (f.help && !f.help.ar && !f.help.en) { delete f.help; } }); });
		return b;
	}
	/* The attributes of a published model as the studio's fields; each has a place in every system of the domain */
	function schema(s, systems, B) {
		var src = {}, req = s.required || [], name = Object.keys(s.properties || {}).filter(function (k) { return s.properties[k]["x-repoio-type"] === "name"; })[0];
		return [{ key: "model", en: B.getText("p.tpl.fields"), ar: B.getText("p.tpl.fields"), fields: Object.keys(s.properties || {}).map(function (k) {
			var p = s.properties[k], at = {};
			systems.forEach(function (x) { at[x] = s.title + "." + k; });
			src[k] = at;
			return { path: k, en: p.title || k, ar: p["x-title-ar"] || p.title || k, type: TYPE[p["x-repoio-type"]] || "text", kind: p["x-repoio-type"], required: k === name || req.indexOf(k) > -1, src: at };
		}) }];
	}

	/* A row of a table as it is sent: its filled cells, as text */
	function cells(r) {
		var o = {};
		Object.keys(r).forEach(function (k) { if (k.charAt(0) !== "_" && r[k] !== undefined && r[k] !== null && r[k] !== "") { o[k] = String(r[k]); } });
		return o;
	}

	var L = {
		/* Everything the template pages read. repos: domain → repository name with a published model. */
		load: function (me, roles, domains, repos, systemsOf, B) {
			return Promise.all([api.get(URL), Ref.lists()].concat(domains.map(function (d) {
				return repos[d] ? api.get("api/v1/repositories/" + encodeURIComponent(repos[d]) + "/schema").catch(function () { return null; }) : null;
			}))).then(function (r) {
				var out = { me: me, canAuthor: roles.indexOf("STEWARD") > -1, templates: (r[0] || []).map(template), refLists: {}, schema: {}, identifiers: [], fallback: {} };
				r[1].forEach(function (l) { out.refLists[l.code] = { en: l.en, ar: l.ar, leafOnly: l.leafOnly, parent: l.parent, scope: l.scope, approved: l.approved, values: [], read: {} }; });
				domains.forEach(function (d, i) {
					var s = r[i + 2], P = PLURAL[d];
					out.schema[P] = s ? schema(s, systemsOf[P] || [], B) : [];
					out.schema[P].forEach(function (g) { g.fields.forEach(function (f) { if (MATCH.indexOf(f.kind) > -1 && out.identifiers.indexOf(f.path) < 0) { out.identifiers.push(f.path); } }); });
					// how a request sent without a template is shown: every attribute of the model
					["create", "change", "status"].forEach(function (t) {
						out.fallback[P + ":" + t] = { id: "", domain: P, type: t, target: "", accountType: "", origin: "model", status: "published", version: 1, en: B.getText("ts.type." + t), ar: B.getText("ts.type." + t),
							settings: { matchCheck: false, matchFields: [] }, customFields: [], sections: [{ id: "s1", en: "", ar: "", fields: [].concat.apply([], out.schema[P].map(function (g) { return g.fields; })).map(function (f) { return { path: f.path }; }) }] };
					});
				});
				return out;
			});
		},
		body: body,
		/* The codes of the lists a template's fields are bound to */
		listsOf: function (w) {
			var out = [], add = function (c) { if (c && out.indexOf(c) < 0) { out.push(c); } };
			(w.customFields || []).forEach(function (c) { add(c.list); (c.columns || []).forEach(function (x) { add(x.list); }); });
			(w.sections || []).forEach(function (s) { (s.fields || []).forEach(function (f) { add(f.list); }); });
			return out;
		},
		/* The lists that serve a domain in a system, for the author's choice */
		serving: function (T, domain, system) {
			return Object.keys(T.refLists).filter(function (k) { return (T.refLists[k].scope || []).some(function (s) { return s.domain === single(domain) && s.system === system; }); });
		},
		/* Reads the approved values of these lists for the domain and system, once */
		values: function (T, codes, domain, system) {
			return Promise.all(codes.map(function (c) {
				var l = T.refLists[c], key = domain + "|" + system;
				if (!l || !system || l.read[key]) { return null; }
				return Ref.choices(c, domain, system).then(function (vals) {
					l.read[key] = true;
					vals.forEach(function (v) {
						var had = l.values.filter(function (x) { return x.code === v.code; })[0];
						if (had) { if (had.systems.indexOf(system) < 0) { had.systems.push(system); } return; }
						l.values.push({ code: v.code, en: v.en, ar: v.ar, systems: [system], parents: v.parents.length ? v.parents : undefined });
					});
				}, function () { l.read[key] = false; });
			}));
		},
		/* A golden record under the model's attribute names, as a form pre-fills it */
		record: function (x, fields) {
			var o = {}, ad = x.address || {};
			fields.forEach(function (f) {
				var c = camel(f.path), v = [x[f.path], x[c], ad[f.path], ad[c]].filter(function (y) { return y !== undefined && y !== null; })[0];
				if (v !== undefined && typeof v !== "object") { o[f.path] = f.type === "bool" ? String(v) === "true" : String(v); }
			});
			return o;
		},
		/* Form values → the request's payload (model attributes) and custom (request-only fields), as text */
		split: function (values) {
			var out = { payload: {}, custom: {} };
			Object.keys(values).forEach(function (k) {
				var v = values[k];
				if (v === undefined || v === null || v === "") { if (k.indexOf("c:") !== 0 && v === "") { out.payload[k] = ""; } return; }
				if (k.indexOf("c:") === 0) { if (Array.isArray(v) && typeof v[0] === "object") { out.custom[k.slice(2)] = v.map(cells); } else if (!Array.isArray(v) || v.length) { out.custom[k.slice(2)] = Array.isArray(v) ? v.join(", ") : String(v); } } else { out.payload[k] = String(v); }
			});
			return out;
		},
		/* A filled form against the published version, or (draft) a steward's test of the version being written */
		check: function (id, values, draft) { return api.post(path(id) + "/check" + (draft ? "?draft=true" : ""), L.split(values)).then(function (r) { return r.body; }); },
		/* A new template starts from its type: a create asks for what the model requires and checks its identifying
		   attributes for duplicates, a deactivation asks for the reason, a change starts empty */
		starter: function (T, d) {
			var ids = T.identifiers || [], must = d.type !== "create" ? [] : [].concat.apply([], T.schema[d.domain].map(function (g) { return g.fields; }))
					.filter(function (f) { return f.required; }).map(function (f) { return f.path; }),
				w = { en: d.en, ar: d.ar, descEn: "", descAr: "", target: d.target, accountType: "", origin: "source", customFields: [],
					settings: { matchCheck: d.type === "create", matchFields: must.filter(function (p) { return ids.indexOf(p) > -1; }) },
					sections: [{ id: "s1", en: "Details", ar: "التفاصيل", fields: must.map(function (p) { return { path: p }; }) }] };
			if (d.type === "status") {
				w.customFields = [{ key: "reason", en: "Reason", ar: "السبب", type: "longtext" }];
				w.sections[0].fields = [{ path: "c:reason", required: true }];
			}
			return w;
		},
		create: function (domain, type, w) { return api.post(URL, { domain: single(domain), type: type, body: body(w) }).then(function (r) { return r.body.template.id; }); },
		save: function (id, w) { return api.put(path(id) + "/draft", { revision: w.revision, body: body(w) }); },
		openDraft: function (id) { return api.post(path(id) + "/draft", {}); },
		discard: function (id) { return api.del(path(id) + "/draft"); },
		archive: function (id, on) { return api.put(path(id) + "/archived", on); },
		/* submit, approve, publish; reject carries its note */
		move: function (id, step, note) { return api.post(path(id) + "/" + step, note ? { note: note } : {}); },
		/* An error with the fields it names, in the page's language */
		explain: function (e, ar, label) {
			return [(e && e.detail) || ""].concat(((e && e.errors) || []).map(function (x) { return label(x.path) + ": " + (ar ? x.messageAr : x.message); })).filter(Boolean).join("\n");
		}
	};
	return L;
});
