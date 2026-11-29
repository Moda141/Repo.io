/* Sensitive data masking (ADR-0022 §2 and §4, amended 2026-11-29).
   In the product: every field in repoio-spec carries x-classification (and a masking rule); repoio-service and Trino mask
   before data leaves them, so the console never receives the clear value it then hides. Who sees a repository's sensitive
   values unmasked is part of that repository's access: named users and teams on the repository (never a department), kept
   in the control plane and checked server-side. The prototype stands in for that answer with model/users.json
   (sensitiveAccess) and masks here, on the client, only because it has no server. */
sap.ui.define([], function () {
	"use strict";

	/* Classified attributes of the sample models: classification and masking rule.
	   confidential: unmasked for people with access to the repository.
	   restricted: masked for everyone; people with access reveal one value with a reason, and each reveal is audited. */
	var FIELDS = {
		national_id: { cls: "restricted", rule: "last4" },
		tax_number: { cls: "confidential", rule: "last3" },
		mobile_1: { cls: "confidential", rule: "phone" },
		mobile_2: { cls: "confidential", rule: "phone" },
		mobile_3: { cls: "confidential", rule: "phone" },
		contact_mobile: { cls: "confidential", rule: "phone" },
		whatsapp: { cls: "confidential", rule: "phone" },
		phone: { cls: "confidential", rule: "phone" },
		email: { cls: "confidential", rule: "email" },
		phones: { cls: "confidential", rule: "full" }   // derived list of all phone numbers: as sensitive as its inputs
	};
	var DOT = "•";
	var dots = function (n) { return new Array(Math.max(n, 0) + 1).join(DOT); };

	var S = {
		FIELDS: FIELDS,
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
