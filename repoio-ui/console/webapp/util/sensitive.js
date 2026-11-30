/* Sensitive data masking (ADR-0022 §2 and §4, amended 2026-11-29; ADR-0028).
   Each repository's owner sets the sensitivity and masking rule of its attributes; repoio-service (and Trino through OPA
   in production) masks before data leaves them, so the console never receives a clear value it then hides. Who sees a
   repository's sensitive values unmasked is part of that repository's access, checked server-side. */
sap.ui.define([], function () {
	"use strict";

	/* Sensitive attributes of the published models: classification and masking rule, set by each repository's owner
	   (ADR-0028) and loaded by util/live (Sens.set). The server masks before data leaves it; this only keeps the pages'
	   display consistent with what the API sent.
	   confidential: unmasked for people with access to the repository.
	   restricted: masked for everyone; people with access reveal one value with a reason, and each reveal is audited. */
	var FIELDS = {};
	var DOT = "•";
	var dots = function (n) { return new Array(Math.max(n, 0) + 1).join(DOT); };

	var S = {
		set: function (fields) { FIELDS = fields || {}; },
		of: function (col) { return FIELDS[col] || null; },

		/* 010•••••567 for a phone, ••••••••1234 for a national ID, •••-•••-123 style for a tax number, a•••@domain for an email */
		mask: function (v, rule) {
			if (v === null || v === undefined || v === "") { return v; }
			// Kept left-to-right inside Arabic text (LRI … PDI), so 010•••••567 never reads reversed
			return "\u2066" + S._mask(String(v), rule) + "\u2069";
		},
		_mask: function (s, rule) {
			switch (rule) {
				case "phone": return s.length > 6 ? s.slice(0, 3) + dots(s.length - 6) + s.slice(-3) : dots(s.length);
				case "last4": return dots(Math.max(s.length - 4, 4)) + s.slice(-4);
				case "last3": return s.replace(/[0-9A-Za-z]/g, DOT).slice(0, -3) + s.slice(-3);
				case "email": var i = s.indexOf("@"); return i > 0 ? s[0] + dots(3) + s.slice(i) : dots(6);
				default: return dots(8);
			}
		},

		/* Does this person see the repository's sensitive values? Named user, or a member of a listed team. */
		hasAccess: function (users, repo, name) {
			var a = ((users && users.sensitiveAccess) || {})[repo] || { users: [], teams: [] },
				emp = ((users && users.employees) || []).filter(function (e) { return e.name === name; })[0];
			return (a.users || []).indexOf(name) > -1 || (!!emp && (a.teams || []).indexOf(emp.team) > -1);
		},

		/* What a reader gets for one value: shown as is, masked (no access), or masked with "Show" (restricted, with access) */
		view: function (col, v, access, revealed) {
			var f = FIELDS[col];
			if (!f || v === null || v === undefined || v === "") { return { text: v, masked: false, canReveal: false, cls: f ? f.cls : "" }; }
			if (access && (f.cls === "confidential" || revealed)) { return { text: v, masked: false, canReveal: false, cls: f.cls }; }
			return { text: S.mask(v, f.rule), masked: true, canReveal: access && f.cls === "restricted", cls: f.cls };
		}
	};
	return S;
});
