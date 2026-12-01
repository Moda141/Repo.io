/* Display details (initials, role, team) of people the console has met: filled at run time from the platform's users
   (User management); it starts empty and holds no sample names. Pickers use util/directory (GET /api/v1/users/directory). */
sap.ui.define([], function () {
	"use strict";
	var P = {};
	return {
		get: function (name) { return P[name]; },
		names: function () { return Object.keys(P); },
		/* Add a person created in the console (manual fallback, ADR-0009) so avatars and quick views work for them. */
		add: function (name, o) { if (!P[name]) { P[name] = o; } },
		/* Replace a manual person after an edit. */
		put: function (name, o, sOld) { if (sOld && sOld !== name) { delete P[sOld]; } P[name] = o; }
	};
});
