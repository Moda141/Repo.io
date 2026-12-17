sap.ui.define([
	"sap/ui/core/mvc/Controller",
	"sap/tnt/NavigationListItem",
	"sap/tnt/NavigationListGroup",
	"sap/m/ResponsivePopover",
	"sap/m/VBox",
	"sap/m/HBox",
	"sap/m/Avatar",
	"sap/m/Title",
	"sap/m/Text",
	"sap/m/Label",
	"sap/m/ObjectStatus",
	"sap/m/List",
	"sap/m/StandardListItem",
	"sap/m/MessageToast",
	"repoio/console/util/tour",
	"repoio/console/util/access",
	"repoio/console/controller/BaseController",
	"sap/ui/core/routing/HashChanger",
	"sap/m/NotificationList",
	"sap/m/NotificationListGroup",
	"sap/m/NotificationListItem",
	"sap/m/Button",
	"sap/m/Bar",
	"sap/m/IllustratedMessage",
	"repoio/console/util/people",
	"repoio/console/control/PersonLink",
	"sap/ui/core/Icon",
	"sap/m/Link",
	"sap/m/FlexBox",
	"sap/m/SuggestionItem",
	"repoio/console/util/search",
	"sap/m/Popover",
	"sap/m/CustomListItem",
	"sap/m/GroupHeaderListItem",
	"sap/m/FormattedText",
	"sap/m/ToggleButton",
	"sap/m/MenuButton",
	"sap/m/Menu",
	"sap/m/MenuItem",
	"repoio/console/util/live",
	"repoio/console/util/api",
	"repoio/console/util/sideNav"
], function (Controller, NavigationListItem, NavigationListGroup, ResponsivePopover, VBox, HBox, Avatar, Title, Text, Label, ObjectStatus, List,
	StandardListItem, MessageToast, Tour, Access, BaseController, HashChanger, NotificationList, NotificationListGroup, NotificationListItem,
	Button, Bar, IllustratedMessage, people, PersonLink, Icon, Link, FlexBox, SuggestionItem, Search, Popover, CustomListItem, GroupHeaderListItem, FormattedText, ToggleButton, MenuButton, Menu, MenuItem, Live, Api, SideNav) {
	"use strict";

	return Controller.extend("repoio.console.controller.App", {
		onInit: function () {
			this.getView().addStyleClass(this.getOwnerComponent().getContentDensityClass());
			// Shell state lives under /shell; JSONModel.setProperty does not create the parent object, so it exists first
			// The session lives in an HttpOnly cookie (ADR-0026); the shell asks the API who is signed in.
			var bSigned = false;
			this._me();
			this.getOwnerComponent().getModel("view").setProperty("/shell", { lang: this._lang(), pageTour: false, canBack: false, backTip: "", signedIn: bSigned });
			this._resetSignIn();
			var sLang = this._lang();
			this.byId("langMenu").getItems().forEach(function (it) { it.setIcon(it.getKey() === sLang ? "sap-icon://accept" : ""); });
			var oNav = this.getOwnerComponent().getModel("nav");
			Promise.all([oNav.dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				this._buildNavigation("");
				// Entity pages follow the user's domain grants: rebuild once they are known
				this.getOwnerComponent().getModel("templates").dataLoaded().then(function () { this._buildNavigation(""); }.bind(this));
				// First login: the guided tour opens once the shell is on screen (per-user "seen" flag; replay from the user menu)
				if (bSigned && !Tour.seen("platform")) { setTimeout(this.onTour.bind(this), 1500); }
			}.bind(this));
			this.getOwnerComponent().getRouter().attachRouteMatched(this._onRouteMatched, this);
			this._pageBusy();
			this._quietHiddenPages();
			this._watchScrollAreas();
			this._searchShortcut();
			Promise.all([this.getOwnerComponent().getModel("feeds").dataLoaded(), this.getOwnerComponent().bundleReady]).then(this._syncBell.bind(this));
		},

		/* Side panels inside a page (models, users, settings, folders) stay in place while the page scrolls: CSS makes them
		   sticky, and needs the visible height of the page's scroll area, which this keeps in --repoioScrollH. */
		_watchScrollAreas: function () {
			if (!window.ResizeObserver || !window.MutationObserver) { return; }
			// The page title floats over the top of the scroll area, so a panel sticks just below it.
			var measure = function (w) {
					var t = w.parentElement && w.parentElement.querySelector(":scope > .sapFDynamicPageTitleWrapper"), top = t ? t.offsetHeight : 0,
						v = Math.max(0, w.clientHeight - top) + "px";
					// only on a real change: setting it restyles the whole page (a width change, such as the side
					// navigation opening, leaves the height alone)
					if (w._repoioH !== v) { w._repoioH = v; w.style.setProperty("--repoioScrollH", v); }
				},
				oSize = new ResizeObserver(function (entries) {
					entries.forEach(function (e) { measure(e.target._repoioWrapper || e.target); });
				}),
				bQueued = false,
				scan = function () {
					bQueued = false;
					document.querySelectorAll(".sapFDynamicPageContentWrapper:not([data-repoio-sh])").forEach(function (el) {
						el.setAttribute("data-repoio-sh", "");
						oSize.observe(el);
						var t = el.parentElement && el.parentElement.querySelector(":scope > .sapFDynamicPageTitleWrapper");
						if (t) { t._repoioWrapper = el; oSize.observe(t); }
					});
				};
			new MutationObserver(function () {
				if (!bQueued) { bQueued = true; window.requestAnimationFrame(scan); }
			}).observe(document.body, { childList: true, subtree: true });
			scan();
		},

		/* Navigation tree (docs/ui-pages.md) with a live filter from the header search field.
		   sap.tnt.SideNavigation has no built-in search in OpenUI5 1.136, so the search
		   lives in the ToolHeader and filters the tree. */
		_buildNavigation: function (sQuery) {
			var oBundle = this.getOwnerComponent().bundle,
				oList = this.byId("navList"),
				aItems = this.getOwnerComponent().getModel("nav").getProperty("/items"),
				q = (sQuery || "").trim().toLowerCase(),
				fnText = function (k) { return oBundle.getText("nav." + k); },
				grants = this.getOwnerComponent().getModel("templates").getProperty("/grants"),
				fnGranted = function (n) { return !n.domain || !grants || grants.indexOf(n.domain) > -1; },
				fnMatch = function (n) {
					return fnGranted(n) && (!q || fnText(n.key).toLowerCase().indexOf(q) > -1 ||
						(n.items || []).some(fnMatch));
				},
				that = this,
				fnItem = function (n) {
					var oItem = new NavigationListItem({
						key: n.key, text: fnText(n.key), icon: n.icon || "",
						expanded: !!q || (n.items || []).some(function (c) { return c.key === that._sSelectedKey; }),
						selectable: !n.items
					});
					(n.items || []).filter(fnMatch).forEach(function (c) {
						oItem.addItem(new NavigationListItem({ key: c.key, text: fnText(c.key) }));
					});
					return oItem;
				};
			oList.destroyItems();
			aItems.filter(fnMatch).forEach(function (n) {
				if (n.group) {
					var oGroup = new NavigationListGroup({ text: fnText(n.key), expanded: true });
					n.items.filter(fnMatch).forEach(function (c) { oGroup.addItem(fnItem(c)); });
					oList.addItem(oGroup);
				} else {
					oList.addItem(fnItem(n));
				}
			});
			if (this._sSelectedKey) {
				this.byId("sideNavigation").setSelectedKey(this._sSelectedKey);
			}
		},

		/* ---------- Global search (ADR-0014): the same index as Explore; GET /search?q=&limit=8 in the product ---------- */
		_searchDocs: function () {
			var C = this.getOwnerComponent(), lang = this._lang(), names = ["data", "nav", "golden", "dq", "workflows", "analytics", "stewardship"];
			return Promise.all(names.map(function (n) { return C.getModel(n).dataLoaded(); }).concat([C.bundleReady])).then(function () {
				if (!C._searchIdx || C._searchIdx.lang !== lang) {
					C._searchIdx = { lang: lang, docs: Search.build(C, function (k, a) { return C.bundle.getText(k, a); }, lang === "ar") };
				}
				return C._searchIdx.docs;
			});
		},
		/* Results panel under the search field: type chips, groups (best 4 of each), "Show all" per group, recent searches
		   and browse-by-type when empty. GET /search?q=&type= in the product (role→domain grants applied server-side). */
		onShellLive: function (oEvent) {
			var that = this, q = oEvent.getParameter("newValue") || "";
			clearTimeout(this._sT);
			this._sT = setTimeout(function () { that._sType = ""; that._shellShow(q.trim()); }, 140);
		},
		onShellSearch: function (oEvent) {
			if (oEvent.getParameter("clearButtonPressed")) { this._shellClose(); return; }
			var q = (oEvent.getParameter("query") || "").trim(), that = this;
			// Enter opens the best result; the panel stays the place to browse the rest
			this._searchDocs().then(function (docs) {
				var h = q && Search.search(docs, q)[0];
				if (h) { that._shellOpen(h.d, q); } else { that._shellShow(q); }
			});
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
			var f = this.byId("navSearch"), R = this.getOwnerComponent().getRouter();
			if (q && q !== "*") { this._shellRecent(q); }
			this._shellClose();
			f.setValue("");
			if (d.person) { PersonLink.openFor(d.person, f); return; }
			R.navTo(d.route, d.args || {});
		},
		/* Typed filters: type:table  domain:العملاء  owner:سارة  source:c4c (Arabic or English names) */
		_shellParse: function (q) {
			var out = { text: [], f: [] }, TYPE = { golden: "golden", record: "golden", records: "golden", "سجل": "golden", request: "request", "طلب": "request",
				domain: "domain", "دومين": "domain", repo: "repository", repository: "repository", "مستودع": "repository", source: "source", "مصدر": "source",
				table: "table", "جدول": "table", test: "test", "اختبار": "test", workflow: "workflow", "مسار": "workflow", report: "report", "تقرير": "report",
				glossary: "concept", concept: "concept", "مسرد": "concept", person: "person", people: "person", "شخص": "person", page: "page", "صفحة": "page" },
				KEYS = { type: "type", "نوع": "type", domain: "domain", "دومين": "domain", owner: "owner", "مالك": "owner", source: "source", "مصدر": "source" };
			q.split(/\s+/).forEach(function (w) {
				var m = /^([^:]+):(.+)$/.exec(w), k = m && KEYS[m[1].toLowerCase()];
				if (!k) { if (w) { out.text.push(w); } return; }
				var v = m[2];
				if (k === "type") { var tv = TYPE[Search.norm(v)] || TYPE[v.toLowerCase()]; if (tv) { out.f.push({ k: "type", v: tv, raw: w }); return; } }
				out.f.push({ k: k, v: v, raw: w });
			});
			out.text = out.text.join(" ");
			return out;
		},
		_shellMatchFilter: function (d, f) {
			var D = this.getOwnerComponent().getModel("data").getData(), nv = Search.norm(f.v);
			if (f.k === "type") { return d.type === f.v; }
			if (f.k === "owner") { return !!d.owner && (Search.norm(d.owner).indexOf(nv) === 0 || Search.norm(PersonLink.label(d.owner)).indexOf(nv) === 0); }
			if (f.k === "domain") {
				var dm = (D.domains || []).filter(function (x) { return x.id === d.domain; })[0];
				return !!dm && [dm.id, dm.name, dm.nameEn].some(function (n) { return Search.norm(n).indexOf(nv) === 0; });
			}
			if (f.k === "source") {
				return (d.sources || []).some(function (k) { var sx = (D.sources || {})[k]; return Search.norm(k).indexOf(nv) === 0 || (sx && Search.norm(sx.name).indexOf(nv) > -1); });
			}
			return true;
		},
		_shellShow: function (q) {
			var that = this, f = this.byId("navSearch"), t = this._t.bind(this),
				TYPES = ["golden", "request", "domain", "repository", "source", "table", "test", "workflow", "report", "concept", "person", "page"];
			this._searchDocs().then(function (docs) {
				var list = new List({ showSeparators: "None", mode: "None", noDataText: t("ex.none") }).addStyleClass("repoioSrList"),
					head = new VBox({ renderType: "Bare" }).addStyleClass("repoioSrHead"), counts = {}, type = that._sType || "",
					P = that._shellParse(q), hl = P.text === "*" ? "" : P.text, first = null;
				that._sPrev = new VBox({ renderType: "Bare" }).addStyleClass("repoioSrPrev");
				that._sPrevFor = null;
				var row = function (d, top) {
					var meta = [d.nid ? d.id : "", d.sub].filter(Boolean).join(" · "), it = new CustomListItem({ type: "Active", press: function () { that._shellOpen(d, q); }, content: [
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
					docs.forEach(function (d) { counts[d.type] = (counts[d.type] || 0) + 1; });
					list.addItem(new GroupHeaderListItem({ title: t("ex.browse") }));
					list.addItem(new CustomListItem({ content: [new FlexBox({ wrap: "Wrap", renderType: "Bare", items: TYPES.filter(function (k) { return counts[k]; }).map(function (k) {
						return new Button({ text: t("ex.t." + k + "N") + " (" + counts[k] + ")", type: "Transparent", press: function () { f.setValue("type:" + k + " "); that._sType = ""; that._shellShow("type:" + k); } });
					}) }).addStyleClass("repoioSrBrowse")] }).addStyleClass("repoioSrStatic"));
					that._sPrev.addItem(new Text({ text: t("sr.tips") }).addStyleClass("repoioSrPrevEmpty"));
					that._sPrev.addItem(new Text({ text: t("sr.filters") }).addStyleClass("repoioSrPrevEmpty"));
				} else {
					var hits = Search.search(docs, P.text || "*").filter(function (h) { return P.f.every(function (x) { return that._shellMatchFilter(h.d, x); }); });
					hits.forEach(function (h) { counts[h.d.type] = (counts[h.d.type] || 0) + 1; });
					if (type && !counts[type]) { type = that._sType = ""; }
					// Header: count, typed filters (removable), type chips (top four, the rest under More)
					head.addItem(new Text({ text: P.text && P.text !== "*" ? t(hits.length === 1 ? "ex.total1" : "ex.totalN", [hits.length, P.text]) : t("ex.totalAll", [hits.length]) }).addStyleClass("repoioSrTotal"));
					if (P.f.length) {
						head.addItem(new FlexBox({ wrap: "Wrap", renderType: "Bare", items: P.f.map(function (x) {
							return new Button({ text: x.raw, icon: "sap-icon://decline", iconFirst: false, type: "Transparent", tooltip: t("sr.removeFilter"), press: function () {
								var nq = q.split(/\s+/).filter(function (w) { return w !== x.raw; }).join(" ").trim(); f.setValue(nq ? nq + " " : ""); that._shellShow(nq);
							} }).addStyleClass("repoioSrToken");
						}) }).addStyleClass("repoioSrTokens"));
					}
					var order = TYPES.filter(function (k) { return counts[k]; }).sort(function (a2, b2) {
						var ba = hits.filter(function (h) { return h.d.type === a2; })[0].s, bb = hits.filter(function (h) { return h.d.type === b2; })[0].s; return bb - ba;
					});
					var chipBtn = function (key, text) {
						return new ToggleButton({ text: text, pressed: type === key, press: function () { that._sType = key; that._shellShow(q); } }).addStyleClass("repoioSrChip");
					};
					var chips = new FlexBox({ wrap: "NoWrap", alignItems: "Center", renderType: "Bare", items: [chipBtn("", t("ex.all") + " " + hits.length)] }).addStyleClass("repoioSrChips"),
						shown = order.slice(0, 4), rest = order.slice(4);
					if (type && shown.indexOf(type) < 0) { shown = shown.slice(0, 3).concat([type]); rest = order.filter(function (k) { return shown.indexOf(k) < 0; }); }
					shown.forEach(function (k) { chips.addItem(chipBtn(k, t("ex.t." + k + "N") + " " + counts[k])); });
					if (rest.length) {
						chips.addItem(new MenuButton({ text: t("sr.more", [rest.length]), type: "Transparent", menu: new Menu({ items: rest.map(function (k) {
							return new MenuItem({ text: t("ex.t." + k + "N") + " (" + counts[k] + ")", press: function () { that._sType = k; that._shellShow(q); } });
						}) }) }).addStyleClass("repoioSrChip"));
					}
					head.addItem(chips);
					// Best match on top, then the groups ordered by their best result
					var vis = hits.filter(function (h) { return !type || h.d.type === type; });
					if (!type && vis.length > 1 && P.text && P.text !== "*") {
						list.addItem(new GroupHeaderListItem({ title: t("sr.top") }));
						list.addItem(row(vis[0].d, true));
					}
					order.filter(function (k) { return !type || type === k; }).forEach(function (k) {
						var g = vis.filter(function (h) { return h.d.type === k && !(h === vis[0] && !type && vis.length > 1 && P.text && P.text !== "*"); }), lim = type ? 50 : 4;
						if (!g.length) { return; }
						list.addItem(new GroupHeaderListItem({ title: t("ex.t." + k + "N"), count: String(counts[k]) }));
						g.slice(0, lim).forEach(function (h) { list.addItem(row(h.d)); });
						if (g.length > lim) {
							list.addItem(new CustomListItem({ type: "Active", press: function () { that._sType = k; that._shellShow(q); }, content: [
								new Link({ text: t("sr.showAll", [counts[k], t("ex.t." + k + "N")]), press: function () { that._sType = k; that._shellShow(q); } })
							] }).addStyleClass("repoioSrMore"));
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
		/* The preview of one result: enough to recognise it (and tell same-name records apart) without opening it */
		_shellPreview: function (d, q) {
			var that = this, t = this._t.bind(this), C = this.getOwnerComponent(), R = C.getRouter(), D = C.getModel("data").getData(), x = d.raw || {},
				P = this._sPrev, fields = [], actions = [], srcName = function (k) { return ((D.sources || {})[k] || {}).name || k; };
			if (!P || this._sPrevFor === d) { return; }
			this._sPrevFor = d;
			var fld = function (label, value, ltr) { if (value === undefined || value === null || value === "") { return; } fields.push([label, String(value), ltr]); },
				act = function (text, icon, fn, emph) { actions.push(new Button({ text: text, icon: icon, type: emph ? "Emphasized" : "Default", press: fn })); },
				open = function () { that._shellOpen(d, q); };
			act(t("sr.open"), "sap-icon://action", open, true);
			switch (d.type) {
				case "golden":
					fld(t("sr.f.id"), d.id, true);
					fld(t("sr.f.phones"), (d.phones || []).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(" · "), true);
					fld(t("sr.f.place"), d.desc);
					fld(t("sr.f.sources"), (x.rows || []).map(function (r) { return srcName(r.source) + " " + r.key; }).join(" · ") || (d.sources || []).map(srcName).join(" · "), true);
					fld(t("sr.f.quality"), d.metric !== undefined && d.metric !== null ? d.metric + "%" : "");
					fld(t("sr.f.lastChange"), [d.updated, d.owner ? PersonLink.label(d.owner) : ""].filter(Boolean).join(" · "));
					act(t("sr.lineage"), "sap-icon://org-chart", function () { that._shellClose(); R.navTo("goldenLineage", d.args); });
					break;
				case "request":
					fld(t("sr.f.id"), d.id, true); fld(t("sr.f.phones"), (d.phones || []).join(" · "), true);
					fld(t("sr.f.requester"), d.owner ? PersonLink.label(d.owner) : ""); fld(t("sr.f.compared"), x.ref, true);
					fld(t("sr.f.prob"), x.prob !== undefined ? (x.prob * 100).toFixed(1) + "%" : "");
					break;
				case "table":
					fld(t("sr.f.rows"), (x.rows || 0).toLocaleString("en-US"), true); fld(t("sr.f.cols"), x.cols);
					fld(t("sr.f.quality"), x.quality !== undefined ? x.quality + "%" : ""); fld(t("sr.f.profiled"), x.profiled, true);
					fld(t("sr.f.usedIn"), (x.usedIn || []).map(function (u) { return u.name; }).join(" · "));
					act(t("sr.tests"), "sap-icon://quality-issue", function () { that._shellClose(); R.navTo("dqTests", { "?query": { q: x.id } }); });
					break;
				case "test":
					fld(t("sr.f.where"), d.sub); fld(t("sr.f.rule"), d.desc); fld(t("sr.f.severity"), x.severity); fld(t("sr.f.status"), x.status);
					fld(t("sr.f.owner"), d.owner ? PersonLink.label(d.owner) : "");
					break;
				case "domain": case "repository": case "source":
					fld(t("sr.f.desc"), d.desc); fld(t("sr.f.owner"), d.owner ? PersonLink.label(d.owner) : "");
					fld(t("sr.f.golden"), d.stat ? Number(d.stat).toLocaleString("en-US") : "", true);
					fld(t("sr.f.quality"), d.metric !== undefined && d.metric !== null ? d.metric + "%" : "");
					break;
				case "person":
					fld(t("sr.f.role"), d.sub); fld(t("sr.f.team"), d.desc); fld(t("sr.f.email"), x.email, true); fld(t("sr.f.phone"), x.phone, true);
					break;
				default:
					fld(t("sr.f.desc"), d.desc); fld(t("sr.f.owner"), d.owner ? PersonLink.label(d.owner) : ""); fld(t("sr.f.updated"), d.updated, true);
			}
			if (d.nid) {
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
		},

		onNavSearch: function (oEvent) {
			this._buildNavigation(oEvent.getParameter("newValue") !== undefined ?
				oEvent.getParameter("newValue") : oEvent.getParameter("query"));
		},

		onNavSelect: function (oEvent) {
			var sKey = oEvent.getParameter("item").getKey(),
				oRouter = this.getOwnerComponent().getRouter();
			var sRoute = BaseController.prototype.NAV_ROUTES[sKey], oArgs = BaseController.prototype.NAV_ARGS[sKey] || {};
			this._root(function () { if (sRoute) { oRouter.navTo(sRoute, oArgs); } else { oRouter.navTo("page", { key: sKey }); } });
			if (this.getOwnerComponent().getModel("device").getProperty("/system/phone")) {
				this.byId("toolPage").setSideExpanded(false);
			}
		},

		/* A page that is hidden by navigation and shown again has the same size as before, but the browser reports it as
		   0 then full width, so every layout control on it (FlexibleColumnLayout, DynamicPage, toolbars, tables)
		   re-measured and re-laid itself out on each visit: most of the remaining lag. The page's resize listeners are
		   suspended while it is hidden and resumed when it shows; a real change of the window size still reaches them on
		   resume. ResizeHandler.suspend/resume are restricted to UI5 controls (stable in the pinned OpenUI5 version). */
		_quietHiddenPages: function () {
			var oNav = this.byId("pageContainer");
			sap.ui.require(["sap/ui/core/ResizeHandler"], function (ResizeHandler) {
				if (!ResizeHandler.suspend || !ResizeHandler.resume) { return; }
				oNav.attachNavigate(function (e) {
					var oFrom = e.getParameter("from"), oTo = e.getParameter("to");
					if (oFrom && oFrom !== oTo && oFrom.getDomRef()) { ResizeHandler.suspend(oFrom.getDomRef()); }
				});
				oNav.attachAfterNavigate(function (e) {
					var oTo = e.getParameter("to");
					if (oTo && oTo.getDomRef()) { ResizeHandler.resume(oTo.getDomRef()); }
				});
			});
		},
		_onRouteMatched: function (oEvent) {
			this.getOwnerComponent().getModel("view").setProperty("/shell/lang", this._lang());
			var sRoute = oEvent.getParameter("name"),
				sPageTour = this._pageTourId(sRoute);
			this._route = sRoute;
			this.getOwnerComponent().getModel("view").setProperty("/shell/pageTour", !!sPageTour);
			// A page tour opens the first time its page opens, once the platform tour is done
			if (sPageTour && Tour.seen("platform") && !Tour.seen(sPageTour)) {
				clearTimeout(this._pageTourTimer);
				this._pageTourTimer = setTimeout(function () {
					if (this._route === sRoute && !Tour.running()) { this.onPageTour(); }
				}.bind(this), 1800);
			}
			var sKey = sRoute === "page" ? oEvent.getParameter("arguments").key :
					sRoute === "home" ? "home" : sRoute === "connections" ? "connections" :
					sRoute === "ontology" ? "ontologyExplorer" : sRoute === "workflow" ? "newWorkflow" :
					sRoute === "jobs" || sRoute === "jobRun" || sRoute === "streams" ? "dataJobs" : sRoute === "workflows" ? "workflowsList" :
					sRoute === "reports" || sRoute === "report" || sRoute === "studio" ? "reports" : sRoute === "broadcasts" ? "broadcasts" :
					sRoute === "dataSync" || sRoute === "dataSyncFlow" ? "dataSync" : sRoute === "apiManagement" || sRoute === "apiReference" ? "apiManagement" : sRoute === "users" ? "users" : sRoute === "roles" ? "rolesAccess" : sRoute === "system" ? "systemConfiguration" : sRoute === "announcements" ? "announcements" : sRoute === "audit" ? "auditLog" : sRoute === "models" || sRoute === "rematchMove" ? "modelsRules" : /^golden/.test(sRoute) ? this._goldenKey(sRoute, oEvent.getParameter("arguments") || {}) : sRoute === "matches" ? "matchDetection" : sRoute === "quarantine" ? "quarantine" : /^dq(Tests|Test|Edit)$/.test(sRoute) ? "testCases" : sRoute === "dqAlerts" ? "alerts" : sRoute === "feeds" ? "feeds" : sRoute === "catalog" || sRoute === "newRequest" ? "templatesCatalog" : sRoute === "openRequests" || sRoute === "request" ? "openChangeRequests" : sRoute === "templates" || sRoute === "template" ? "templateAuthoring" : sRoute === "refdata" || sRoute === "refList" ? "referenceData" : "domains";
			this._sSelectedKey = sKey;
			this._trailStep(sRoute, sKey, oEvent.getParameter("arguments") || {});
			// the side navigation re-measures all its items when the selection changes: done after the page has painted,
			// not in the same frame (the page opens first, the highlight follows)
			clearTimeout(this._navSelT);
			this._navSelT = setTimeout(function () {
				var oSide = this.byId("sideNavigation");
				if (this.byId("navList").getItems().length && oSide.getSelectedKey() !== this._sSelectedKey) {
					this._expandTo(this._sSelectedKey);
					oSide.setSelectedKey(this._sSelectedKey);
				}
			}.bind(this), 60);
		},

		/* Golden records pages belong to their entity's item: the domain of the page, or of the repository it shows */
		_goldenKey: function (sRoute, a) {
			var d = a.domain, repos = this.getOwnerComponent().getModel("data").getProperty("/repos") || {};
			if (!d && a.repo && repos[a.repo]) { d = repos[a.repo].domainId; }
			d = d || "customers";
			return "golden" + d.charAt(0).toUpperCase() + d.slice(1);
		},
		/* A child page (e.g. Data jobs) can only be selected when its parent item is expanded. */
		_expandTo: function (sKey) {
			var fnWalk = function (aItems) {
				aItems.forEach(function (it) {
					var aSub = it.getItems ? it.getItems() : [];
					// Fiori side navigation: only the group of the current page stays open, so the tree fits the screen.
					if (it.isA("sap.tnt.NavigationListItem") && aSub.length) {
						it.setExpanded(aSub.some(function (c) { return c.getKey && c.getKey() === sKey; }));
					}
					fnWalk(aSub);
				});
			};
			fnWalk(this.byId("navList").getItems());
		},

		onToggleSide: function () {
			SideNav.toggle(this.byId("toolPage"), this.byId("pageContainer"));
		},

		/* Back trail: pages reached from another page (a link, a row, a tile) get a Back button in the shell header that
		   returns to the page before. Choosing from the side navigation or the logo starts a new trail; the browser's own
		   Back is recognised, so both stay in step. */
		_trailStep: function (sRoute, sKey, a) {
			var h = HashChanger.getInstance().getHash() || "", t = this._trail || [], vm = this.getOwnerComponent().getModel("view");
			var label = this._pageLabel(sRoute, sKey, a);
			if (this._fromNav || !t.length) { t = [{ h: h, label: label }]; }
			else if (t.length > 1 && t[t.length - 2].h === h) { t.pop(); }
			else if (t[t.length - 1].h !== h) { t.push({ h: h, label: label }); }
			this._fromNav = false;
			this._trail = t.slice(-25);
			var prev = this._trail.length > 1 ? this._trail[this._trail.length - 2] : null,
				oB = this.getOwnerComponent().bundle;
			vm.setProperty("/shell/canBack", !!prev);
			// shown and hidden with a class: toggling "visible" re-rendered the whole shell header on every navigation
			this.byId("backBtn").toggleStyleClass("repoioBackHidden", !prev);
			vm.setProperty("/shell/backTip", prev ? oB.getText("shell.backTo", [prev.label]) : "");
		},
		/* What the Back button names: the object for a detail page, the page title otherwise */
		_pageLabel: function (sRoute, sKey, a) {
			var oB = this.getOwnerComponent().bundle, T = function (k, x) { return oB.getText(k, x); },
				repo = function (id) { var r = this.getOwnerComponent().getModel("data").getProperty("/repos/" + id); return r ? r.name : id; }.bind(this);
			switch (sRoute) {
				case "dqTest": case "dqEdit": return T("shell.pg.test", [a.id]);
				case "jobRun": return T("shell.pg.run", [a.runId]);
				case "table": return T("shell.pg.table", [a.table]);
				case "repository": return repo(a.repo);
				case "domain":
					var d = (this.getOwnerComponent().getModel("data").getProperty("/domains") || []).filter(function (x) { return x.id === a.domain; })[0];
					return d ? (sap.ui.getCore().getConfiguration().getLanguage().indexOf("ar") === 0 ? d.name : d.nameEn) : T("shell.pg.domain", [a.domain]);
				case "goldenRecord": case "goldenLineage": case "template": case "refList": case "request": return a.id;
				case "rematchMove": return T("rmv.title");
				case "newRequest": return T("shell.pg.newRequest", [a.id]);
				case "matches": case "quarantine": return a.id ? a.id : T("nav." + sKey);
				default: return T("nav." + sKey);
			}
		},
		onBack: function () {
			var t = this._trail || [];
			if (t.length > 1) { HashChanger.getInstance().setHash(t[t.length - 2].h); }
		},
		onHome: function () {
			var oRouter = this.getOwnerComponent().getRouter();
			this._root(function () { oRouter.navTo("home"); });
		},
		/* A side-navigation choice or the logo starts a new back trail. If it does not change the page (already there),
		   no route event follows, so the trail is reset here. */
		_root: function (fnNav) {
			var hc = HashChanger.getInstance(), before = hc.getHash();
			this._fromNav = true;
			fnNav();
			if (hc.getHash() === before) {
				this._fromNav = false;
				this._trail = (this._trail || []).slice(-1);
				this.getOwnerComponent().getModel("view").setProperty("/shell/canBack", false);
			}
		},

		onInbox: function () {
			this.getOwnerComponent().getRouter().navTo("openRequests", { "?query": { tab: "waiting" } });
		},
		/* The inbox count: requests waiting for my decision (GET /api/v1/changeRequests?waitingForMe=true). */
		/* The loading indicator on the page area, on every page: from the click until the page is drawn and its own reads
		   have answered (switching from one record to the next included), and while a change is saved. The browser is
		   busy building a page, so a timer could not show it: it is shown at once on navigation, and only reads and
		   writes outside a navigation wait 250 ms so a quick save does not flash. */
		_pageBusy: function () {
			var pc = this.byId("pageContainer"), opening = false, R = this.getOwnerComponent().getRouter(), late = null;
			if (!pc) { return; }
			pc.setBusyIndicatorDelay(0);
			var frames = function (fn) { requestAnimationFrame(function () { requestAnimationFrame(fn); }); };
			var show = function () {
				var on = opening || Api.busy.count() > 0;
				if (on && !pc.getBusy()) {
					if (opening) { pc.setBusy(true); return; }
					clearTimeout(late);
					late = setTimeout(function () { pc.setBusy(opening || Api.busy.count() > 0); }, 250);
				} else if (!on) {
					clearTimeout(late);
					pc.setBusy(false);
				}
			};
			Api.busy.on(function () { setTimeout(show, 0); });
			var opens = function () { Api.busy.window(1500); opening = true; show(); };
			// shown before the page is built (the router waits two frames for it), and again as its route matches
			sap.ui.require(["repoio/console/util/links"], function (Links) { Links.onBeforeOpen(opens); });
			R.attachBeforeRouteMatched(opens);
			// inside a page: the reads a click or Enter starts (a filter, a tab, the next page) show it too, after 250 ms
			var acted = function (e) { if (e.type === "click" || e.key === "Enter") { Api.busy.window(1500); } };
			document.addEventListener("click", acted, true);
			document.addEventListener("keydown", acted, true);
			R.attachRouteMatched(function () {
				// the page's own reads start in its route handler; it is done once drawn and they have answered
				frames(function () { opening = false; show(); });
			});
		},
		_inbox: function () {
			var vm = this.getOwnerComponent().getModel("view");
			this._api("GET", "api/v1/changeRequests?waitingForMe=true").then(function (r) {
				vm.setProperty("/shell/inbox", r.status === 200 && r.body ? r.body.length : 0);
			}).catch(function () { vm.setProperty("/shell/inbox", 0); });
		},

		/* Notifications open Feeds: the awareness stream (README §2.7). */
		/* ---------- Notification tray (ADR-0012) ----------
		   Personal and actionable: "Needs you" (an approval waiting for me, a pair assigned to me, a write-back conflict on my
		   request) and "Conversations" (replies, mentions, likes on my posts and comments). GET /notifications (unread first,
		   permission-filtered), POST /notifications/read. Announcements are not repeated here. Sample: feeds.json /notifications;
		   read state lives in the page session. */
		_notes: function () { return this.getOwnerComponent().getModel("feeds").getProperty("/notifications") || []; },
		_syncBell: function () {
			var n = this._notes().filter(function (x) { return x.unread; }).length, b = this.byId("bellBtn"), t = this._t.bind(this);
			var d = this.byId("bellBadge"); if (d) { d.setValue(String(n)); d.setVisible(n > 0); }
			b.unbindProperty("tooltip"); b.setTooltip(n ? t("tray.tipN", [n]) : t("shell.notifications"));
		},
		_t: function (k, a) { return this.getOwnerComponent().bundle.getText(k, a); },
		_noteAgo: function (s) {
			var F = this.getOwnerComponent().getModel("feeds"), ts = function (x) { return new Date(x.replace(" ", "T")).getTime(); },
				m = Math.round((ts(F.getProperty("/now")) - ts(s)) / 60000);
			if (m < 60) { return this._t("feed.ago.m", [Math.max(m, 1)]); }
			if (m < 1440) { return this._t("feed.ago.h", [Math.round(m / 60)]); }
			return m < 10080 ? this._t("feed.ago.d", [Math.round(m / 1440)]) : s.slice(0, 10);
		},
		/* The words of the post or comment a conversation notification is about (one line in the tray) */
		_noteExcerpt: function (tg) {
			var ar = this._lang() === "ar", e = (this.getOwnerComponent().getModel("feeds").getProperty("/events") || []).filter(function (x) { return x.id === tg.item; })[0];
			if (!e) { return ""; }
			var c = tg.comment ? (e.comments || []).filter(function (x) { return x.id === tg.comment; })[0] : e;
			var s = c ? (ar ? c.ar : c.en) : "";
			if (!s && e.obj) { s = e.obj.title || (ar ? e.obj.title_ar : e.obj.title_en); }
			// @mentions are stored with the directory name; show them in the UI language
			if (!ar) { people.names().forEach(function (n) { s = s.split("@" + n).join("@" + PersonLink.label(n)); }); }
			return s.length > 110 ? s.slice(0, 107) + "…" : s;
		},
		_noteItem: function (x) {
			var that = this, p = people.get(x.actor), who = x.actor ? PersonLink.label(x.actor) : this._t("feed.system"),
				ids = x.args.map(function (a) { return typeof a === "string" ? "\u2066" + a + "\u2069" : a; }), // IDs stay LTR inside Arabic
				args = x.kind === "likes" ? [who, x.args[0] - 1] : [who].concat(ids);
			if (x.kind === "conflict") { args = ids; }
			return new NotificationListItem({
				title: this._t("tray.k." + x.kind + (x.kind === "likes" && x.args[0] < 2 ? "1" : ""), args),
				description: x.group === "needs" ? x.about || "" : this._noteExcerpt(x.target),
				datetime: this._noteAgo(x.at), unread: x.unread, showCloseButton: false, truncate: false, hideShowMoreButton: true,
				authorInitials: p ? p.initials : "", authorAvatarColor: "Accent6",
				authorPicture: p ? "" : x.kind === "conflict" ? "sap-icon://error" : "sap-icon://bell",
				priority: x.kind === "conflict" ? "High" : x.group === "needs" ? "Medium" : "None",
				press: function () { that._openNote(x); }
			}).addStyleClass("repoioTrayItem");
		},
		_openNote: function (x) {
			var C = this.getOwnerComponent(), R = C.getRouter();
			x.unread = false; this._syncBell();
			if (this._tray) { this._tray.close(); }
			if (x.target.route) { R.navTo(x.target.route, x.target.args); return; }
			// A post or comment: Feeds shows the card with its thread open and scrolls to it
			C._feedFocus = x.target;
			R.navTo("feeds", {});
			sap.ui.getCore().getEventBus().publish("repoio.feeds", "focus");
		},
		_trayContent: function () {
			var that = this, t = this._t.bind(this), N = this._notes(), list = new NotificationList({ showNoData: false });
			[["needs", "sap-icon://task"], ["talk", "sap-icon://discussion"]].forEach(function (g) {
				var items = N.filter(function (x) { return x.group === g[0]; }).sort(function (a, b) { return (b.unread - a.unread) || (a.at < b.at ? 1 : -1); });
				if (!items.length) { return; }
				list.addItem(new NotificationListGroup({ title: t("tray." + g[0]) + " (" + items.length + ")", showItemsCounter: false, showCloseButton: false, autoPriority: false,
					collapsed: false, enableCollapseButtonWhenEmpty: false, items: items.map(that._noteItem.bind(that)) }));
			});
			return N.length ? [list] : [new IllustratedMessage({ illustrationType: "sapIllus-NoNotifications", illustrationSize: "Spot", title: t("tray.empty") })];
		},
		onNotifications: function (oEvent) {
			var that = this, t = this._t.bind(this), oBtn = oEvent.getSource();
			if (this._tray && this._tray.isOpen()) { this._tray.close(); return; }
			if (this._tray) { this._tray.destroy(); }
			var unread = this._notes().filter(function (x) { return x.unread; }).length;
			this._tray = new ResponsivePopover({
				title: t("tray.title"), placement: "Bottom", contentWidth: "26rem", contentHeight: "auto", showHeader: true,
				customHeader: new Bar({
					contentLeft: [new Title({ text: t("tray.title"), level: "H2" }), new Text({ text: unread ? t("tray.unreadN", [unread]) : "" }).addStyleClass("repoioUmMuted")],
					contentRight: [new Button({ text: t("tray.markAll"), type: "Transparent", enabled: unread > 0, press: function () {
						that._notes().forEach(function (x) { x.unread = false; });
						that._syncBell(); that._tray.close(); MessageToast.show(t("tray.t.allRead"));
					} })]
				}),
				content: this._trayContent(),
				endButton: new Button({ text: t("tray.openFeeds"), icon: "sap-icon://feed", type: "Transparent", press: function () {
					that._tray.close(); that.getOwnerComponent().getRouter().navTo("feeds", {});
				} }),
				afterClose: function () { oBtn.focus(); }
			}).addStyleClass("repoioTray");
			this.getView().addDependent(this._tray);
			this._tray.openBy(oBtn);
		},

		_lang: function () { return sap.ui.getCore().getConfiguration().getLanguage().indexOf("ar") === 0 ? "ar" : "en"; },

		/* Language menu: English (LTR) or Arabic (RTL); the page reloads in the chosen direction. */
		/* ---------- sign-in (ADR-0026) ----------
		   One sign-in page for every user. The service checks the password (Argon2id), locks a user name for 15 minutes
		   after five failures, sets the session cookie and audits every attempt; the page shows what the API answers. */
		_api: function (method, path, body) {
			return fetch(path, { method: method, credentials: "same-origin",
				headers: body === undefined ? {} : { "Content-Type": "application/json" },
				body: body === undefined ? undefined : JSON.stringify(body) })
				.then(function (r) { return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { /* not JSON */ } return { status: r.status, body: j }; }); });
		},
		_me: function () {
			var that = this, vm = this.getOwnerComponent().getModel("view");
			return this._api("GET", "api/v1/auth/me").then(function (r) {
				if (r.status === 200) { that._session(r.body); } else { vm.setProperty("/shell/signedIn", false); }
			}).catch(function () { vm.setProperty("/shell/signedIn", false); });
		},
		_session: function (me) {
			var vm = this.getOwnerComponent().getModel("view");
			if ((vm.getProperty("/me/user") || {}).id !== (me.user || {}).id) {
				// A new session: read everything again and re-open the current page with the new user's data
				Live.reset();
				var R = this.getOwnerComponent().getRouter();
				if (vm.getProperty("/shell/signedIn") === false) { setTimeout(function () { R.parse(HashChanger.getInstance().getHash()); }, 0); }
			}
			vm.setProperty("/me", me);
			vm.setProperty("/shell/signedIn", true);
			this._inbox();
			clearInterval(this._inboxTimer);
			this._inboxTimer = setInterval(this._inbox.bind(this), 60000);
			var name = (me.user && (me.user.displayName || me.user.username)) || "";
			var initials = name.split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join("");
			if (this.byId("userAvatar")) { this.byId("userAvatar").setInitials(initials || "?"); }
		},
		_resetSignIn: function () {
			var vm = this.getOwnerComponent().getModel("view");
			vm.setProperty("/signin", { user: "", pass: "", locked: false, error: "", userState: "None", passState: "None", busy: false });
		},
		_signInText: function (k) {
			var oB = this.getOwnerComponent().bundle;
			return oB ? oB.getText(k) : "";
		},
		onSignIn: function () {
			var that = this, vm = this.getOwnerComponent().getModel("view"), s = vm.getProperty("/signin"), T = this._signInText.bind(this),
				user = (s.user || "").trim(), pass = s.pass || "";
			if (s.busy) { return; }
			vm.setProperty("/signin/userState", user ? "None" : "Error");
			vm.setProperty("/signin/passState", pass ? "None" : "Error");
			if (!user || !pass) { vm.setProperty("/signin/error", T("signin.empty")); return; }
			vm.setProperty("/signin/busy", true);
			this._api("POST", "api/v1/auth/signin", { username: user, password: pass }).then(function (r) {
				vm.setProperty("/signin/busy", false);
				if (r.status === 200) {
					that._resetSignIn();
					// every sign-in opens on Home and its welcome, never on the last page of an earlier session (p1-trial)
					HashChanger.getInstance().replaceHash("");
					that._session(r.body);
					if (r.body.mustChangePassword) { that.onChangePw(true); } else if (!Tour.seen("platform")) { setTimeout(that.onTour.bind(that), 1200); }
					return;
				}
				vm.setProperty("/signin/pass", "");
				vm.setProperty("/signin/passState", "Error");
				var code = r.body && r.body.code;
				vm.setProperty("/signin/error", code === "locked" ? T("signin.locked") : code === "signin_failed" ? T("signin.bad")
					: (r.body && r.body.detail) || T("signin.bad"));
				that.byId("siPass").focus();
			}).catch(function () { vm.setProperty("/signin/busy", false); vm.setProperty("/signin/error", T("signin.unreachable")); });
		},
		onSignInLang: function (oEvent) {
			var sNext = oEvent.getParameter("selectedItem").getKey();
			if (sNext === this._lang()) { return; }
			try { localStorage.setItem("repoio-lang", sNext); } catch (e) { /* storage blocked */ }
			window.location.reload();
		},
		onForgotPw: function () {
			var T = this._signInText.bind(this);
			sap.ui.require(["sap/m/MessageBox"], function (MessageBox) {
				MessageBox.information(T("signin.forgotMsg"), { title: T("signin.forgot") });
			});
		},
		onChangePw: function (bFirst) {
			bFirst = bFirst === true;
			var that = this, T = this._signInText.bind(this), vm = this.getOwnerComponent().getModel("view");
			var later = !bFirst || !!vm.getProperty("/me/changeLaterAllowed");
			vm.setProperty("/pw", { user: vm.getProperty("/me/user/username") || "", cur: "", next: "", again: "", error: "" });
			sap.ui.require(["sap/m/Dialog", "sap/m/Input", "sap/m/Label", "sap/m/MessageStrip", "sap/m/Text"], function (Dialog, Input, Lbl, MessageStrip, Txt) {
				var inp = function (path, type) { return new Input({ value: "{view>/pw/" + path + "}", type: type || "Password", textDirection: "LTR" }); },
					oDlg = new Dialog({
						title: T(bFirst ? "signin.first.title" : "signin.change"), contentWidth: "22rem", draggable: true,
						content: [new VBox({ renderType: "Bare", items: [
							new MessageStrip({ text: T("signin.first.note"), type: "Warning", showIcon: true, visible: bFirst }).addStyleClass("sapUiSmallMarginBottom"),
							new MessageStrip({ text: "{view>/pw/error}", type: "Error", showIcon: true, visible: "{= !!${view>/pw/error}}" }).addStyleClass("sapUiSmallMarginBottom"),
							new Lbl({ text: T("signin.pw.cur"), required: true }), inp("cur"),
							new Lbl({ text: T("signin.pw.new"), required: true }), inp("next"),
							new Lbl({ text: T("signin.pw.again"), required: true }), inp("again"),
							new Txt({ text: T("signin.pw.rules") }).addStyleClass("repoioSignInHint sapUiTinyMarginTop")
						] }).addStyleClass("sapUiSmallMargin")],
						beginButton: new Button({ text: T("signin.pw.save"), type: "Emphasized", press: function () {
							var p = vm.getProperty("/pw");
							if (!p.cur || !p.next || !p.again) { vm.setProperty("/pw/error", T("signin.empty")); return; }
							if (p.next !== p.again) { vm.setProperty("/pw/error", T("signin.pw.mismatch")); return; }
							that._api("POST", "api/v1/auth/password", { currentPassword: p.cur, newPassword: p.next }).then(function (r) {
								if (r.status === 204) { oDlg.close(); vm.setProperty("/me/mustChangePassword", false); MessageToast.show(T("signin.pw.done")); return; }
								vm.setProperty("/pw/error", r.status === 401 ? T("signin.pw.wrongCurrent") : (r.body && r.body.detail) || T("signin.pw.weak"));
							});
						} }),
						endButton: later ? new Button({ text: T(bFirst ? "signin.first.later" : "signin.pw.cancel"), press: function () { oDlg.close(); } }) : undefined,
						afterClose: function () {
							oDlg.destroy(); vm.setProperty("/pw", {});
							if (bFirst && !Tour.seen("platform")) { setTimeout(that.onTour.bind(that), 600); }
						}
					});
				that.getView().addDependent(oDlg);
				oDlg.open();
			});
		},
		onSignOut: function () {
			var that = this;
			if (this._userPop) { this._userPop.close(); }
			clearInterval(this._inboxTimer);
			Live.reset();
			this._api("POST", "api/v1/auth/signout").finally(function () {
				// a clean start: the next sign-in begins on Home with nothing left over from this session's pages
				window.location.replace(window.location.pathname + window.location.search + "#/");
				window.location.reload();
			});
		},

		onLanguage: function (oEvent) {
			var sNext = oEvent.getParameter("item").getKey();
			if (sNext === this._lang()) { return; }
			try { localStorage.setItem("repoio-lang", sNext); } catch (e) { /* storage blocked */ }
			window.location.reload();
		},

		/* User card: who is signed in, their team and roles (from the synced user directory, ADR-0009), shortcuts to their
		   own work, and sign-out through Entra ID. */
		_T: function () { var oB = this.getOwnerComponent().bundle; return function (k, a) { return oB.getText(k, a); }; },

		/* Role groups of the signed-in user (GET /api/v1/auth/me), used to adapt the platform tour */
		_roleGroups: function () {
			var me = this.getOwnerComponent().getModel("view").getProperty("/me") || {}, T = this._T(), roles = me.roles || [], groups = [];
			roles.forEach(function (r) { var g = Tour.ROLE_GROUP[r]; if (g && groups.indexOf(g) < 0) { groups.push(g); } });
			return { groups: groups, names: roles.map(function (r) { return T("p.role." + r); }) };
		},

		onTour: function (aGroups, sAs) {
			var that = this, T = this._T();
			if (this._userPop && this._userPop.isOpen()) { this._userPop.close(); }
			Promise.resolve().then(function () {
				var rg = that._roleGroups(), groups = Array.isArray(aGroups) ? aGroups : rg.groups;
				var intro = sAs ? T("tour.previewAs", [T("help.as." + sAs)]) : rg.names.length ? T("tour.forRoles", [rg.names.join("، ")]) : "";
				// The tour points at navigation items, so it opens the collapsed side navigation and closes it again at the end
				var oToolPage = that.byId("toolPage"), bWas = oToolPage.getSideExpanded();
				oToolPage.setSideExpanded(true);
				setTimeout(function () {
					Tour.start(that, T, "platform", groups, intro, function () { if (!bWas) { oToolPage.setSideExpanded(false); } });
				}, bWas ? 0 : 450);
			});
		},

		/* The current page's tour (workflow designer, ontology explorer) */
		_pageTourId: function (sRoute) { return { workflow: "wf", ontology: "onto" }[sRoute] || ""; },
		onPageTour: function () {
			var id = this._pageTourId(this._route), oPage = this.byId("pageContainer").getCurrentPage();
			if (id && oPage && oPage.getController) { Tour.start(oPage.getController(), this._T(), id); }
		},

		onHelp: function (e) {
			var k = e.getParameter("item").getKey();
			if (k === "platform") { this.onTour(); }
			else if (k === "page") { this.onPageTour(); }
			else if (k.indexOf("as:") === 0) { var g = k.slice(3); this.onTour(g === "viewer" ? [] : [g], g); }
			else if (k === "guide") { MessageToast.show(this._T()("help.guideT")); }
			else if (k === "bestPractices") { this.onGuide({ getSource: function () { return this.byId("guideBtn"); }.bind(this) }); }
		},

		/* ---------- Best practices for the page on screen ----------
		   Static help content (docs/guides in the product, model/guides.json here): what the page is for, what to do,
		   what to avoid and related pages. It explains the governed path; it never holds business rules or data. */
		onGuide: function (oEvent) {
			var that = this, C = this.getOwnerComponent(), M = C.getModel("guides"), oBtn = oEvent.getSource(), t = this._t.bind(this);
			if (this._guide && this._guide.isOpen()) { this._guide.close(); return; }
			M.dataLoaded().then(function () {
				var d = M.getData(), route = that._route || "home", key = d.alias[route] || route, gd = d.guides[key] || d.guides["default"],
					L = gd[that._lang() === "ar" ? "ar" : "en"], R = C.getRouter(),
					NOARGS = ["home", "domains", "connections", "ontology", "workflows", "jobs", "streams", "reports", "broadcasts", "dataSync", "apiReference",
						"apiManagement", "users", "roles", "system", "announcements", "audit", "models", "goldenRecords", "matches", "quarantine", "dqTests", "dqAlerts", "feeds"],
					item = function (s, icon, cls) {
						return new HBox({ alignItems: "Start", renderType: "Bare", items: [
							new Icon({ src: icon, decorative: true }).addStyleClass(cls), new Text({ text: s })
						] }).addStyleClass("repoioBpItem");
					},
					links = (gd.links || []).filter(function (k) { return NOARGS.indexOf(k) > -1 && k !== route && d.guides[k]; }).map(function (k) {
						return new Link({ text: d.guides[k][that._lang() === "ar" ? "ar" : "en"].title, press: function () { that._guide.close(); R.navTo(k, {}); } });
					});
				if (that._guide) { that._guide.destroy(); }
				that._guide = new ResponsivePopover({
					placement: "Bottom", contentWidth: "27rem", showHeader: true,
					customHeader: new Bar({ contentLeft: [new Icon({ src: "sap-icon://lightbulb", decorative: true }).addStyleClass("repoioBpHeadIcon"),
						new Title({ text: t("bp.title", [L.title]), level: "H2", wrapping: true })] }),
					content: [new VBox({ renderType: "Bare", items: [
						new Text({ text: L.purpose }).addStyleClass("repoioBpPurpose"),
						new Title({ text: t("bp.do"), level: "H3" }).addStyleClass("repoioBpSec"),
						new VBox({ renderType: "Bare", items: L["do"].map(function (s) { return item(s, "sap-icon://accept", "repoioBpDo"); }) }),
						new Title({ text: t("bp.avoid"), level: "H3" }).addStyleClass("repoioBpSec"),
						new VBox({ renderType: "Bare", items: L.avoid.map(function (s) { return item(s, "sap-icon://decline", "repoioBpAvoid"); }) }),
						new Title({ text: t("bp.related"), level: "H3", visible: links.length > 0 }).addStyleClass("repoioBpSec"),
						new FlexBox({ wrap: "Wrap", renderType: "Bare", items: links, visible: links.length > 0 }).addStyleClass("repoioBpLinks")
					] }).addStyleClass("repoioBpBody")],
					endButton: new Button({ text: t("bp.guide"), icon: "sap-icon://course-book", type: "Transparent", press: function () {
						that._guide.close(); MessageToast.show(t("help.guideT"));
					} }),
					afterClose: function () { oBtn.focus(); }
				}).addStyleClass("repoioBp");
				that.getView().addDependent(that._guide);
				that._guide.openBy(oBtn);
			});
		},

		/* User card: who is signed in and their roles (GET /api/v1/auth/me), shortcuts to their own work, sign-out. Team and
		   department come with the directory sync (M5). */
		onUser: function (oEvent) {
			var that = this, oSrc = oEvent.getSource(), T = this._T(), me = this.getOwnerComponent().getModel("view").getProperty("/me") || {},
				u = me.user || {}, R = this.getOwnerComponent().getRouter();
			if (this._userPop) { this._userPop.destroy(); }
			var name = u.displayName || u.username || "",
				initials = name.split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join("") || "?",
				oPop = this._userPop = new ResponsivePopover({ showHeader: false, placement: "Bottom", contentWidth: "20rem", content: [] }).addStyleClass("repoioUserCard"),
				go = function (route, args) { oPop.close(); R.navTo(route, args || {}); };
			this.getView().addDependent(oPop);
			oPop.addContent(new VBox({ renderType: "Bare", items: [
				new HBox({ alignItems: "Center", renderType: "Bare", items: [
					new Avatar({ initials: initials, displaySize: "M" }).addStyleClass("sapUiSmallMarginEnd"),
					new VBox({ renderType: "Bare", items: [new Title({ text: name, level: "H3" }), new Text({ text: u.username || "", textDirection: "LTR" })] })
				] }).addStyleClass("repoioUserHead"),
				new VBox({ renderType: "Bare", items: [
					new Label({ text: T("shell.uc.roles") }),
					new HBox({ wrap: "Wrap", renderType: "Bare", items: (me.roles || []).map(function (r) { return new ObjectStatus({ text: T("p.role." + r), state: "Information", inverted: true }).addStyleClass("repoioUserRole"); }) })
				] }).addStyleClass("repoioUserBody"),
				new List({ showSeparators: "Inner", items: [
					new StandardListItem({ title: T("nav.myRequests"), icon: "sap-icon://request", type: "Active", press: function () { go("openRequests", { "?query": { tab: "mine" } }); } }),
					new StandardListItem({ title: T("nav.awaitingApproval"), icon: "sap-icon://inbox", type: "Active", press: function () { go("openRequests", { "?query": { tab: "waiting" } }); } }),
					new StandardListItem({ title: T("signin.change"), icon: "sap-icon://key", type: "Active", press: function () { oPop.close(); that.onChangePw(false); } }),
					new StandardListItem({ title: T("shell.uc.signOut"), icon: "sap-icon://log", type: "Active", press: function () { that.onSignOut(); } })
				] }).addStyleClass("repoioUserList")
			] }));
			oPop.openBy(oSrc);
		}
	});
});
