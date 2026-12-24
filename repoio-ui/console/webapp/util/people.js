/* The people the console names (openspec/changes/person-quick-view): read from the platform's users once somebody is signed in,
   and found by user name, e-mail or display name, as the APIs name them one way or the other. Administrators get the whole user
   list, stewards the directory of colleagues; requesters neither, so names stay plain text for them. Never sample names. */
sap.ui.define(["repoio/console/util/api", "repoio/console/util/session"], function (api, Session) {
	"use strict";
	var P = {}, listeners = [], AGAIN_MS = 300000, at = 0;

	function initials(n) {
		return String(n || "").split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join("");
	}
	function person(u) {
		var en = u.displayName || u.displayNameAr || u.username, admin = u.mustChangePassword !== undefined;  // the administrators' list
		return { username: u.username, id: u.employeeId || u.username, ar: u.displayNameAr || en, en: en, initials: initials(en),
			role_ar: u.jobTitleAr || u.jobTitleEn || "", role_en: u.jobTitleEn || u.jobTitleAr || "", team: u.teamId || "", email: u.email || "", manager: u.managerEmail || "",
			roles: u.roles || [], active: u.active, full: admin, mobile: u.mobile || "", lastSignIn: u.lastSignInAt || "", mustChange: !!u.mustChangePassword,
			validFrom: u.validFrom || "", validTo: u.validTo || "" };
	}
	var People = {
		get: function (name) { return name ? P[name] || P[String(name).toLowerCase()] : undefined; },
		/* The name to show: the person's in the page's language, or what was given for somebody not known */
		label: function (name, ar) { var p = People.get(name); return p ? (ar ? p.ar : p.en) : name; },
		/* The users as the API lists them. A display name two people share finds nobody: it cannot tell whom it means */
		fill: function (list) {
			var all = (list || []).map(person), names = {}, next = {};
			all.forEach(function (p) { [p.ar, p.en].forEach(function (n, i, a) { if (n && a.indexOf(n) === i) { names[n] = (names[n] || 0) + 1; } }); });
			all.forEach(function (p) { [p.ar, p.en].forEach(function (n) { if (names[n] === 1) { next[n] = p; } }); });
			all.forEach(function (p) { if (p.email) { next[p.email.toLowerCase()] = p; } });
			all.forEach(function (p) { next[p.username] = p; });
			P = next; at = Date.now();
			listeners.slice().forEach(function (fn) { fn(); });
		},
		load: function () {
			if (!Session.has("STEWARD") && !Session.has("ADMIN")) { return Promise.resolve(); }
			at = Date.now();
			return api.get(Session.has("ADMIN") ? "api/v1/users" : "api/v1/users/directory", Session.has("ADMIN") ? undefined : { all: true }).then(People.fill, function () { /* names stay plain text */ });
		},
		/* A name nobody has yet may belong to somebody created since: read again, at most every five minutes */
		missed: function () { if (at && Date.now() - at > AGAIN_MS) { People.load(); } },
		onChange: function (fn) { listeners.push(fn); },
		offChange: function (fn) { listeners = listeners.filter(function (x) { return x !== fn; }); }
	};
	return People;
});
