sap.ui.define([
	"sap/m/VBox", "sap/m/HBox", "sap/m/FlexBox", "sap/m/Title", "sap/m/Text", "sap/m/FormattedText", "sap/m/Link", "sap/m/Button", "sap/m/ToggleButton", "sap/m/MenuButton",
	"sap/m/Menu", "sap/m/MenuItem", "sap/m/List", "sap/m/CustomListItem", "sap/m/GroupHeaderListItem", "sap/m/Popover", "sap/m/MessageToast", "sap/ui/core/Icon",
	"repoio/console/control/PersonLink", "repoio/console/util/search", "repoio/console/controller/BaseController"
], function (VBox, HBox, FlexBox, Title, Text, FormattedText, Link, Button, ToggleButton, MenuButton, Menu, MenuItem, List, CustomListItem, GroupHeaderListItem, Popover, MessageToast, Icon,
	PersonLink, Search, BaseController) {
	"use strict";

	/* The top bar's search (ADR-0014, openspec/changes/global-search), mixed into the shell's controller. The service finds and
	   filters (GET /api/v1/search); pages and domains, which are part of the console, are matched here. */
	var TYPES = ["golden", "request", "repository", "domain", "table", "test", "list", "template", "person", "page"], GROUP = 4, ALL = 50,
		TYPE = { golden: "golden", record: "golden", records: "golden", "سجل": "golden", request: "request", "طلب": "request", domain: "domain", "دومين": "domain", "مجال": "domain",
			repo: "repository", repository: "repository", "مستودع": "repository", source: "table", "مصدر": "table", table: "table", "جدول": "table", test: "test", "اختبار": "test",
			list: "list", "قايمه": "list", template: "template", "قالب": "template", person: "person", people: "person", "شخص": "person", page: "page", "صفحه": "page" },
		KEYS = { type: "type", "نوع": "type", domain: "domain", "دومين": "domain", "مجال": "domain", owner: "owner", "مالك": "owner", source: "source", "مصدر": "source" };

	return {
		/* Typed filters: type:table  domain:العملاء  owner:سارة  source:c4c (Arabic or English names) */
		_shellParse: function (q) {
			var D = this.getOwnerComponent().getModel("data").getData(), out = { text: [], f: [], by: {} },
				starts = function (names, v) { return names.some(function (n) { return n && Search.norm(n).indexOf(Search.norm(v)) === 0; }); };
			q.split(/\s+/).forEach(function (w) {
				var m = /^([^:]+):(.+)$/.exec(w), k = m && KEYS[m[1].toLowerCase()], v = m && m[2], found;
				if (k === "type") { found = TYPE[Search.norm(v)]; }
				if (k === "domain") { found = (D.domains || []).filter(function (d) { return starts([d.id, d.name, d.nameEn], v); }).map(function (d) { return String(d.id).replace(/s$/, ""); })[0]; }
				if (k === "source") { found = Object.keys(D.sources || {}).filter(function (x) { return starts([x, D.sources[x].name], v) || Search.norm(D.sources[x].name).indexOf(" " + Search.norm(v)) > -1; })[0]; }
				if (k === "owner") { found = v; }
				if (!k || !found) { if (w) { out.text.push(w); } return; }
				out.f.push({ k: k, v: found, raw: w });
				out.by[k] = found;
			});
			out.text = out.text.join(" ");
			return out;
		},
		/* The answer for what is typed: {docs: the best first, counts, golden}. The last question asked is the one shown. */
		_searchAsk: function (q, type) {
			var that = this, C = this.getOwnerComponent();
			return Promise.all([C.getModel("data").dataLoaded(), C.getModel("nav").dataLoaded(), C.bundleReady]).then(function () {
				var P = that._shellParse(q), only = P.by.type || type || "", here = !P.by.owner && !P.by.source ? Search.local(C, P.text, that._lang() === "ar", BaseController.prototype.NAV_ROUTES, BaseController.prototype.NAV_ARGS).filter(function (d) {
					return (!only || d.type === only) && (!P.by.domain || d.domain === P.by.domain);
				}) : [];
				var ask = only === "page" || only === "domain" ? Promise.resolve({ hits: [], counts: {}, goldenAvailable: true }) :
					Search.ask({ q: P.text, type: only, domain: P.by.domain, source: P.by.source, owner: P.by.owner, limit: only || (P.f.length && !P.text) ? ALL : GROUP + 1 });
				return ask.then(function (r) {
					var counts = Object.assign({}, r.counts), docs = r.hits.map(function (h) { return Search.doc(C, h, that._lang() === "ar"); }).concat(P.text || only ? here : [])
						.sort(function (a, b) { return b.score - a.score; });
					here.forEach(function (d) { counts[d.type] = (counts[d.type] || 0) + 1; });
					return { P: P, docs: docs, counts: counts, golden: r.goldenAvailable };
				});
			});
		},
		onShellLive: function (oEvent) {
			var that = this, q = oEvent.getParameter("newValue") || "";
			clearTimeout(this._sT);
			this._sT = setTimeout(function () { that._sType = ""; that._shellShow(q.trim()); }, 180);
		},
		/* Enter opens the best result; the panel stays the place to browse the rest */
		onShellSearch: function (oEvent) {
			if (oEvent.getParameter("clearButtonPressed")) { this._shellClose(); return; }
			var q = (oEvent.getParameter("query") || "").trim(), that = this;
			clearTimeout(this._sT);
			if (!q) { this._shellShow(q); return; }
			this._searchAsk(q, "").then(function (r) { if (r.docs[0] && r.P.text) { that._sAsk = 0; that._shellOpen(r.docs[0], q); } else { that._shellShow(q); } }, function () { that._shellShow(q); });
		},
		_shellClose: function () { if (this._sPop) { this._sPop.close(); } },
		_shellRecent: function (q) {
			var r = [];
			try { r = JSON.parse(localStorage.getItem("repoio-search-recent") || "[]"); } catch (e) { r = []; }
			if (q) {
				r = [q].concat(r.filter(function (x) { return x !== q; })).slice(0, 6);
				try { localStorage.setItem("repoio-search-recent", JSON.stringify(r)); } catch (e) { /* convenience only */ }
			}
			return r;
		},
		_shellOpen: function (d, q) {
			var f = this.byId("navSearch");
			if (q) { this._shellRecent(q); }
			this._shellClose();
			f.setValue("");
			if (d.person) { PersonLink.openFor(d.person, f); return; }
			this.getOwnerComponent().getRouter().navTo(d.route, d.args || {});
		},
		_shellShow: function (q) {
			var that = this, f = this.byId("navSearch"), t = this._t.bind(this), ask = this._sAsk = (this._sSeq = (this._sSeq || 0) + 1);
			this._searchAsk(q, this._sType).catch(function (e) { return { P: that._shellParse(q), docs: [], counts: {}, golden: true, error: (e && e.detail) || t("p.rf.failed") }; }).then(function (ans) {
				if (ask !== that._sAsk) { return; }  // a later question was asked meanwhile
				var docs = ans.docs, counts = ans.counts;
				var list = new List({ showSeparators: "None", mode: "None", noDataText: ans.error || t("ex.none") }).addStyleClass("repoioSrList"),
					head = new VBox({ renderType: "Bare" }).addStyleClass("repoioSrHead"), type = that._sType || "",
					P = ans.P, hl = P.text, first = null, total = Object.keys(counts).reduce(function (n, k) { return n + counts[k]; }, 0);
				that._sPrev = new VBox({ renderType: "Bare" }).addStyleClass("repoioSrPrev");
				that._sPrevFor = null;
				var row = function (d, top) {
					var meta = [d.code ? d.id : "", d.sub].filter(Boolean).join(" · "), it = new CustomListItem({ type: "Active", press: function () { that._shellOpen(d, q); }, content: [
						new HBox({ alignItems: "Center", renderType: "Bare", items: [
							new Icon({ src: d.icon || "sap-icon://search", decorative: true }).addStyleClass("repoioSrIcon"),
							new VBox({ renderType: "Bare", items: [
								new FormattedText({ htmlText: Search.highlight(d.title, hl) }).addStyleClass("repoioSrTitle"),
								new Text({ text: meta, maxLines: 1 }).addStyleClass("repoioSrSub")
							] }).addStyleClass("repoioSrMain"),
							top ? new Text({ text: t("ex.t." + d.type) }).addStyleClass("repoioSrTopType") : new Text({ text: "" })
						] }).addStyleClass("repoioSrRow")
					] }).addStyleClass(top ? "repoioSrItem repoioSrTop" : "repoioSrItem");
					it.addEventDelegate({ onfocusin: function () { that._shellPreview(d, q); }, onmouseover: function () { that._shellPreview(d, q); } });
					if (!first) { first = d; }
					return it;
				};
				if (!q) {
					var recent = that._shellRecent();
					if (recent.length) {
						list.addItem(new GroupHeaderListItem({ title: t("ex.recent") }));
						recent.forEach(function (r) {
							list.addItem(new CustomListItem({ type: "Active", press: function () { f.setValue(r); that._shellShow(r); }, content: [
								new HBox({ alignItems: "Center", renderType: "Bare", items: [new Icon({ src: "sap-icon://history", decorative: true }).addStyleClass("repoioSrIcon"), new Text({ text: r })] }).addStyleClass("repoioSrRow")
							] }).addStyleClass("repoioSrItem"));
						});
					}
					list.addItem(new GroupHeaderListItem({ title: t("ex.browse") }));
					list.addItem(new CustomListItem({ content: [new FlexBox({ wrap: "Wrap", renderType: "Bare", items: TYPES.filter(function (k) { return counts[k]; }).map(function (k) {
						return new Button({ text: t("ex.t." + k + "N") + " (" + that.fmtNum(counts[k]) + ")", type: "Transparent", press: function () { f.setValue("type:" + k + " "); that._sType = ""; that._shellShow("type:" + k); } });
					}) }).addStyleClass("repoioSrBrowse")] }).addStyleClass("repoioSrStatic"));
					that._sPrev.addItem(new Text({ text: t("sr.tips") }).addStyleClass("repoioSrPrevEmpty"));
					that._sPrev.addItem(new Text({ text: t("sr.filters") }).addStyleClass("repoioSrPrevEmpty"));
				} else {
					// Header: count, typed filters (removable), type chips (top four, the rest under More)
					head.addItem(new Text({ text: P.text ? t(total === 1 ? "ex.total1" : "ex.totalN", [that.fmtNum(total), P.text]) : t("ex.totalAll", [that.fmtNum(total)]) }).addStyleClass("repoioSrTotal"));
					if (!ans.golden) { head.addItem(new Text({ text: t("sr.noGolden") }).addStyleClass("repoioSrTotal")); }
					if (P.f.length) {
						head.addItem(new FlexBox({ wrap: "Wrap", renderType: "Bare", items: P.f.map(function (x) {
							return new Button({ text: x.raw, icon: "sap-icon://decline", iconFirst: false, type: "Transparent", tooltip: t("sr.removeFilter"), press: function () {
								var nq = q.split(/\s+/).filter(function (w) { return w !== x.raw; }).join(" ").trim(); f.setValue(nq ? nq + " " : ""); that._shellShow(nq);
							} }).addStyleClass("repoioSrToken");
						}) }).addStyleClass("repoioSrTokens"));
					}
					var best = function (k) { return Math.max.apply(null, [0].concat(docs.filter(function (d) { return d.type === k; }).map(function (d) { return d.score; }))); },
						order = TYPES.filter(function (k) { return counts[k]; }).sort(function (a, b) { return best(b) - best(a); });
					var chipBtn = function (key, text) {
						return new ToggleButton({ text: text, pressed: type === key, press: function () { that._sType = key; that._shellShow(q); } }).addStyleClass("repoioSrChip");
					};
					var chips = new FlexBox({ wrap: "NoWrap", alignItems: "Center", renderType: "Bare", items: [chipBtn("", t("ex.all"))] }).addStyleClass("repoioSrChips"),
						shown = order.slice(0, 4), rest = order.slice(4);
					if (type && shown.indexOf(type) < 0) { shown = shown.slice(0, 3).concat([type]); rest = order.filter(function (k) { return shown.indexOf(k) < 0; }); }
					shown.forEach(function (k) { chips.addItem(chipBtn(k, t("ex.t." + k + "N") + " " + that.fmtNum(counts[k]))); });
					if (rest.length) {
						chips.addItem(new MenuButton({ text: t("sr.more", [rest.length]), type: "Transparent", menu: new Menu({ items: rest.map(function (k) {
							return new MenuItem({ text: t("ex.t." + k + "N") + " (" + counts[k] + ")", press: function () { that._sType = k; that._shellShow(q); } });
						}) }) }).addStyleClass("repoioSrChip"));
					}
					head.addItem(chips);
					// Best match on top, then the groups ordered by their best result
					var top = !type && docs.length > 1 && P.text ? docs[0] : null;
					if (top) {
						list.addItem(new GroupHeaderListItem({ title: t("sr.top") }));
						list.addItem(row(top, true));
					}
					order.filter(function (k) { return !type || type === k; }).forEach(function (k) {
						var g = docs.filter(function (d) { return d.type === k && d !== top; }), shownN = type || P.by.type ? ALL : GROUP;
						if (!g.length) { return; }
						list.addItem(new GroupHeaderListItem({ title: t("ex.t." + k + "N") + " (" + that.fmtNum(counts[k]) + ")" }));
						g.slice(0, shownN).forEach(function (d) { list.addItem(row(d)); });
						if (shownN === GROUP && counts[k] > g.slice(0, shownN).length + (top && top.type === k ? 1 : 0)) {
							var all = function () { that._sType = k; that._shellShow(q); };
							list.addItem(new CustomListItem({ type: "Active", press: all, content: [new Link({ text: t("sr.showAll", [that.fmtNum(counts[k]), t("ex.t." + k + "N")]), press: all })] }).addStyleClass("repoioSrMore"));
						}
					});
				}
				var body = new HBox({ renderType: "Bare", items: [list, that._sPrev] }).addStyleClass("repoioSrBody"),
					content = [head, body, new Text({ text: t("sr.keys") }).addStyleClass("repoioSrHint")];
				if (!that._sPop) {
					that._sPop = new Popover({ showHeader: false, placement: "Bottom", showArrow: false, contentWidth: "60rem", horizontalScrolling: false, verticalScrolling: false,
						initialFocus: f, modal: false, afterClose: function () { that._sOpen = false; } }).addStyleClass("repoioSrPop");
					that.getView().addDependent(that._sPop);
					f.addEventDelegate({ onkeydown: function (e) {
						if (e.key === "ArrowDown" && that._sPop.isOpen()) { var it = that._sPop.$().find(".sapMLIBTypeActive").get(0); if (it) { e.preventDefault(); it.focus(); } }
						if (e.key === "Escape") { that._shellClose(); }
					} });
				}
				that._sPop.removeAllContent();
				content.forEach(function (c) { that._sPop.addContent(c); });
				if (first) { that._shellPreview(first, q); }
				if (!that._sPop.isOpen()) { that._sPop.openBy(f); }
			});
		},
		fmtNum: function (n) { return Number(n || 0).toLocaleString("en-US"); },
		/* The preview of one result: enough to recognise it (and tell same-name records apart) without opening it */
		_shellPreview: function (d, q) {
			var that = this, t = this._t.bind(this), C = this.getOwnerComponent(), R = C.getRouter(), D = C.getModel("data").getData(),
				P = this._sPrev, fields = [], actions = [], srcName = function (k) { return ((D.sources || {})[k] || {}).name || k; };
			if (!P || this._sPrevFor === d) { return; }
			this._sPrevFor = d;
			var fld = function (label, value, ltr) { if (value === undefined || value === null || value === "") { return; } fields.push([label, String(value), ltr]); },
				act = function (text, icon, fn, emph) { actions.push(new Button({ text: text, icon: icon, type: emph ? "Emphasized" : "Default", press: fn })); },
				open = function () { that._shellOpen(d, q); };
			act(t("sr.open"), "sap-icon://action", open, true);
			fld(t("sr.f.id"), d.code ? d.id : "", true);
			switch (d.type) {
				case "golden":
					fld(t("sr.f.phones"), d.phones.join(" · "), true);
					fld(t("sr.f.place"), d.desc);
					fld(t("sr.f.sources"), d.keys.map(function (k) { var p = k.split(":"); return srcName(p[0]) + " " + p.slice(1).join(":"); }).slice(0, 5).join(" · "), true);
					fld(t("sr.f.quality"), typeof d.quality === "number" ? Math.round(d.quality) + "%" : "", true);
					fld(t("sr.f.status"), d.statusText);
					act(t("sr.lineage"), "sap-icon://org-chart", function () { that._shellClose(); R.navTo("goldenLineage", d.args); });
					break;
				case "request": fld(t("sr.f.requester"), d.owner ? PersonLink.label(d.owner) : ""); fld(t("sr.f.status"), d.statusText); break;
				case "table":
					fld(t("sr.f.cols"), d.desc, true);
					act(t("sr.tests"), "sap-icon://quality-issue", function () { that._shellClose(); R.navTo("dqTests", { "?query": { tab: "source", where: d.source, q: d.domain } }); });
					break;
				case "person": fld(t("sr.f.role"), d.desc); fld(t("sr.f.email"), d.id, true); break;
				default: fld(t("sr.f.desc"), d.desc); fld(t("sr.f.status"), d.statusText); fld(t("sr.f.owner"), d.owner ? PersonLink.label(d.owner) : "");
			}
			fld(t(d.type === "golden" ? "sr.f.lastChange" : "sr.f.updated"), d.updated, true);
			if (d.code) {
				act(t("sr.copy"), "sap-icon://copy", function () {
					try { navigator.clipboard.writeText(d.id); MessageToast.show(t("sr.copied", [d.id])); } catch (e) { MessageToast.show(d.id); }
				});
			}
			P.destroyItems();
			P.addItem(new HBox({ alignItems: "Center", renderType: "Bare", items: [
				new Icon({ src: d.icon || "sap-icon://search", decorative: true }).addStyleClass("repoioSrIcon"),
				new VBox({ renderType: "Bare", items: [new Title({ text: d.title, level: "H3", wrapping: true }), new Text({ text: t("ex.t." + d.type) + (d.sub ? " · " + d.sub : "") }).addStyleClass("repoioSrSub")] }).addStyleClass("repoioSrMain")
			] }).addStyleClass("repoioSrPrevHead"));
			fields.forEach(function (fv) {
				P.addItem(new VBox({ renderType: "Bare", items: [new Text({ text: fv[0] }).addStyleClass("repoioSrPrevLabel"),
					new Text({ text: fv[2] ? "⁦" + fv[1] + "⁩" : fv[1], maxLines: 3 })] }).addStyleClass("repoioSrPrevField"));
			});
			P.addItem(new FlexBox({ wrap: "Wrap", renderType: "Bare", items: actions }).addStyleClass("repoioSrPrevActs"));
		},
		/* "/" focuses the global search from anywhere except a text field */
		_searchShortcut: function () {
			var that = this;
			// Focusing the empty field shows recent searches and browse-by-type
			var open = function () {
				if (!(that._sPop && that._sPop.isOpen())) { that._sType = ""; that._shellShow((that.byId("navSearch").getValue() || "").trim()); }
			};
			this.byId("navSearch").addEventDelegate({ onfocusin: open, ontap: open });
			document.addEventListener("keydown", function (e) {
				var t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
				if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); that.byId("navSearch").focus(); }
			});
		}
	};
});
