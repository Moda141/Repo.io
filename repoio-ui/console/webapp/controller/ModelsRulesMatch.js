/* Models & rules: the match rules editor (openspec/changes/match-rules-in-model): roles and comparisons per attribute,
   segments with their own roles, separators, stopwords and the blocking cost estimate. Split out of
   ModelsRules.controller.js (CLAUDE.md rule 18); mixed into that controller, so `this` is the page's controller. */
sap.ui.define([
	"sap/m/MessageBox",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/Label",
	"sap/m/Input",
	"sap/m/Text",
	"sap/m/TextArea",
	"sap/m/MessageStrip",
	"sap/ui/layout/form/SimpleForm",
	"sap/m/List",
	"sap/m/StandardListItem"
], function (MessageBox, Dialog, Button, Label, Input, Text, TextArea, MessageStrip, SimpleForm, List, StandardListItem) {
	"use strict";

	return {
	/* ---------- match rules (openspec/changes/match-rules-in-model) ----------
	   The repository's owners choose how its records match: a role and a comparison per attribute, a segment's own
	   roles, the separator of an overlap, and the stopwords of a similar-text attribute. The server checks them at
	   publish and the stream turns them into Splink settings; this screen only edits and shows the cost. */
	_showRules: function (m) {
		var that = this, vm = this.viewModel(), mt = m.match || (m.match = {}), attrs = m.attributes || [], segs = mt.segments || {},
			prev = vm.getProperty("/mr/rr") || {};
		if (this._rrModel !== m.key) { this._rrScope = ""; this._rrModel = m.key; prev = {}; this._rmLoad(m); this._trLoad(m); }
		if (this._rrScope && !segs[this._rrScope]) { this._rrScope = ""; }
		var scope = this._rrScope, own = scope ? (segs[scope] || {}).roles : null, roles = own && Object.keys(own).length ? own : mt.roles || {};
		vm.setProperty("/mr/rr", {
			segBy: mt.segmentBy || "", scope: scope, holdFindings: !!mt.holdFindings,
			segByItems: [{ key: "", text: this.text("mr.rr.segNone") }].concat(attrs.filter(function (a) { return a.type === "code" || a.type === "text"; })
				.map(function (a) { return { key: a.name, text: that._attrLabel(a) }; })),
			scopes: [{ key: "", text: this.text("mr.rr.scopeModel") }].concat(Object.keys(segs).sort().map(function (v) { return { key: v, text: v }; })),
			scopeHint: !scope ? this.text("mr.rr.hintModel") : own && Object.keys(own).length ? this.text("mr.rr.hintSeg", [scope]) : this.text("mr.rr.hintInherit", [scope]),
			roleItems: ["identifier", "similar", "agree", "evidence", "none"].map(function (k) { return { key: k, text: that.text("mr.rr.r." + k) }; }),
			compareItems: ["exact", "overlap", "similar"].map(function (k) { return { key: k, text: that.text("mr.rr.c." + k) }; }),
			rows: attrs.map(function (a) {
				var r = roles[a.name] || {}, role = r.role || "none";
				return { attr: a.name, label: that._attrLabel(a), tech: a.name + " · " + that.text("p.mr.type." + a.type), role: role,
					compare: r.compare || "exact", separator: r.separator || "", canCompare: role === "agree" || role === "evidence",
					gate: r.minSimilarity === undefined || r.minSimilarity === null ? "" : String(r.minSimilarity) };
			}),
			stop: attrs.filter(function (a) { return that._rrSimilar(mt, a.name); }).map(function (a) {
				var w = (mt.stopwords || {})[a.name] || [];
				return { attr: a.name, label: that._attrLabel(a), wordsText: w.length ? w.join(that._ar() ? "، " : ", ") : that.text("mr.rr.stopNone") };
			}),
			blocks: prev.blocks || [], costTitle: prev.costTitle || "", costNote: prev.costNote || "",
			hasRoles: Object.keys(mt.roles || {}).length > 0,
			// the Segments tab lists the rules' segments; a segment without roles of its own uses the model's
			segCount: Object.keys(segs).length, segTitle: this.text("mr.rr.segTitle", [Object.keys(segs).length]),
			segRows: Object.keys(segs).sort().map(function (v) {
				var r = (segs[v] || {}).roles || {}, n = Object.keys(r).length;
				return { key: v, text: v, rolesText: n ? that.text("mr.rr.segOwn", [n]) : that.text("mr.rr.segInherit") };
			})
		});
	},
	_rrSimilar: function (mt, attr) {
		var is = function (roles) { return ((roles || {})[attr] || {}).role === "similar"; };
		return is(mt.roles) || Object.keys(mt.segments || {}).some(function (v) { return is((mt.segments[v] || {}).roles); });
	},
	/* The roles the edit applies to: the model's, or the segment's own (a segment's first edit starts from the model's) */
	_rrRoles: function () {
		var mt = this._model().match, scope = this._rrScope;
		mt.roles = mt.roles || {};
		if (!scope) { return mt.roles; }
		var seg = mt.segments[scope] = mt.segments[scope] || {};
		if (!seg.roles || !Object.keys(seg.roles).length) { seg.roles = JSON.parse(JSON.stringify(mt.roles)); }
		return seg.roles;
	},
	_rrChanged: function () { this._model().dirty = true; this._refresh(); },
	_rrRow: function (oEvent) { return oEvent.getSource().getBindingContext("view").getObject(); },
	onRrSegBy: function (oEvent) {
		var mt = this._model().match;
		mt.segmentBy = oEvent.getParameter("selectedItem").getKey() || null;
		if (!mt.segmentBy) { mt.segments = {}; this._rrScope = ""; }
		this._rrChanged();
	},
	onRrScope: function (oEvent) { this._rrScope = oEvent.getParameter("item").getKey(); this._refresh(); },
	onRrAddSeg: function () {
		var that = this, mt = this._model().match, oVal = new Input({ width: "100%", placeholder: "Z01" }),
			oDlg = new Dialog({ title: this.text("mr.rr.addSegTitle"), contentWidth: "24rem",
				content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
					new Label({ text: this.text("mr.rr.segValue", [mt.segmentBy]), required: true }), oVal,
					new Text({ text: this.text("mr.rr.segValueHint") }).addStyleClass("repoioUmMuted")] })],
				beginButton: new Button({ text: this.text("mr.rr.addSeg"), type: "Emphasized", press: function () {
					var v = oVal.getValue().trim();
					if (!v || (mt.segments || {})[v]) { oVal.setValueState("Error").setValueStateText(that.text(v ? "mr.rr.segTaken" : "mr.v.required")); return; }
					mt.segments = mt.segments || {};
					mt.segments[v] = { roles: JSON.parse(JSON.stringify(mt.roles || {})) };
					that._rrScope = v;
					oDlg.close();
					that._rrChanged();
				} }),
				endButton: new Button({ text: this.text("common.cancel"), press: function () { oDlg.close(); } }),
				afterClose: function () { oDlg.destroy(); } });
		this.getView().addDependent(oDlg);
		oDlg.open();
	},
	/* From the Segments tab: edit a segment's roles in the Match tab */
	onRrEditSeg: function (oEvent) {
		this._rrScope = this._rrRow(oEvent).key;
		this.viewModel().setProperty("/mr/tab", "match");
		this._refresh();
	},
	onRrDelSeg: function (oEvent) {
		var that = this, mt = this._model().match, ctx = oEvent && oEvent.getSource().getBindingContext("view"),
			v = ctx && ctx.getObject().key !== undefined && ctx.getPath().indexOf("/segRows/") > -1 ? ctx.getObject().key : this._rrScope;
		MessageBox.confirm(this.text("mr.rr.delSegConfirm", [v]), { onClose: function (x) {
			if (x !== MessageBox.Action.OK) { return; }
			delete mt.segments[v];
			that._rrScope = "";
			that._rrChanged();
		} });
	},
	onRrRole: function (oEvent) {
		var row = this._rrRow(oEvent), roles = this._rrRoles(), role = oEvent.getParameter("selectedItem").getKey();
		if (role === "none") { delete roles[row.attr]; } else {
			var r = roles[row.attr] || {};
			r.role = role;
			if (role !== "agree" && role !== "evidence") { delete r.compare; delete r.separator; }
			if (role !== "similar") { delete r.minSimilarity; }
			roles[row.attr] = r;
		}
		this._rrChanged();
	},
	onRrCompare: function (oEvent) {
		var row = this._rrRow(oEvent), roles = this._rrRoles(), r = roles[row.attr] || (roles[row.attr] = { role: row.role });
		r.compare = oEvent.getParameter("selectedItem").getKey();
		if (r.compare !== "overlap") { delete r.separator; }
		this._rrChanged();
	},
	onRrSep: function (oEvent) {
		var row = this._rrRow(oEvent), roles = this._rrRoles(), r = roles[row.attr] || (roles[row.attr] = { role: row.role, compare: "overlap" });
		r.separator = oEvent.getParameter("value");
		this._rrChanged();
	},
	/* §5: the least similarity two values need to be compared at all (similar text), empty = none; the server checks 50–100 */
	onRrGate: function (oEvent) {
		var row = this._rrRow(oEvent), roles = this._rrRoles(), r = roles[row.attr] || (roles[row.attr] = { role: row.role }),
			v = String(oEvent.getParameter("value") || "").trim();
		if (v === "") { delete r.minSimilarity; } else { r.minSimilarity = Number(v); }
		this._rrChanged();
	},
	/* §5: every data-quality rule holds, so a record with a finding waits in Quarantine instead of being compared */
	onRrHold: function (oEvent) {
		var mt = this._model().match;
		if (oEvent.getParameter("state")) { mt.holdFindings = true; } else { delete mt.holdFindings; }
		this._rrChanged();
	},
	/* The rules are read from the saved model, so an edited one is saved as the draft first */
	_rrSaved: function () {
		var that = this, m = this._model();
		if (m.apiId && !m.dirty) { return Promise.resolve(m); }
		return new Promise(function (resolve, reject) {
			sap.ui.require(["repoio/console/util/live"], function (Live) {
				Live.saveModel(m, false).then(function () {
					that._src = that.getOwnerComponent().getModel("rules").getData();
					var fresh = that._src.models.filter(function (x) { return x.key === m.key; })[0];
					if (fresh) {
						var copy = JSON.parse(JSON.stringify(fresh)), i = that._w.models.map(function (x) { return x.key; }).indexOf(m.key);
						copy.dirty = true;
						that._w.models[i] = copy;
						resolve(copy);
					} else { resolve(m); }
				}, reject);
			});
		});
	},
	_rrProfile: function () {
		var that = this;
		this.getView().setBusy(true);
		return this._rrSaved().then(function (m) {
			return new Promise(function (resolve, reject) {
				sap.ui.require(["repoio/console/util/live"], function (Live) { Live.matchProfile(m.apiId).then(resolve, reject); });
			});
		}).then(function (p) { that.getView().setBusy(false); return p; }, function (e) {
			that.getView().setBusy(false);
			MessageBox.error((e && e.detail) || that.text("p.rf.failed"));
			throw e;
		});
	},
	onRrEstimate: function () {
		var that = this;
		this._rrProfile().then(function (p) {
			var attrs = {}, vm = that.viewModel();
			(that._model().attributes || []).forEach(function (a) { attrs[a.name] = that._attrLabel(a); });
			vm.setProperty("/mr/rr/blocks", (p.blocks || []).map(function (b) {
				return { keyText: (b.key === "phones" ? that.text("mr.rr.phones") : attrs[b.key] || b.key) + " · " + that.text("mr.rr.k." + b.kind.replace(" ", "")),
					valuesText: that._int(b.values), largestText: that._int(b.largest), pairsText: that._int(b.pairs),
					pairsState: b.pairs > 2000000 ? "Warning" : "None", overText: that._int(b.overLimit), overState: b.overLimit ? "Warning" : "None" };
			}));
			vm.setProperty("/mr/rr/costTitle", that.text("mr.rr.costTitle", [that._int(p.total)]));
			vm.setProperty("/mr/rr/costNote", (p.notes || []).join(" "));
			that._refresh();
			that.onRrCost();
		});
	},
	/* the cost of each blocking key opens over the page, like the training and re-match results */
	onRrCost: function () { this.byId("costDialog").open(); },
	onRrStop: function (oEvent) {
		var that = this, row = this._rrRow(oEvent), attr = row.attr;
		this._rrProfile().then(function (p) {
			var mt = that._model().match, have = (mt.stopwords || {})[attr] || [], sug = (p.stopwords || {})[attr] || [],
				sugWords = sug.map(function (w) { return w.word; }),
				oList = new List({ mode: "MultiSelect", noDataText: that.text("mr.rr.stopNoSug"), items: sug.map(function (w) {
					return new StandardListItem({ title: w.word, info: that.text("mr.rr.stopCount", [that._int(w.count)]), selected: have.indexOf(w.word) > -1 });
				}) }),
				oMore = new TextArea({ width: "100%", rows: 2, value: have.filter(function (w) { return sugWords.indexOf(w) < 0; }).join(", ") }),
				oDlg = new Dialog({ title: that.text("mr.rr.stopDlg", [row.label]), contentWidth: "30rem",
					content: [new MessageStrip({ text: that.text("mr.rr.stopHint", [that._int(p.total)]), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMargin"),
						oList, new Label({ text: that.text("mr.rr.stopMore") }).addStyleClass("sapUiSmallMarginBegin"), oMore],
					beginButton: new Button({ text: that.text("common.save"), type: "Emphasized", press: function () {
						var words = oList.getSelectedItems().map(function (i) { return i.getTitle(); })
							.concat(oMore.getValue().split(/[,،\n]/).map(function (w) { return w.trim(); }).filter(Boolean));
						mt.stopwords = mt.stopwords || {};
						mt.stopwords[attr] = words.filter(function (w, i) { return words.indexOf(w) === i; });
						oDlg.close();
						that._rrChanged();
					} }),
					endButton: new Button({ text: that.text("common.cancel"), press: function () { oDlg.close(); } }),
					afterClose: function () { oDlg.destroy(); } });
			that.getView().addDependent(oDlg);
			oDlg.open();
		});
	}
	};
});
