/*
 * One move of a re-match preview, read and shaped for the compare page (openspec/changes/rematch-move-compare): the
 * move's numbers from the re-match API, the two golden records from the golden records API (masked by the server), and
 * the moving record's own values (one of From's sources; or To's, once applied). No screen code here.
 */
sap.ui.define([
	"repoio/console/util/api",
	"repoio/console/util/liveFormat"
], function (api, F) {
	"use strict";

	var golden = function (d, id) {
		return id ? api.get("api/v1/goldenRecords/" + d + "/" + encodeURIComponent(id)).catch(function () { return null; }) : Promise.resolve(null);
	};

	/* an attribute's value in a flattened record: its name, else its last part (address.city is flattened to city) */
	var value = function (flat, name) {
		if (!flat) { return ""; }
		var v = flat[name];
		if (v === undefined) { v = flat[F.snake(String(name).split(".").pop())]; }
		return v === undefined || v === null ? "" : String(v);
	};
	var norm = function (v) { return String(v || "").trim().toLowerCase().replace(/\s+/g, " "); };

	return {
		value: value,
		/* d: the API's domain (customer); resolves { move, from, to, source } (from / to / source null when absent) */
		load: function (d, run, key, from, to) {
			return Promise.all([
				api.get("api/v1/rematch/" + run + "/moves", { sourceKey: key, from: from || "", to: to || "" }),
				golden(d, from), golden(d, to)
			]).then(function (r) {
				var pick = function (g) { return g && (g.sources || []).filter(function (s) { return s.sourceKey === key; })[0]; };
				return { move: r[0], from: r[1], to: r[2], source: pick(r[1]) || pick(r[2]) || null };
			});
		},
		/* the side-by-side rows: every attribute with a value in one of the three; differ: From and To disagree; agrees: the
		   moving record has To's value */
		rows: function (attrs, from, to, source) {
			var f = from && F.flatten(from.record), t = to && F.flatten(to.record), s = source && F.flatten(source);
			return (attrs || []).map(function (a) {
				var vf = value(f, a.name), vt = value(t, a.name), vs = value(s, a.name);
				return { name: a.name, label: a.label, ltr: a.ltr, from: vf, to: vt, rec: vs,
					differ: !!(f && t) && norm(vf) !== norm(vt), agrees: !!t && vs !== "" && norm(vs) === norm(vt) };
			}).filter(function (x) { return x.from || x.to || x.rec; });
		}
	};
});
