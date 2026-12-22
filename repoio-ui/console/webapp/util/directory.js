/* The people a page offers in a picker (owner, reviewer, approver, assignee): the platform's active users from
   GET /api/v1/users/directory, never sample names. Loaded once a minute at most; "me" is the signed-in user. */
sap.ui.define(["repoio/console/util/api"], function (api) {
	"use strict";
	var cache = null, at = 0, me = "", mine = [], list = [];

	function load() {
		if (!cache || Date.now() - at > 60000) {
			at = Date.now();
			cache = Promise.all([api.get("api/v1/users/directory").catch(function () { return []; }),
				api.get("api/v1/auth/me").catch(function () { return null; })]).then(function (r) {
				list = r[0] || [];
				me = r[1] && r[1].user ? r[1].user.username : "";
				mine = (r[1] && r[1].roles) || [];
				return list;
			});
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
					return !(opts.notMe && u.username === me) &&
						(!opts.roles || (u.roles || []).some(function (r) { return opts.roles.indexOf(r) > -1; }));
				}).map(function (u) {
					return { key: u.username, text: label(u, ar), sub: (ar ? u.jobTitleAr || u.jobTitleEn : u.jobTitleEn) || u.username };
				});
			});
		},
		/* Whether the signed-in user holds a role, once loaded; the service decides, the page only leaves out what it would refuse */
		has: function (role) { return mine.indexOf(role) > -1; },
		me: function () { return load().then(function () { return me; }); },
		/* The name to show for a username already loaded (the username itself otherwise) */
		name: function (username, ar) {
			var u = list.filter(function (x) { return x.username === username; })[0];
			return u ? label(u, ar) : username;
		}
	};
});
