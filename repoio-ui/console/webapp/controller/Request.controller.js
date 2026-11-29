sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/json/JSONModel",
	"repoio/console/util/api",
	"repoio/console/util/domains",
	"repoio/console/util/requests",
	"sap/m/Dialog",
	"sap/m/TextArea",
	"sap/m/Label",
	"sap/m/Button",
	"sap/m/VBox",
	"sap/m/MessageToast"
], function (BaseController, JSONModel, api, Domains, Req, Dialog, TextArea, Label, Button, VBox, MessageToast) {
	"use strict";
	var ICON = { Draft: "sap-icon://document", Submitted: "sap-icon://paper-plane", Approved: "sap-icon://accept", Rejected: "sap-icon://decline",
		Withdrawn: "sap-icon://undo", Deployed: "sap-icon://database", "In approval": "sap-icon://process" };
	return BaseController.extend("repoio.console.controller.Request", {
		onInit: function () {
			this.getView().setModel(new JSONModel({ changes: [], history: [] }), "rq");
			this.router().getRoute("request").attachPatternMatched(this._matched, this);
		},
		_m: function () { return this.getView().getModel("rq"); },
		_label: function (k) { var key = "p.f." + k, b = this.getOwnerComponent().bundle; return b.hasText(key) ? b.getText(key) : k; },
		_matched: function (oEvent) { this._id = oEvent.getParameter("arguments").id; this._load(); },
		_load: function () {
			var that = this, m = this._m();
			m.setData({ busy: true, changes: [], history: [], error: "" });
			Promise.all([api.get("api/v1/changeRequests/" + this._id), api.get("api/v1/changeRequests/" + this._id + "/history")]).then(function (r) {
				that._show(r[0], r[1]);
			}).catch(function (e) { m.setProperty("/error", e.status === 404 ? that.text("p.rq.notFound") : api.message(e, that.lang() === "ar")); })
				.finally(function () { m.setProperty("/busy", false); });
		},
		_show: function (cr, history) {
			var that = this, m = this._m(), me = this.getOwnerComponent().getModel("view").getProperty("/me") || {},
				roles = me.roles || [], myId = me.user && me.user.id, mineReq = cr.requester && cr.requester.id === myId,
				row = Req.row(this, cr), p = cr.payload || {};
			this._cr = cr;
			var flat = [];
			Object.keys(p).forEach(function (k) {
				var v = p[k];
				if (v && typeof v === "object" && !Array.isArray(v)) {
					Object.keys(v).forEach(function (c) { flat.push({ label: that._label(k) + " · " + that._label(c), value: String(v[c]) }); });
				} else if (Array.isArray(v)) {
					flat.push({ label: that._label(k), value: v.map(function (e) { return typeof e === "object" ? Object.values(e).filter(Boolean).join(" / ") : e; }).join("\n") });
				} else { flat.push({ label: that._label(k), value: v === null ? "—" : String(v) }); }
			});
			m.setData(Object.assign(m.getData(), {
				title: cr.crNumber + " · " + row.typeText, subtitle: row.subject, stateText: row.stateText, stateState: row.stateState,
				priorityText: row.priorityText, priorityState: row.priorityState, changes: flat,
				noChanges: cr.type === "Deactivate" ? this.text("p.rq.deactivateNote") : "—",
				domainText: row.domainText, repository: cr.repository, masterId: cr.masterId || "", requesterName: row.requesterName,
				created: (cr.createdAt || "").replace("T", " ").slice(0, 16), reasonText: cr.reason || "—",
				baseVersionText: cr.baseVersion === null || cr.baseVersion === undefined ? this.text("p.rq.noBase") : String(cr.baseVersion),
				deployedNote: cr.state === "Deployed" ? this.text("p.rq.deployed") : cr.state === "Approved" ? this.text("p.rq.approvedNote") : "",
				canSubmit: mineReq && cr.state === "Draft",
				canWithdraw: mineReq && (cr.state === "Draft" || cr.state === "Submitted"),
				canDecide: !mineReq && cr.state === "Submitted" && roles.indexOf("STEWARD") > -1,
				history: (history || []).map(function (h) {
					return { title: that.text("p.crState." + h.toState.replace(" ", "")) + " · " + ((h.actor && (h.actor.displayName || h.actor.username)) || ""),
						comment: h.comment || "", at: (h.at || "").replace("T", " ").slice(0, 16), icon: ICON[h.toState] || "sap-icon://history" };
				})
			}));
			m.refresh(true);
		},
		_act: function (action, comment) {
			var that = this, m = this._m();
			m.setProperty("/busy", true);
			return api.post("api/v1/changeRequests/" + this._id + "/" + action, comment ? { comment: comment } : {}, api.ifMatch(this._cr.version))
				.then(function () { MessageToast.show(that.text("p.rq.done." + action)); that._load(); })
				.catch(function (e) {
					m.setProperty("/busy", false);
					m.setProperty("/error", e.status === 412 ? that.text("p.rq.stale") : api.message(e, that.lang() === "ar"));
				});
		},
		_ask: function (titleKey, required, fn) {
			var that = this, oArea = new TextArea({ rows: 4, width: "100%", growing: true }),
				oDlg = new Dialog({ title: this.text(titleKey), contentWidth: "28rem",
					content: [new VBox({ renderType: "Bare", items: [new Label({ text: this.text("p.rq.comment"), required: required }), oArea] }).addStyleClass("sapUiSmallMargin")],
					beginButton: new Button({ text: this.text(titleKey), type: "Emphasized", press: function () {
						var v = oArea.getValue().trim();
						if (required && !v) { oArea.setValueState("Error"); oArea.setValueStateText(that.text("p.rq.commentRequired")); return; }
						oDlg.close(); fn(v);
					} }),
					endButton: new Button({ text: this.text("p.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			this.getView().addDependent(oDlg);
			oDlg.open();
		},
		onSubmit: function () { this._act("submit"); },
		onWithdraw: function () { this._ask("p.rq.withdraw", false, this._act.bind(this, "withdraw")); },
		onApprove: function () { this._ask("p.rq.approve", false, this._act.bind(this, "approve")); },
		onReject: function () { this._ask("p.rq.reject", true, this._act.bind(this, "reject")); },
		onOpenRecord: function () { if (this._cr.masterId) { this.router().navTo("goldenRecord", { repo: this._cr.domain + "s", id: this._cr.masterId }); } }
	});
});
