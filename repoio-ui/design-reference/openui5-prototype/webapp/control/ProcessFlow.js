/* Process flow (J4): the steps of a change request as lanes with a status ring, and a card per step joined by connectors —
   the look of SAP Fiori's Process Flow. sap.suite.ui.commons.ProcessFlow ships with SAPUI5 only, not with OpenUI5, so the
   prototype draws it itself (CLAUDE.md: OpenUI5 control coverage); it uses the theme's colours and mirrors for RTL.
   lanes: [{ title, icon, state }]  state: done | current | blocked | paused | todo | stopped
   nodes: [{ lane, title, sub, status, statusState, statusIcon, lines: [text], planned, deleg: [{ title, text, lines: [text], icon, past }] — drawn as cards under the node }]  statusState: Success | Error | Warning | Information | None */
sap.ui.define(["sap/ui/core/Control", "sap/ui/core/IconPool"], function (Control, IconPool) {
	"use strict";

	var esc = function (s) { return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); },
		icon = function (src, cls) {
			var i = IconPool.getIconInfo(src || "sap-icon://circle-task");
			return i ? "<span class=\"" + cls + "\" aria-hidden=\"true\" style=\"font-family:'" + i.fontFamily + "'\">" + i.content + "</span>" : "";
		};

	return Control.extend("repoio.proto.control.ProcessFlow", {
		metadata: {
			properties: {
				lanes: { type: "object", defaultValue: [] },
				nodes: { type: "object", defaultValue: [] }
			}
		},
		renderer: {
			apiVersion: 2,
			render: function (rm, c) {
				var lanes = c.getLanes() || [], nodes = c.getNodes() || [], n = Math.max(1, lanes.length), html = [];
				rm.openStart("div", c).class("repoioPf").style("--pf-cols", String(n)).openEnd();
				// Lane headers: status ring, then the lane name; chevrons between lanes
				html.push("<div class=\"repoioPfLanes\">");
				lanes.forEach(function (l, i) {
					html.push("<div class=\"repoioPfLane\" data-state=\"" + esc(l.state) + "\">" +
						(i ? "<span class=\"repoioPfChev\" aria-hidden=\"true\">›››</span>" : "") +
						"<div class=\"repoioPfRing\">" + icon(l.icon, "repoioPfRingIcon") + "</div>" +
						"<div class=\"repoioPfLaneTitle\">" + esc(l.title) + "</div></div>");
				});
				html.push("</div><div class=\"repoioPfNodes\">");
				lanes.forEach(function (l, i) {
					var mine = nodes.filter(function (x) { return x.lane === i; }), last = i === lanes.length - 1;
					html.push("<div class=\"repoioPfCol\"" + (last ? "" : " data-link=\"" + (mine.length && lanes[i + 1] && lanes[i + 1].state !== "todo" ? "on" : "off") + "\"") + ">");
					mine.forEach(function (x) {
						html.push("<div class=\"repoioPfNode" + (x.planned ? " repoioPfPlanned" : "") + "\" data-state=\"" + esc(x.statusState || "None") + "\">" +
							"<div class=\"repoioPfNodeTitle\">" + esc(x.title) + "</div>" +
							(x.sub ? "<div class=\"repoioPfNodeSub\">" + esc(x.sub) + "</div>" : "") +
							"<div class=\"repoioPfStatus\">" + icon(x.statusIcon, "repoioPfStatusIcon") + "<span>" + esc(x.status) + "</span></div>" +
							(x.lines || []).filter(Boolean).map(function (t) { return "<div class=\"repoioPfLine\">" + esc(t) + "</div>"; }).join("") + "</div>");
						// Delegations: their own cards under the step card, in the same lane, joined to it by a short vertical line
						(x.deleg || []).forEach(function (d) {
							html.push("<div class=\"repoioPfDeleg" + (d.past ? " repoioPfDelegPast" : "") + "\">" +
								"<div class=\"repoioPfDelegHead\">" + icon(d.icon || "sap-icon://forward", "repoioPfDelegIcon") + "<span>" + esc(d.title) + "</span></div>" +
								"<div class=\"repoioPfDelegText\">" + esc(d.text) + "</div>" +
								(d.lines || []).filter(Boolean).map(function (t) { return "<div class=\"repoioPfDelegSub\">" + esc(t) + "</div>"; }).join("") + "</div>");
						});
					});
					html.push("</div>");
				});
				html.push("</div>");
				rm.unsafeHtml(html.join(""));
				rm.close("div");
			}
		}
	});
});
