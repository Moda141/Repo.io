sap.ui.define(["repoio/console/util/domains"], function (Domains) {
	"use strict";
	/* Presentation of change requests as the API returns them (json/schema/entity/changeRequest.json). */
	var STATE = { Draft: "None", Submitted: "Information", "In approval": "Information", Approved: "Success", Deployed: "Success",
		Rejected: "Error", Withdrawn: "None" };
	var PRIO = { Low: "None", Medium: "Information", High: "Warning", Critical: "Error" };
	return {
		STATES: ["Draft", "Submitted", "In approval", "Approved", "Deployed", "Rejected", "Withdrawn"],
		stateState: function (s) { return STATE[s] || "None"; },
		priorityState: function (p) { return PRIO[p] || "None"; },
		subject: function (cr) {
			var p = cr.payload || {}, n = p[Domains.nameField(cr.domain)];
			return n || cr.masterId || cr.crNumber;
		},
		ageDays: function (iso) { var t = Date.parse(iso); return isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 86400000)); },
		row: function (c, cr) {
			var age = this.ageDays(cr.createdAt), u = cr.requester || {};
			return Object.assign({}, cr, {
				typeText: c.text("p.crType." + cr.type), subject: this.subject(cr), domainText: c.text("nav." + Domains.navKey(cr.domain)),
				requesterName: u.displayName || u.username || "",
				priorityText: c.text("p.prio." + cr.priority), priorityState: this.priorityState(cr.priority),
				stateText: c.text("p.crState." + cr.state.replace(" ", "")), stateState: this.stateState(cr.state),
				age: age === null ? "—" : c.text("p.or.days", [age])
			});
		}
	};
});
