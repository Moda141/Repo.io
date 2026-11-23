/* Template studio logic (ADR-0015) — a stand-in, in the prototype, for the template registry's server-side rules:
   the layout checks run on every change and before publishing, and the test submit runs request validation and the
   duplicate check without creating a request. The product runs both on the server (repoio-service); the console only
   shows the results. Nothing here defines a business rule of its own: required fields, lists, cascades and formats
   come from the entity schema and reference data in model/templates.json. */
sap.ui.define([], function () {
	"use strict";

	var clone = function (o) { return JSON.parse(JSON.stringify(o)); };

	/* Arabic-Indic and Eastern digits to ASCII, then digits only */
	var digits = function (s) {
		return String(s || "").replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
			.replace(/[۰-۹]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); }).replace(/\D/g, "");
	};
	/* An Egyptian phone in the 0XXXXXXXXXX form, as the standardise step writes it: +20 / 0020 / 20 become a leading 0 */
	var normPhone = function (s) {
		var d = digits(s);
		if (d.indexOf("0020") === 0) { d = "0" + d.slice(4); } else if (d.indexOf("20") === 0 && d.length === 12) { d = "0" + d.slice(2); }
		return d;
	};
	var normText = function (s) {
		return String(s || "").toLowerCase().replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
			.replace(/\b(the|al|co|company)\b/g, " ").replace(/(^|\s)ال/g, "$1").replace(/[^\w؀-ۿ]+/g, " ").trim();
	};

	var FORMATS = {
		phone: function (v) { var d = normPhone(v); return /^01[0125]\d{8}$/.test(d) || /^0[2-9]\d{7,8}$/.test(d); },
		email: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim()); },
		nid: function (v) { return /^[23]\d{13}$/.test(digits(v)); },
		isbn: function (v) { return /^97[89]\d{10}$/.test(digits(v)); },
		iban: function (v) { return /^EG\d{27}$/.test(String(v).replace(/\s/g, "").toUpperCase()); }
	};

	var Studio = function (T, domain) {
		this.T = T;
		this.domain = domain;
		this._defs = {};
		(T.schema[domain] || []).forEach(function (g) {
			g.fields.forEach(function (f) {
				this._defs[f.path] = Object.assign({ group: g.key }, f);
				(f.columns || []).forEach(function (c) { this._defs[f.path + "/" + c.path] = Object.assign({ group: g.key, array: f.path }, c); }, this);
			}, this);
		}, this);
		this.scopes = (T.scope || {})[domain] || {};
		this.scopeSystems = T.scopeSystems || [];
		this.type = (T.types || []).filter(function (t) { return t.key; }).reduce(function (m, t) { m[t.key] = t; return m; }, {});
	};

	Studio.prototype = {
		/* The field that says what kind of record it is in a source system: C4C account type, ERP account group */
		scopeField: function (sys) { return this.scopes[sys]; },
		/* Does this template fix the account type? Only for source systems that validate by it (C4C), ADR-0015 §1a */
		scoped: function (tpl) { return !!this.scopeField(tpl.target) && this.scopeSystems.indexOf(tpl.target) >= 0; },
		/* Where a field lives in a source system (ADR-0015 §1b): "table.column", "request", or undefined (no column) */
		src: function (path, sys, arrayPath) {
			if (arrayPath) { var a = this.def(arrayPath), c = this.def(path, arrayPath); return a && a.src[sys] && c && c.src[sys] ? a.src[sys] + "." + c.src[sys] : undefined; }
			var d = this.def(path);
			return d && d.src ? d.src[sys] : undefined;
		},
		available: function (path, sys) { return !!this.src(path, sys); },
		def: function (path, arrayPath) {
			if (!arrayPath && path && path.indexOf("c:") === 0) { return (this._custom || {})[path]; }
			return this._defs[arrayPath ? arrayPath + "/" + path : path];
		},
		/* Custom fields of the template (ADR-0015 §1c): addressed as "c:<key>", kept with the request, no source column */
		setCustom: function (list) {
			var m = {};
			(list || []).forEach(function (c) {
				var sys = { c4c: "custom", erp: "custom", sf: "custom" };
				m["c:" + c.key] = { path: "c:" + c.key, en: c.en, ar: c.ar, type: c.type, list: c.list, help: c.help, required: false, custom: true, match: !!c.match, src: sys };
			});
			this._custom = m;
		},
		isCustom: function (path) { return !!path && path.indexOf("c:") === 0; },
		label: function (path, lang, arrayPath) { var d = this.def(path, arrayPath); return d ? (lang === "ar" ? d.ar : d.en) : path; },
		widgets: function (path, arrayPath) {
			var d = this.def(path, arrayPath), w = d ? (this.T.widgets[d.type] || []) : [];
			// Arrays are not offered inside a table column
			return arrayPath ? w.filter(function (x) { return x !== "table" && x !== "cards"; }) : w;
		},
		widget: function (cfg, arrayPath) { return cfg.widget || this.widgets(cfg.path, arrayPath)[0]; },
		/* The values of a reference list for one target system, and, for a cascade, under one parent value */
		values: function (list, system, parentValue) {
			var L = this.T.refLists[list];
			if (!L) { return []; }
			return L.values.filter(function (v) {
				// A tree list chosen at its leaves offers no category nodes (ADR-0017 §2)
				return !(L.leafOnly && v.node) && (!system || v.systems.indexOf(system) >= 0) && (parentValue === undefined || !v.parents || v.parents.indexOf(parentValue) >= 0);
			});
		},
		/* The largest number of values a list has in any one system (radio buttons allow at most five) */
		maxValues: function (list) { var self = this; return Math.max(self.values(list, "c4c").length, self.values(list, "erp").length); },
		fields: function (tpl) {
			var out = [];
			tpl.sections.forEach(function (s, si) { s.fields.forEach(function (f, fi) { out.push({ cfg: f, sec: s, si: si, fi: fi }); }); });
			return out;
		},
		onForm: function (tpl) { var m = {}; this.fields(tpl).forEach(function (x) { m[x.cfg.path] = x; }); return m; },
		starter: function (type) { return clone(((this.T.starters[this.domain] || {})[type]) || []); },
		/* Required on the form: by the schema, by the template, or by a "require" condition that holds */
		isRequired: function (cfg, values, arrayPath) {
			var d = this.def(cfg.path, arrayPath) || {};
			if (d.required || cfg.required) { return true; }
			return !!(cfg.cond && cfg.cond.effect === "require" && values && this.holds(cfg.cond, values));
		},
		isShown: function (cfg, values) { return !(cfg.cond && cfg.cond.effect === "show") || this.holds(cfg.cond, values || {}); },
		holds: function (c, values) {
			var v = values[c.field], has = !(v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length));
			switch (c.op) {
				case "eq": return has && String(v) === String(c.value);
				case "ne": return !has || String(v) !== String(c.value);
				case "in": return has && (c.value || []).map(String).indexOf(String(v)) >= 0;
				case "filled": return has;
				default: return true;
			}
		},

		/* Layout checks: every issue is { level: "error" | "warning", key, args, si, fi } with an i18n key. Errors block
		   submitting for approval and publishing. */
		check: function (tpl) {
			var self = this, out = [], onForm = this.onForm(tpl), type = this.type[tpl.type] || {},
				add = function (level, key, args, x) { out.push({ level: level, key: key, args: args || [], si: x ? x.si : -1, fi: x ? x.fi : -1 }); };
			if (!tpl.en || !tpl.ar) { add("error", "ts.chk.name"); }
			this.setCustom(tpl.customFields);
			if (!(tpl.settings.workflows || []).length) { add("error", "ts.chk.noWorkflow"); }
			// The author fixes the source system, and for C4C the account type on its field (ADR-0015 §1a, §1b)
			var scoped = this.scoped(tpl), sf = this.scopeField(tpl.target),
				// A custom template with no source column records a request only: it creates no master record (ADR-0015 §1c)
				writes = this.fields(tpl).some(function (x) { var l = self.src(x.cfg.path, tpl.target); return l && l !== "request" && l !== "custom"; }),
				master = tpl.origin !== "custom" || writes;
			if (type.key === "create" && master && scoped && !tpl.accountType) { add("error", "ts.chk.noAccountType", [sf], onForm[sf]); }
			(tpl.settings.workflows || []).forEach(function (id) {
				var wf = self.T.workflows.filter(function (w) { return w.id === id; })[0];
				if (wf && wf.writeback && wf.writeback !== tpl.target) { add("error", "ts.chk.wfTarget", [id, wf.writeback, tpl.target]); }
			});
			// Create: everything the schema requires is on the form
			if (type.allRequired && master) {
				(this.T.schema[this.domain] || []).forEach(function (g) {
					g.fields.forEach(function (f) {
						if (f.required && !onForm[f.path] && self.available(f.path, tpl.target)) { add("error", "ts.chk.missingRequired", [f.path]); }
					});
				});
			}
			(type.needs || []).forEach(function (p) { if (!onForm[p]) { add("error", "ts.chk.typeNeeds", [p]); } });
			if (type.secondApproval) {
				var wfs = (tpl.settings.workflows || []).map(function (id) { return self.T.workflows.filter(function (w) { return w.id === id; })[0]; });
				if (wfs.some(function (w) { return w && !w.secondApproval; })) { add("error", "ts.chk.secondApproval"); }
				if (!(tpl.settings.attachments || []).length) { add("error", "ts.chk.sensitiveAttach"); }
			}
			if (tpl.settings.matchCheck && !(tpl.settings.matchFields || []).length) { add("error", "ts.chk.matchFields"); }
			// The duplicate check is required on create and custom templates, on fields the author chose (ADR-0015 §1c)
			if ((type.key === "create" || tpl.origin === "custom") && !tpl.settings.matchCheck) { add("error", "ts.chk.matchRequired"); }
			(tpl.settings.matchFields || []).forEach(function (p) { if (self.isCustom(p) && !onForm[p]) { add("error", "ts.chk.matchFieldOff", [p]); } });
			(tpl.customFields || []).forEach(function (c) {
				if ((c.type === "ref" || c.type === "refMulti") && !self.T.refLists[c.list]) { add("error", "ts.chk.customNoList", ["c:" + c.key], onForm["c:" + c.key]); }
			});
			if (!writes && (tpl.settings.workflows || []).some(function (id) { var w = self.T.workflows.filter(function (o) { return o.id === id; })[0]; return w && w.writeback; })) {
				add("error", "ts.chk.customWriteback");
			}
			tpl.sections.forEach(function (s, si) {
				if (!s.fields.length) { add("warning", "ts.chk.emptySection", [s.en || s.ar], { si: si, fi: -1 }); }
			});
			this.fields(tpl).forEach(function (x) {
				var c = x.cfg, d = self.def(c.path) || {}, w = self.widget(c);
				if (!self.available(c.path, tpl.target)) { add("error", "ts.chk.notInSource", [c.path, tpl.target], x); }
				if (c.cond) {
					if (!onForm[c.cond.field] || c.cond.field === c.path) { add("error", "ts.chk.condField", [c.path], x); }
					else if (c.cond.op !== "filled" && (c.cond.value === undefined || c.cond.value === "" || (Array.isArray(c.cond.value) && !c.cond.value.length))) { add("error", "ts.chk.condValue", [c.path], x); }
					if (c.cond.effect === "show" && (d.required || c.required)) { add("error", "ts.chk.hiddenRequired", [c.path], x); }
				}
				// Defaults and condition values must exist in the template's target system
				var bad = function (dd, v) { return dd && dd.list && v !== undefined && v !== "" && [].concat(v).some(function (x) { return !self.values(dd.list, tpl.target).some(function (o) { return o.code === String(x); }); }); };
				if (bad(d, c.def)) { add("error", "ts.chk.valueTarget", [c.path, tpl.target], x); }
				if (c.cond && c.cond.op !== "filled" && bad(self.def(c.cond.field), c.cond.value)) { add("error", "ts.chk.valueTarget", [c.cond.field, tpl.target], x); }
				if (c.cascade && d.parent && !onForm[d.parent]) { add("error", "ts.chk.cascadeParent", [c.path, d.parent], x); }
				if (w === "radio" && d.list && self.values(d.list, tpl.target).length > 5) { add("error", "ts.chk.radioMany", [c.path], x); }
				if (c.readonly && (d.required || c.required) && !c.prefill && c.def === undefined) { add("error", "ts.chk.readonlyEmpty", [c.path], x); }
				if (c.prefill && !type.target) { add("warning", "ts.chk.prefillCreate", [c.path], x); }
				if (c.help && (!!c.help.en) !== (!!c.help.ar)) { add("warning", "ts.chk.helpLang", [c.path], x); }
				if (d.type === "array") {
					var min = c.minRows || 0, max = c.maxRows;
					if (d.minItems && min < d.minItems) { add("error", "ts.chk.minRows", [c.path, d.minItems], x); }
					if (max && max < min) { add("error", "ts.chk.rowsRange", [c.path], x); }
					(c.columns || []).forEach(function (col) {
						var cd = self.def(col.path, c.path) || {};
						if (col.cascade && cd.parent && !(c.columns || []).some(function (o) { return o.path === cd.parent; })) { add("error", "ts.chk.cascadeParent", [col.path, cd.parent], x); }
					});
					(d.columns || []).forEach(function (sc) {
						if (sc.required && c.columns && !c.columns.some(function (o) { return o.path === sc.path; })) { add("error", "ts.chk.colRequired", [sc.path], x); }
					});
				}
			});
			return out;
		},

		/* The columns a table shows: the template's choice, or every column of the schema */
		columns: function (cfg) {
			var d = this.def(cfg.path) || {};
			return cfg.columns && cfg.columns.length ? cfg.columns : (d.columns || []).map(function (c) { return { path: c.path }; });
		},

		/* Test submit: the request validation and the duplicate check, without creating a request.
		   values: { path: value }, arrays as [{ col: value, _existing, _block }]. Returns { errors: [{ key, args }], matches }. */
		testSubmit: function (tpl, values, record) {
			values = Object.assign({}, values);
			if (this.scoped(tpl) && tpl.accountType) { values[this.scopeField(tpl.target)] = tpl.accountType; }
			var self = this, errors = [], onForm = this.onForm(tpl), type = this.type[tpl.type] || {},
				err = function (key, args) { errors.push({ key: key, args: args || [] }); },
				empty = function (v) { return v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length); };
			if (type.target && !record) { err("ts.v.target"); }
			this.fields(tpl).forEach(function (x) {
				var c = x.cfg, d = self.def(c.path) || {}, v = values[c.path];
				if (!self.isShown(c, values) || (x.sec.cond && !self.isShown(x.sec, values))) { return; }
				if (d.type === "array") {
					var rows = (v || []).filter(function (r) { return !r._block; }), cols = self.columns(c);
					if (self.isRequired(c, values) && !rows.length) { err("ts.v.required", [c.path]); }
					else if (c.minRows && rows.length < c.minRows) { err("ts.v.minRows", [c.path, c.minRows]); }
					if (c.maxRows && rows.length > c.maxRows) { err("ts.v.maxRows", [c.path, c.maxRows]); }
					var seen = {};
					rows.forEach(function (r, i) {
						cols.forEach(function (col) {
							var cd = self.def(col.path, c.path) || {};
							if ((cd.required || col.required) && empty(r[col.path])) { err("ts.v.cell", [c.path, i + 1, col.path]); }
							else if (!empty(r[col.path]) && FORMATS[cd.type] && !FORMATS[cd.type](r[col.path])) { err("ts.v.cellFormat", [c.path, i + 1, col.path]); }
						});
						if (c.unique && c.unique.length) {
							var k = c.unique.map(function (u) { return r[u] || ""; }).join("|");
							if (c.unique.every(function (u) { return !empty(r[u]); })) {
								if (seen[k]) { err("ts.v.unique", [c.path, seen[k], i + 1]); } else { seen[k] = i + 1; }
							}
						}
					});
					return;
				}
				if (self.isRequired(c, values) && empty(v)) { err("ts.v.required", [c.path]); return; }
				if (!empty(v) && FORMATS[d.type] && !FORMATS[d.type](v)) { err("ts.v.format." + d.type, [c.path]); }
			});
			if (tpl.settings.attachments && tpl.settings.attachments.length && onForm.attachments) {
				var got = (values.attachments || []).map(function (a) { return a.kind; });
				tpl.settings.attachments.forEach(function (k) { if (got.indexOf(k) < 0) { err("ts.v.attach", [k]); } });
			}
			// The duplicate check (ADR-0015 §1a): a similar name only within the template's account type; the same phone,
			// tax number or national ID anywhere in the domain, whatever the account type.
			var matches = [];
			if (tpl.settings.matchCheck) {
				var mf = tpl.settings.matchFields || [], ids = this.T.identifiers || [], scope = this.scopeField(tpl.target), kind = scope && values[scope],
					val = function (k, v) { return /phone|mobile/i.test(k) ? normPhone(v) : digits(v); },
					mine = ids.filter(function (k) { return mf.indexOf(k) >= 0 && values[k]; }).map(function (k) { return { k: k, v: val(k, values[k]) }; });
				(this.T.records[this.domain] || []).forEach(function (r) {
					if (record && r.id === record.id) { return; }
					var why = [];
					if (mf.indexOf("name") >= 0 && values.name && (!kind || r[scope] === kind) && normText(r.name) === normText(values.name)) { why.push("name"); }
					mine.forEach(function (m) {
						ids.forEach(function (k) {
							// A phone matches the other record's mobile or landline
							if (r[k] && (k === m.k || (/phone|mobile/i.test(k) && /phone|mobile/i.test(m.k))) && val(k, r[k]) === m.v && why.indexOf(m.k) < 0) { why.push(m.k); }
						});
					});
					if (why.length) { matches.push({ id: r.id, name: r.name, why: why, kind: r[scope], other: !!(kind && r[scope] !== kind) }); }
				});
			}
			// Custom fields marked for the duplicate check: compared with the values captured on earlier requests in the domain
			if (tpl.settings.matchCheck) {
				var cm = (tpl.settings.matchFields || []).filter(function (p) { return self.isCustom(p) && values[p]; }),
					same = function (a, b) { return normText(a) === normText(b) && normText(a) !== ""; };
				(this.T.requestValues && this.T.requestValues[this.domain] || []).forEach(function (rq) {
					var why = cm.filter(function (p) { var k = p.slice(2); return rq.values[k] !== undefined && same(rq.values[k], values[p]); });
					if (why.length) { matches.push({ id: rq.request, name: rq.values.name || rq.template, why: why, request: true, date: rq.date }); }
				});
			}
			return { errors: errors, matches: matches };
		}
	};

	return { Studio: Studio, clone: clone, normPhone: normPhone, digits: digits, formats: FORMATS };
});
