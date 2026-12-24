/* The people a page offers in a picker (owner, reviewer, approver, assignee): the platform's active users from
   GET /api/v1/users/directory, never sample names. Loaded once a minute at most, and not kept when the read failed;
   who is signed in comes from util/session.js. */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/session"], function (api, Session) {
	"use strict";
	var cache = null, at = 0, list = [];

	function load() {
		if (!cache || Date.now() - at > 60000) {
			at = Date.now();
			cache = Session.ready().then(function () { return api.get("api/v1/users/directory"); }).then(function (l) { list = l || []; return list; },
				function () { at = 0; return list; });
		}
		return cache;
	}
	function label(u, ar) { return ((ar ? u.displayNameAr || u.displayName : u.displayName || u.displayNameAr) || u.username); }

	/* Arabic letters written either way, and capitals, find the same name */
	function fold(s) { return String(s || "").toLowerCase().replace(/[\u064b-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي"); }

	return {
		load: load,
		/* People whose name in either language, or user name, has a word that starts with what was typed after "@"; names that
		   start with it first. shared: another person has the same name. Nobody once a whole name and a space are typed. */
		search: function (typed, ar, max) {
			var q = fold(typed).replace(/\s+$/, ""), ended = /\s$/.test(typed);
			return load().then(function () {
				var seen = {}, names = function (u) { return [u.displayName, u.displayNameAr, u.username].filter(Boolean).map(fold); };
				if (ended && (!q || list.some(function (u) { return names(u).indexOf(q) > -1; }))) { return []; }
				list.forEach(function (u) { var n = label(u, ar); seen[n] = (seen[n] || 0) + 1; });
				return list.map(function (u) {
					var n = names(u), first = n.some(function (x) { return x.indexOf(q) === 0; });
					return { u: u, rank: first ? 0 : n.some(function (x) { return (" " + x).indexOf(" " + q) > -1; }) ? 1 : 2 };
				}).filter(function (x) { return x.rank < 2 && x.u.username !== Session.username(); })
					.sort(function (a, b) { return a.rank - b.rank || label(a.u, ar).localeCompare(label(b.u, ar)); }).slice(0, max)
					.map(function (x) {
						var n = label(x.u, ar), job = ar ? x.u.jobTitleAr || x.u.jobTitleEn : x.u.jobTitleEn || x.u.jobTitleAr;
						return { key: x.u.username, text: n, sub: [job, x.u.username].filter(Boolean).join(" · "), shared: seen[n] > 1 };
					});
			});
		},
		/* Picker items {key, text, sub}. opts.notMe leaves out the signed-in user (a reviewer is a second person);
		   opts.roles keeps users holding one of these roles. */
		items: function (ar, opts) {
			opts = opts || {};
			return load().then(function () {
				return list.filter(function (u) {
					return !(opts.notMe && u.username === Session.username()) &&
						(!opts.roles || (u.roles || []).some(function (r) { return opts.roles.indexOf(r) > -1; }));
				}).map(function (u) {
					return { key: u.username, text: label(u, ar), sub: (ar ? u.jobTitleAr || u.jobTitleEn : u.jobTitleEn) || u.username };
				});
			});
		},
		has: function (role) { return Session.has(role); },
		me: function () { return load().then(function () { return Session.username(); }); },
		/* The name to show for a username already loaded (the username itself otherwise) */
		name: function (username, ar) {
			var u = list.filter(function (x) { return x.username === username; })[0];
			return u ? label(u, ar) : username;
		}
	};
});
