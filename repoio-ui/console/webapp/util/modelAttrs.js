/*
 * The attributes of a repository's model (ADR-0028), for the screens that show a repository's own data: the golden
 * records list (its optional attribute columns and filter fields) and the golden record page (its fields).
 * The published model of the repository, else its latest; a repository without a model gives the attributes its records
 * carry. Each: { name, label (reader's language), type, sens, required }.
 */
sap.ui.define([], function () {
	"use strict";

	var LTR_TYPES = ["phone", "email", "id", "code", "number", "integer", "decimal", "date", "datetime", "url"];
	var humanize = function (n) {
		return String(n).split(".").map(function (p) {
			return p.replace(/_/g, " ").replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/^./, function (c) { return c.toUpperCase(); });
		}).join(" · ");
	};

	return {
		LTR_TYPES: LTR_TYPES,
		humanize: humanize,
		ltr: function (a) { return !!a && LTR_TYPES.indexOf(a.type) > -1; },
		/* models: the rules model's /models; repo: the repository's id; ar: reader reads Arabic; carried: attribute names
		   seen on the records, for a repository without a model */
		of: function (models, repo, ar, carried) {
			var ms = (models || []).filter(function (m) { return m.repo === repo && (m.attributes || []).length; }),
				m = ms.filter(function (x) { return x.published && String(x.version) === String(x.published); })[0] || ms.filter(function (x) { return x.apiStatus === "published"; })[0] || ms[ms.length - 1];
			if (m) {
				// an attribute is an object (name, labels, type, sensitivity) or, in a model saved before ADR-0028, its name only
				return m.attributes.map(function (a) { return typeof a === "string" ? { name: a } : a; }).filter(function (a) { return a && a.name; }).map(function (a) {
					return { name: a.name, label: (ar ? a.ar || a.en : a.en || a.ar) || humanize(a.name), type: a.type || "text", sens: a.sensitivity || "none",
						required: !!(a.required || a.req) };
				});
			}
			return (carried || []).map(function (k) { return { name: k, label: humanize(k), type: k === "name" ? "name" : "text", sens: "none", required: false }; });
		}
	};
});
