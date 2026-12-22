sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/ui/model/Filter",
	"sap/ui/model/FilterOperator",
	"sap/m/MessageToast",
	"sap/m/Dialog",
	"sap/m/Button",
	"sap/m/TextArea",
	"sap/m/Label",
	"sap/m/List",
	"sap/m/StandardListItem",
	"sap/ui/unified/DateTypeRange",
	"sap/ui/core/library",
	"repoio/console/util/semantic",
	"repoio/console/util/live",
	"sap/m/MessageBox"
], function (BaseController, Filter, FilterOperator, MessageToast, Dialog, Button, TextArea, Label, List, StandardListItem, DateTypeRange, coreLibrary, Sem, Live, MessageBox) {
	"use strict";

	// v3: five cards by default (2026-12-15); a saved layout from before starts again from the default
	var LAYOUT_KEY = "repoio-proto-home-cards-v3",
		DEFAULT_CARDS = ["card_welcome", "card_attention", "card_recent", "card_actions", "card_golden"],
		TODAY = (function () { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }());

	return BaseController.extend("repoio.console.controller.Home", {
		onInit: function () {
			this.viewModel().setProperty("/lang", this.lang());
			this.viewModel().setProperty("/home", { f: { domain: "", source: "", status: "", period: "" }, filterText: "" });
			var oHome = this.getOwnerComponent().getModel("home");
			oHome.dataLoaded().then(this._onData.bind(this));
			this._restoreLayout();
			this.router().getRoute("home").attachPatternMatched(this._pinned, this);
		},

		/* The strip shows the live pinned announcement authored in Administration → Announcements (J13). In the product the
		   announcements API returns only what the viewer's audience allows; with none live, the strip hides. */
		_pinned: function () {
			var oHome = this.getOwnerComponent().getModel("home"), oA = this.getOwnerComponent().getModel("admin");
			Promise.all([oHome.dataLoaded(), oA.dataLoaded()]).then(function () {
				var d = oA.getData(), now = d.now.slice(0, 16);
				var a = d.announcements.filter(function (x) { return x.status === "published" && x.pinned && (!x.from || x.from <= now) && (!x.until || x.until > now); })[0];
				oHome.setProperty("/announcement", a ? { text_ar: a.ar + (a.body_ar ? " — " + a.body_ar : ""), text_en: a.en + (a.body_en ? " — " + a.body_en : "") } : null);
			});
		},

		_onData: function () {
			var oHome = this.getOwnerComponent().getModel("home");
			var that = this;
			this.data().dataLoaded().then(function () {
				that.viewModel().setProperty("/home/domainOptions", [{ key: "", text: that.text("common.all") }].concat(
					that.data().getProperty("/domains").map(function (d) { return { key: d.id, text: that.domainName(d) }; })));
				if (that.byId("fDomain")) { that.byId("fDomain").setSelectedKey(""); }
			});
			this._steps();
			this._live();
			this._drawCompleteness();
			var oCal = this.byId("runCalendar");
			oCal.setMinDate(new Date(TODAY.getFullYear(), TODAY.getMonth(), 1)).setMaxDate(new Date(TODAY.getFullYear(), TODAY.getMonth() + 1, 0));
			oCal.addSelectedDate(new DateTypeRange({ startDate: TODAY }));
			oCal.focusDate(TODAY);
			oHome.getProperty("/runDays").forEach(function (d) {
				oCal.addSpecialDate(new DateTypeRange({ startDate: new Date(d + "T00:00:00"), type: "Type08" }));
			});
		},

		/* Pipelines and merge candidates come from the same data as their pages (Data jobs, Match detection), so a row
		   opens the run or the pair it shows. */
		_live: function () {
			var that = this, C = this.getOwnerComponent(), oHome = C.getModel("home"), ar = this.lang() === "ar";
			Promise.all([C.getModel("runs").dataLoaded(), C.getModel("stewardship").dataLoaded()]).then(function () {
				var R = C.getModel("runs").getData(), STAGE = { ingest: "ingest", push: "ingest", stream: "stream", dq: "dq" },
					KEY = { Success: "pos", Warning: "crit", Error: "neg", Information: "run", None: "neutral" };
				var pipes = R.jobs.filter(function (j) { return STAGE[j.kind]; }).map(function (j) {
					var last = R.runs.filter(function (r) { return r.job === j.id; }).sort(function (a, b) { return a.start < b.start ? 1 : -1; })[0];
					if (!last) { return null; }
					var st = Sem.of("outcome", last.status);
					return { name: ar ? j.title_ar : j.title_en, stage: STAGE[j.kind], last: last.start.slice(0, 16), state: st[0], icon: st[1],
						stateKey: KEY[st[0]], runId: last.id };
				}).filter(Boolean).slice(0, 6);
				oHome.setProperty("/pipelines", pipes);
				var ok = pipes.filter(function (p) { return p.state === "Success" || p.state === "Information"; }).length;
				that.viewModel().setProperty("/home/pipeStatus", that.text("home.pipeStatus", [ok, pipes.length]));
				var SRC = { c4c: "C4C", s4: "ERP", csv: "CSV" }, open = C.getModel("stewardship").getProperty("/pairs").filter(function (p) { return p.state === "open"; });
				oHome.setProperty("/mergeCandidates", open.slice().sort(function (a, b) { return b.prob - a.prob; }).slice(0, 6).map(function (p) {
					return { id: p.id, customer: p.records[0].name, domain: p.domain ? p.domain + "s" : "customers", source: p.records.map(function (r) { return SRC[r.source] || r.source; })
						.filter(function (v, i, a) { return a.indexOf(v) === i; }).join(" · "), detected: p.since, score: Math.round(p.prob * 100) };
				}));
				oHome.setProperty("/mergeCandidatesTotal", open.length);
				that._updateCounts();
			});
		},

		_drawCompleteness: function () {
			var oHome = this.getOwnerComponent().getModel("home"), w = oHome.getProperty("/completeness/weeks"), c = this.colors, rtl = this.isRtl();
			this.byId("completenessChart").setOption({
				grid: { left: rtl ? 8 : 40, right: rtl ? 40 : 8, top: 12, bottom: 48 },
				legend: { bottom: 0, textStyle: { color: c.label, fontSize: 11 }, itemWidth: 10, itemHeight: 10 },
				tooltip: { trigger: "axis" },
				xAxis: { type: "category", inverse: rtl, data: w.map(function (x) { return x.week; }), axisLabel: { color: c.label }, axisLine: { lineStyle: { color: c.grid } } },
				yAxis: { type: "value", position: rtl ? "right" : "left", axisLabel: { color: c.label, formatter: function (v) { return v / 1000 + "K"; } }, splitLine: { lineStyle: { color: c.grid } } },
				series: [
					{ name: this.text("home.valid"), type: "bar", stack: "a", barWidth: 28, itemStyle: { color: c.brand }, data: w.map(function (x) { return x.valid; }) },
					{ name: this.text("home.issues"), type: "bar", stack: "a", itemStyle: { color: c.crit }, data: w.map(function (x) { return x.issues; }) }
				]
			});
		},

		/* ---------- Filters (shared by the request and merge cards) ---------- */
		onApplyFilters: function () {
			var f = this.viewModel().getProperty("/home/f"), aCr = [], aMerge = [], aText = [];
			if (f.domain) {
				aCr.push(new Filter("domain", FilterOperator.EQ, f.domain)); aMerge.push(new Filter("domain", FilterOperator.EQ, f.domain));
				aText.push(this.text("home.filter.domain") + ": " + this.byId("fDomain").getSelectedItem().getText());
			}
			if (f.source) {
				aCr.push(new Filter("source", FilterOperator.EQ, f.source)); aMerge.push(new Filter("source", FilterOperator.EQ, f.source));
				aText.push(this.text("home.filter.source") + ": " + this.byId("fSource").getSelectedItem().getText());
			}
			if (f.status) {
				aCr.push(new Filter("stateKey", FilterOperator.EQ, f.status));
				aText.push(this.text("home.filter.status") + ": " + this.byId("fStatus").getSelectedItem().getText());
			}
			if (f.period) {
				var dMin = new Date(TODAY.getTime() - Number(f.period) * 864e5).toISOString().slice(0, 10);
				aCr.push(new Filter("created", FilterOperator.GE, dMin)); aMerge.push(new Filter("detected", FilterOperator.GE, dMin));
				aText.push(this.text("home.filter.period") + ": " + this.byId("fPeriod").getSelectedItem().getText());
			}
			this._crFilters = aCr; this._mergeFilters = aMerge;
			this.byId("crList").getBinding("items").filter(aCr);
			this._filterMerge();
			this.viewModel().setProperty("/home/filterText", aText.length ? aText.join(" · ") : this.text("home.noFilters"));
			this._updateCounts();
		},

		onClearFilters: function () {
			this.viewModel().setProperty("/home/f", { domain: "", source: "", status: "", period: "" });
			this.onApplyFilters();
		},

		onMergeSearch: function (oEvent) {
			this._mergeQuery = oEvent.getParameter("newValue");
			this._filterMerge();
			this._updateCounts();
		},

		_filterMerge: function () {
			var a = (this._mergeFilters || []).slice();
			if (this._mergeQuery) { a.push(new Filter("customer", FilterOperator.Contains, this._mergeQuery)); }
			this.byId("mergeTable").getBinding("items").filter(a);
		},

		_updateCounts: function () {
			var oHome = this.getOwnerComponent().getModel("home"),
				nCr = this.byId("crList").getBinding("items") ? this.byId("crList").getBinding("items").getLength() : 4,
				nMerge = this.byId("mergeTable").getBinding("items") ? this.byId("mergeTable").getBinding("items").getLength() : 6;
			this.viewModel().setProperty("/home/crCount", this.text("home.countOf", [nCr, oHome.getProperty("/changeRequestsTotal")]));
			this.viewModel().setProperty("/home/mergeCount", this.text("home.countOf", [nMerge, oHome.getProperty("/mergeCandidatesTotal")]));
		},

		/* ---------- Card content helpers ---------- */
		recentType: function (k) { return k ? this.text("home.recent." + k) : ""; },
		/* Type of a recent item as a coloured label: tables blue, repositories green, connections grey. */
		recentState: function () { return "None"; },
		attnTitle: function (k) { return k ? this.text("home.attn." + k) : ""; },
		attnSub: function (k) { return k ? this.text("home.attn." + k + ".sub") : ""; },
		attnFooter: function (k) { return k ? this.text("home.attn." + k + ".foot") : ""; },
		recentDomain: function (k) { var d = this.data().getProperty("/domains").filter(function (x) { return x.id === k; })[0]; return this.domainName(d); },
		stepText: function (k) { return k ? this.text("home.step." + k) : ""; },
		stepHint: function (k) { return k ? this.text("home.step." + k + ".hint") : ""; },
		crStateText: function (k) { return k ? this.text("home.cr." + k) : ""; },
		crKindText: function (k) { return k ? this.text("home.kind." + k) : ""; },
		stageText: function (k) { return k ? this.text("home.stage." + k) : ""; },
		runText: function (k) { return k ? this.text("home.run." + k) : ""; },

		/* Getting started: done steps are ticked; the steps hide once every step is done (the welcome itself stays). */
		_steps: function () {
			var a = this.getOwnerComponent().getModel("home").getProperty("/steps") || [], done = a.filter(function (x) { return x.done; }).length;
			this.viewModel().setProperty("/home/stepsLeft", a.length - done);
			this.viewModel().setProperty("/home/stepsText", this.text("home.wc.progress", [done, a.length]));
		},
		onHideWelcome: function () {
			this.byId("card_welcome").setVisible(false);
			this._saveLayout();
			MessageToast.show(this.text("home.wc.hidden"));
		},

		onPerson: function (oEvent) { var o = oEvent.getSource(); this.openPerson(o.getBindingContext("home").getProperty("name_ar"), o); },
		onOwnerCard: function (oEvent) { this.openPerson(this.getView().getModel("home").getProperty("/owner/name_ar"), oEvent.getSource()); },
		onOwnerDomain: function () { this.router().navTo("domain", { domain: this.data().getProperty("/domains/0/id") }); },
		/* Every card row opens the thing it shows, not the list it comes from */
		onAttn: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("home").getObject();
			this.navKey(o.nav, o.args);
		},
		onRecent: function (oEvent) {
			var g = oEvent.getParameter("listItem") ? oEvent.getParameter("listItem").getBindingContext("home").getProperty("go")
				: oEvent.getSource().getBindingContext("home").getProperty("go");
			if (g) { this.router().navTo(g.route, g.args); }
		},
		onDomain: function (oEvent) { this.router().navTo("domain", { domain: oEvent.getSource().getBindingContext("data").getProperty("id") }); },
		onPipe: function (oEvent) { this.router().navTo("jobRun", { runId: oEvent.getSource().getBindingContext("home").getProperty("runId") }); },
		onPair: function (oEvent) { this.router().navTo("matches", { id: oEvent.getSource().getBindingContext("home").getProperty("id") }); },

		/* Hero "Learn more": a short brief of what the tool does. */
		onLearnMore: function () {
			var that = this, oList = new List({ showSeparators: "Inner" }), oDialog;
			["unify", "match", "govern", "serve"].forEach(function (k) {
				oList.addItem(new StandardListItem({ icon: that._aboutIcons[k], iconInset: false, wrapping: true,
					title: that.text("home.about." + k), description: that.text("home.about." + k + ".text") }));
			});
			oDialog = new Dialog({
				title: this.text("home.about.title"), contentWidth: "34rem", content: [oList],
				endButton: new Button({ text: this.text("common.close"), press: function () { oDialog.close(); } }),
				afterClose: function () { oDialog.destroy(); }
			});
			this.getView().addDependent(oDialog);
			oDialog.open();
		},
		_aboutIcons: { unify: "sap-icon://connected", match: "sap-icon://compare", govern: "sap-icon://approvals", serve: "sap-icon://share-2" },

		/* J4: approval needs no comment; rejection needs one. */
		/* The decision goes to the change request API; a refusal (someone else decided first, own request …) says why */
		_decide: function (id, action, note, toastKey) {
			var that = this;
			Live.act(id, action, note).then(function () { MessageToast.show(that.text(toastKey, [id])); })
				.catch(function (e) { MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		onApprove: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("home").getObject();
			this._decide(o.id, "approve", null, "home.approved");
		},
		onReject: function (oEvent) {
			var o = oEvent.getSource().getBindingContext("home").getObject(), that = this,
				oArea = new TextArea({ width: "100%", rows: 4, required: true, placeholder: this.text("home.rejectPlaceholder"),
					liveChange: function (e) { oOk.setEnabled(!!e.getParameter("value").trim()); } }),
				oOk = new Button({ text: this.text("home.reject"), type: "Reject", enabled: false, press: function () {
					that._decide(o.id, "reject", oArea.getValue().trim(), "home.rejected"); oDialog.close();
				} }),
				oDialog = new Dialog({
					title: this.text("home.rejectTitle", [o.id]), contentWidth: "28rem",
					content: [new Label({ text: this.text("home.rejectComment"), required: true, labelFor: oArea }), oArea],
					beginButton: oOk,
					endButton: new Button({ text: this.text("common.cancel"), press: function () { oDialog.close(); } }),
					afterClose: function () { oDialog.destroy(); }
				}).addStyleClass("sapUiContentPadding");
			this.getView().addDependent(oDialog);
			oDialog.open();
		},
		onCalendarSelect: function () { /* the calendar is informational in the prototype */ },

		/* ---------- Card layout: drag & drop, show / hide, persisted per browser ---------- */
		onCardDrop: function (oEvent) {
			var oDragged = oEvent.getParameter("draggedControl"), oDropped = oEvent.getParameter("droppedControl"),
				sPos = oEvent.getParameter("dropPosition"), oGrid = this.byId("cards"),
				iDrag = oGrid.indexOfItem(oDragged), iDrop = oGrid.indexOfItem(oDropped);
			oGrid.removeItem(oDragged);
			if (iDrag < iDrop) { iDrop--; }
			if (sPos === "After") { iDrop++; }
			oGrid.insertItem(oDragged, iDrop);
			this._saveLayout();
		},

		_cardTitle: function (oCard) {
			var oHeader = oCard.getHeader();
			if (oCard === this.byId("card_welcome")) { return this.text("home.wc.title"); }
			if (oCard === this.byId("card_attention")) { return this.text("home.attn.title"); }
			return oHeader && oHeader.getTitle ? oHeader.getTitle() : oCard.getId();
		},

		_saveLayout: function () {
			var oGrid = this.byId("cards"), sPrefix = this.createId("");
			this.store(LAYOUT_KEY, oGrid.getItems().map(function (c) {
				return { id: c.getId().replace(sPrefix, ""), visible: c.getVisible() };
			}));
		},

		_restoreLayout: function () {
			var aSaved = this.store(LAYOUT_KEY), oGrid = this.byId("cards"), that = this, sPrefix = this.createId("");
			if (!Array.isArray(aSaved)) { // the default: at most five cards; the rest are one click away in Manage cards
				oGrid.getItems().forEach(function (c) { c.setVisible(DEFAULT_CARDS.indexOf(c.getId().replace(sPrefix, "")) > -1); });
				return;
			}
			aSaved.forEach(function (s, i) {
				var oCard = that.byId(s.id);
				if (!oCard) { return; }
				oGrid.removeItem(oCard); oGrid.insertItem(oCard, i); oCard.setVisible(s.visible !== false);
			});
			// a card added after the layout was saved goes to its default place: the attention tiles beside the welcome
			if (!aSaved.some(function (s) { return s.id === "card_attention"; })) {
				var oAttn = this.byId("card_attention"); oGrid.removeItem(oAttn); oGrid.insertItem(oAttn, oGrid.indexOfItem(this.byId("card_welcome")) + 1);
			}
		},

		onManageCards: function () {
			var oGrid = this.byId("cards"), that = this,
				oList = new List({ mode: "MultiSelect", includeItemNavigation: true }),
				oDialog;
			oGrid.getItems().forEach(function (c) {
				oList.addItem(new StandardListItem({ title: that._cardTitle(c), selected: c.getVisible() }).data("card", c.getId()));
			});
			oDialog = new Dialog({
				title: this.text("home.manageCards"), contentWidth: "24rem", content: [oList],
				buttons: [
					new Button({ text: this.text("home.resetCards"), type: "Transparent", press: function () {
						try { localStorage.removeItem(LAYOUT_KEY); } catch (e) { /* ignore */ }
						window.location.reload();
					} }),
					new Button({ text: this.text("common.save"), type: "Emphasized", press: function () {
						oList.getItems().forEach(function (li) { sap.ui.getCore().byId(li.data("card")).setVisible(li.getSelected()); });
						that._saveLayout(); oDialog.close();
					} }),
					new Button({ text: this.text("common.cancel"), press: function () { oDialog.close(); } })
				],
				afterClose: function () { oDialog.destroy(); }
			});
			this.getView().addDependent(oDialog);
			oDialog.open();
		}
	});
});
