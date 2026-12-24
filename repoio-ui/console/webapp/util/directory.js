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

	return {
		load: load,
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
