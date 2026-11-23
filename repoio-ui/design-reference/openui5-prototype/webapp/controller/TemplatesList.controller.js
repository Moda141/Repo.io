sap.ui.define([
	"repoio/proto/controller/BaseController",
	"repoio/proto/util/templates",
	"sap/ui/model/json/JSONModel",
	"sap/ui/core/Fragment"
], function (BaseController, Tpl, JSONModel, Fragment) {
	"use strict";

	var STATUS = {
		draft: ["None", "sap-icon://edit"], inReview: ["Warning", "sap-icon://pending"], approved: ["Information", "sap-icon://approvals"],
		published: ["Success", "sap-icon://sys-enter-2"], archived: ["None", "sap-icon://inbox"]
	};

	/* Template authoring (J6, ADR-0015): the templates of the steward's granted domains. In the product the list comes from
	   the templates API, filtered by role→domain grants on the server; new templates and their versions are stored in the
	   control plane. The prototype keeps changes in the page's model for the session. */
	return BaseController.extend("repoio.proto.controller.TemplatesList", {
		STATUS: STATUS,
		onInit: function () {
			this.getView().setModel(new JSONModel({ q: "", st: "all", domain: "all", rows: [], domains: [], k: {} }), "tl");
			this.router().getRoute("templates").attachPatternMatched(this._onMatched, this);
		},
		_T: function () { return this.getOwnerComponent().getModel("templates").getData(); },
		_onMatched: function () {
			var that = this;
			Promise.all([this.getOwnerComponent().getModel("templates").dataLoaded(), this.data().dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				that._apply();
			});
		},
		_domainText: function (id) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === id; })[0];
			return this.domainName(d) || id;
		},
		_apply: function () {
			var T = this._T(), m = this.getView().getModel("tl"), ar = this.lang() === "ar", that = this,
				q = (m.getProperty("/q") || "").trim().toLowerCase(), st = m.getProperty("/st"), dom = m.getProperty("/domain");
			m.setProperty("/domains", [{ key: "all", text: this.text("tl.allDomains") }].concat(T.grants.map(function (g) { return { key: g, text: that._domainText(g) }; })));
			var all = T.templates.filter(function (t) { return T.grants.indexOf(t.domain) >= 0; });
			var k = { published: 0, review: 0, drafts: 0, requests: 0 };
			all.forEach(function (t) {
				var w = t.draft || t;
				if (t.status === "published") { k.published++; }
				if (w.status === "inReview" || w.status === "approved") { k.review++; }
				if (w.status === "draft") { k.drafts++; }
				k.requests += t.usage.requests;
			});
			m.setProperty("/k", k);
			var rows = all.filter(function (t) {
				var w = t.draft || t;
				if (dom !== "all" && t.domain !== dom) { return false; }
				if (st === "published" && t.status !== "published") { return false; }
				if (st === "work" && ["draft", "inReview", "approved"].indexOf(w.status) < 0) { return false; }
				if (st === "archived" && t.status !== "archived") { return false; }
				return !q || [t.id, t.en, t.ar].join(" ").toLowerCase().indexOf(q) >= 0;
			}).map(function (t) {
				var s = STATUS[t.status], u = t.usage, rate = u.requests ? u.rejected / u.requests * 100 : null,
					draft = t.draft ? that.text("tl.draftOf", [t.draft.version, that.text("ts.st." + t.draft.status)]) : "";
				return {
					id: t.id, name: ar ? t.ar : t.en, desc: ar ? t.descAr : t.descEn, domainText: that._domainText(t.domain),
					typeText: that.text("ts.type." + t.type), typeIcon: (T.types.filter(function (x) { return x.key === t.type; })[0] || {}).icon,
					versionText: "v" + t.version, statusText: that.text("ts.st." + t.status), statusState: s[0], statusIcon: s[1], draftText: draft,
					owner: that.personLabel(t.owner), updated: (t.draft || t).updated, requests: u.requests ? u.requests.toLocaleString(ar ? "ar-EG" : "en-US") : "–",
					rejectText: rate === null ? "–" : rate.toLocaleString(ar ? "ar-EG" : "en-US", { maximumFractionDigits: 1 }) + "%",
					rejectState: rate === null ? "None" : rate >= 10 ? "Error" : rate >= 5 ? "Warning" : "Success"
				};
			});
			m.setProperty("/rows", rows);
			m.setProperty("/title", this.text("tl.count", [rows.length]));
		},
		onFilter: function () { this._apply(); },
		onOpen: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("tl").getObject();
			this.router().navTo("template", { id: o.id });
		},

		/* New template: domain, request type, names. The starter layout for the type comes from the registry. */
		onNew: function () {
			var that = this, T = this._T();
			var m = new JSONModel({
				domain: T.grants[0], type: "", ar: "", en: "", hint: this.text("nt.hint"),
				domains: T.grants.map(function (g) { return { key: g, text: that._domainText(g) }; }),
				types: T.types.map(function (t) { return { key: t.key, icon: t.icon, text: that.text("ts.type." + t.key), desc: that.text("ts.typeDesc." + t.key), selected: false }; })
			});
			(this._pNew || (this._pNew = Fragment.load({ id: this.getView().getId(), name: "repoio.proto.fragment.NewTemplate", controller: this }).then(function (d) {
				that.getView().addDependent(d); return d;
			}))).then(function (d) { d.setModel(m, "nt"); that.byId("ntTypes").removeSelections(true); d.open(); });
		},
		onNewType: function (oEvent) {
			var m = this.byId("ntDialog").getModel("nt"), o = oEvent.getParameter("listItem").getBindingContext("nt").getObject();
			m.setProperty("/type", o.key);
			m.setProperty("/hint", this.text("nt.hint." + o.key));
		},
		onNewCancel: function () { this.byId("ntDialog").close(); },
		onNewClosed: function () {},
		onNewCreate: function () {
			var T = this._T(), m = this.byId("ntDialog").getModel("nt"), d = m.getData(), S = new Tpl.Studio(T, d.domain),
				type = T.types.filter(function (t) { return t.key === d.type; })[0], n = 1, id;
			do { id = "TPL_" + d.domain.replace(/s$/, "").toUpperCase() + "_" + d.type.toUpperCase() + (n > 1 ? "_" + n : ""); n++; } while (T.templates.some(function (t) { return t.id === id; }));
			var wfs = T.workflows.filter(function (w) { return w.domain === d.domain && (!type.secondApproval || w.secondApproval); });
			T.templates.unshift({
				id: id, domain: d.domain, type: d.type, en: d.en, ar: d.ar, descEn: "", descAr: "", status: "draft", version: 1, owner: T.me, approver: "",
				updated: this.getOwnerComponent().getModel("users").getProperty("/now") ? this.getOwnerComponent().getModel("users").getProperty("/now").replace("T", " ").slice(0, 16) : "",
				sections: S.starter(d.type),
				settings: { matchCheck: !!type.matchDefault, matchFields: type.matchDefault ? ["name", "mobile"] : [], attachments: type.secondApproval ? [d.domain === "vendors" ? "bank" : "tax"] : [],
					workflows: wfs.length === 1 ? [wfs[0].id] : [], writeback: [] },
				usage: { requests: 0, rejected: 0, corrected: [] }, history: [], isNew: true
			});
			this.byId("ntDialog").close();
			this.router().navTo("template", { id: id });
		}
	});
});
