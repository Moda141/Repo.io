sap.ui.define(["repoio/console/util/api", "repoio/console/util/directory"], function (api, Directory) {
	"use strict";

	/* Feeds and announcements on the platform (openspec/changes/feeds-announcements). The service filters what the caller may
	   see; times travel with their zone and are shown in the browser's. */
	var F = "api/v1/feeds", A = "api/v1/announcements";

	function two(n) { return (n < 10 ? "0" : "") + n; }
	/* 2026-12-22T17:00:00Z → 2026-12-22T19:00 in the reader's zone, as the date-time pickers hold it */
	function local(iso) {
		if (!iso) { return ""; }
		var d = new Date(iso);
		return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "T" + two(d.getHours()) + ":" + two(d.getMinutes());
	}
	function body(r) { return r.body; }
	function announcement(a) {
		return { id: "AN-" + a.id, no: a.id, type: a.type, en: a.titleEn, ar: a.titleAr, body_en: a.bodyEn, body_ar: a.bodyAr, audience: { kind: a.audienceRole ? "role" : "all", value: a.audienceRole || "" },
			from: local(a.from), until: local(a.until), pinned: a.pinned, state: a.state, author: a.author, revision: a.revision, updated: local(a.updatedAt) };
	}
	function input(e, publish, revision) {
		return { revision: revision, type: e.type, titleEn: e.en, titleAr: e.ar, bodyEn: e.body_en, bodyAr: e.body_ar, audience: e.aud, role: e.aud === "role" ? e.audValue : null,
			from: e.from ? new Date(e.from).toISOString() : null, until: e.until ? new Date(e.until).toISOString() : null, pinned: !!e.pinned, publish: !!publish };
	}

	return {
		local: local,
		page: function (q) { return api.get(F, q); },
		post: function (domain, text) { return api.post(F + "/posts", { domain: domain, body: text }).then(body); },
		removePost: function (key) { return api.del(F + "/posts/" + key.slice(5)); },
		comment: function (item, text) { return api.post(F + "/comments", { item: item, body: text }).then(body); },
		removeComment: function (id) { return api.del(F + "/comments/" + id); },
		like: function (item, on) { return api.put(F + "/likes", { item: item, liked: on }).then(body); },
		/* Changes of the golden records the reader follows */
		records: function () { return api.get(F + "/records").then(function (l) { return l || []; }); },
		preference: function () { return api.get(F + "/preferences"); },
		prefer: function (p) { return api.put(F + "/preferences", { domains: p.domains, records: p.records, saved: p.saved }); },
		visited: function () { return api.post(F + "/visited", {}); },
		/* "@Sara Adel" as a person types it → "@sara@example.com", the name the service knows. Longest names first;
		   a name two people share stays as typed: it cannot tell whom it means. */
		mentions: function (text, ar) {
			return Directory.items(ar).then(function (list) {
				return Directory.items(!ar).then(function (more) {
					var all = list.concat(more), whose = {};
					all.forEach(function (p) { (whose[p.text] = whose[p.text] || {})[p.key] = 1; });
					all.filter(function (p) { return p.text && Object.keys(whose[p.text]).length === 1; }).sort(function (a, b) { return b.text.length - a.text.length; })
						.forEach(function (p) { text = text.split("@" + p.text).join("@" + p.key); });
					return text;
				});
			}, function () { return text; });
		},

		current: function () { return api.get(A + "/current").then(function (l) { return (l || []).map(announcement); }); },
		all: function () { return api.get(A).then(function (l) { return (l || []).map(announcement); }); },
		reach: function (role) { return api.get(A + "/reach", { role: role }).then(function (r) { return r.users; }); },
		create: function (e, publish) { return api.post(A, input(e, publish)).then(function (r) { return announcement(r.body); }); },
		save: function (a, e, publish) { return api.put(A + "/" + a.no, input(e, publish, a.revision)).then(function (r) { return announcement(r.body); }); },
		retire: function (a) { return api.post(A + "/" + a.no + "/retire", {}); },
		remove: function (a) { return api.del(A + "/" + a.no); },
		history: function (a) {
			return api.get("api/v1/audit", { area: "setting", q: a.id }).then(function (l) { return (l || []).filter(function (x) { return x.object === a.id; }); }, function () { return []; });
		}
	};
});
