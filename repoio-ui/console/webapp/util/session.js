/*
 * The signed-in user (GET /api/v1/auth/me), kept in one place: the shell starts it, every page and helper reads it here.
 * No page exists before it starts (Component.startPages), so nothing can be built, or kept, with nobody's roles.
 */
sap.ui.define([], function () {
	"use strict";
	var me = null, go = null, started = new Promise(function (ok) { go = ok; });
	var renewed = null, again = null, onEnd = function () { };
	return {
		/* body: the answer of sign-in or /auth/me. One user per load of the page: another user means a new load */
		start: function (body) { me = body; go(body); if (again) { again(); renewed = again = null; } },
		/* fn: what the shell does when the service ends the session (idle or absolute limit) */
		whenEnded: function (fn) { onEnd = fn; },
		/* The service no longer knows the session: resolves once the user has signed in again, so a call can be repeated */
		ended: function () {
			if (!renewed) { renewed = new Promise(function (ok) { again = ok; }); onEnd(); }
			return renewed;
		},
		/* Resolves with the session once somebody is signed in */
		ready: function () { return started; },
		current: function () { return me; },
		username: function () { return (me && me.user && me.user.username) || ""; },
		roles: function () { return (me && me.roles) || []; },
		/* The service decides; a page only leaves out what it would refuse */
		has: function (role) { return this.roles().indexOf(role) > -1; }
	};
});
