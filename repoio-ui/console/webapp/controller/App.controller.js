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
	"repoio/console/controller/BaseController",
	"sap/ui/core/routing/HashChanger",
	"sap/m/Button",
	"sap/m/Bar",
	"sap/ui/core/Icon",
	"sap/m/Link",
	"sap/m/FlexBox",
	"repoio/console/util/shellSearch",
	"repoio/console/util/api",
	"repoio/console/util/sideNav",
	"repoio/console/util/tray",
	"repoio/console/util/navAccess",
	"repoio/console/util/session",
	"repoio/console/util/titleRoom",
	"repoio/console/util/people"
], function (Controller, NavigationListItem, NavigationListGroup, ResponsivePopover, VBox, HBox, Avatar, Title, Text, Label, ObjectStatus, List, StandardListItem,
	MessageToast, Tour, BaseController, HashChanger, Button, Bar, Icon, Link, FlexBox, ShellSearch, Api, SideNav, Tray, NavAccess, Session, TitleRoom, People) {
	"use strict";

	return Controller.extend("repoio.console.controller.App", Object.assign({}, Tray, ShellSearch, {
		onInit: function () {
			this.getView().addStyleClass(this.getOwnerComponent().getContentDensityClass());
			// Shell state lives under /shell; JSONModel.setProperty does not create the parent object, so it exists first
			// The session lives in an HttpOnly cookie (ADR-0026); the shell asks the API who is signed in.
			var bSigned = false;
			this.getOwnerComponent().getModel("view").setProperty("/shell", { lang: this._lang(), pageTour: false, canBack: false, backTip: "", signedIn: bSigned });
			this._resetSignIn();
			this._me();
			// the service ended the session (idle or absolute limit): the sign-in page says so instead of every page failing
			Session.whenEnded(function () { this.getOwnerComponent().getModel("view").setProperty("/shell/signedIn", false); }.bind(this));
			var sLang = this._lang();
			this.byId("langMenu").getItems().forEach(function (it) { it.setIcon(it.getKey() === sLang ? "sap-icon://accept" : ""); });
			var oNav = this.getOwnerComponent().getModel("nav");
			Promise.all([oNav.dataLoaded(), this.getOwnerComponent().bundleReady]).then(function () {
				this._buildNavigation("");
				// First login: the guided tour opens once the shell is on screen (per-user "seen" flag; replay from the user menu)
				if (bSigned && !Tour.seen("platform")) { setTimeout(this.onTour.bind(this), 1500); }
			}.bind(this));
			this.getOwnerComponent().getRouter().attachRouteMatched(this._onRouteMatched, this);
			this._pageBusy();
			this._quietHiddenPages();
			this._watchScrollAreas();
			this._searchShortcut();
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
					// before the browser paints: a title that has just got its height takes its room in the same frame
					entries.forEach(function (e) { var w = e.target._repoioWrapper || e.target; TitleRoom.fix(w.closest(".sapFDynamicPage")); measure(w); });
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
				pages = this.getOwnerComponent().getModel("view").getProperty("/pages"),
				fnMatch = function (n) {
					return NavAccess.sees(pages, grants, n) && (!q || fnText(n.key).toLowerCase().indexOf(q) > -1 ||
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
					sRoute === "dataSync" || sRoute === "dataSyncFlow" ? "dataSync" : sRoute === "apiManagement" || sRoute === "apiReference" ? "apiManagement" : sRoute === "users" ? "users" : sRoute === "roles" ? "rolesAccess" : sRoute === "system" ? "systemConfiguration" : sRoute === "announcements" ? "announcements" : sRoute === "audit" ? "auditLog" : sRoute === "models" ? "modelsRules" : /^golden/.test(sRoute) ? this._goldenKey(sRoute, oEvent.getParameter("arguments") || {}) : sRoute === "matches" ? "matchDetection" : sRoute === "quarantine" ? "quarantine" : /^dq(Tests|Test|Edit)$/.test(sRoute) ? "testCases" : sRoute === "dqAlerts" ? "alerts" : sRoute === "feeds" ? "feeds" : sRoute === "catalog" || sRoute === "newRequest" ? "templatesCatalog" : sRoute === "openRequests" || sRoute === "request" ? "openChangeRequests" : sRoute === "templates" || sRoute === "template" ? "templateAuthoring" : sRoute === "refdata" || sRoute === "refList" ? "referenceData" : "domains";
			this._sSelectedKey = sKey;
			this._trailStep(sRoute, sKey, oEvent.getParameter("arguments") || {});
			this._guard(sKey);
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
			var pc = this.byId("pageContainer"), opening = false, R = this.getOwnerComponent().getRouter(), late = null, none = null;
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
			sap.ui.require(["repoio/console/util/links"], function (Links) { Links.onBeforeOpen(function () {
				opens();
				// the address of the page already shown, written another way ("#/" for "#"): no route follows
				clearTimeout(none);
				none = setTimeout(function () { opening = false; show(); }, 2000);
			}); });
			R.attachBeforeRouteMatched(function () { clearTimeout(none); opens(); });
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

		_t: function (k, a) { return this.getOwnerComponent().bundle.getText(k, a); },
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
		/* Opens the console for the user. While a temporary password must be changed the service refuses every other call, so
		   nothing opens before it is: a page built then would keep the refused answers. False: still waiting for that. */
		_session: function (me) {
			var vm = this.getOwnerComponent().getModel("view"), first = !Session.current();
			if (me.mustChangePassword && !me.changeLaterAllowed) {
				vm.setProperty("/me", me);
				this.getOwnerComponent().bundleReady.then(this.onChangePw.bind(this, true));
				return false;
			}
			Session.start(me);
			vm.setProperty("/me", me);
			this._api("GET", "api/v1/navigation").then(function (r) {
				if (r.status !== 200) { return; }
				vm.setProperty("/pages", r.body);
				return this.getOwnerComponent().bundleReady.then(function () { this._buildNavigation(""); this._guard(this._sSelectedKey); }.bind(this));
			}.bind(this));
			vm.setProperty("/shell/signedIn", true);
			// the names on every page open the person's quick view: administrators' own list fills it (util/live), stewards read theirs
			if (Session.has("ADMIN")) { this.getOwnerComponent().getModel("users").dataLoaded(); } else { People.load(); }
			if (first) {
				// a page being placed closes the open dialogs: what opens over the first page waits for it
				this._firstPage = new Promise(function (ok) { this.getOwnerComponent().getRouter().attachEventOnce("routeMatched", ok); }.bind(this));
				this.getOwnerComponent().startPages();
				this.getOwnerComponent().bundleReady.then(this._startTray.bind(this));
				// Entity pages follow the user's domain grants: rebuild once they are known
				this.getOwnerComponent().getModel("templates").dataLoaded().then(function () { this._buildNavigation(""); }.bind(this));
			}
			this._inbox();
			clearInterval(this._inboxTimer);
			this._inboxTimer = setInterval(this._inbox.bind(this), 60000);
			var name = (me.user && (me.user.displayName || me.user.username)) || "";
			var initials = name.split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join("");
			if (this.byId("userAvatar")) { this.byId("userAvatar").setInitials(initials || "?"); }
			return true;
		},
		/* A page of the menu that is not the user's (an old link, somebody else's address): say so and go Home, instead of a page
		   on which every call is refused */
		_guard: function (sKey) {
			var pages = this.getOwnerComponent().getModel("view").getProperty("/pages"), T = this._signInText.bind(this),
				inMenu = function (n) { return n.key === sKey && !n.items || (n.items || []).some(inMenu); };
			if (!pages || !sKey || pages.indexOf(sKey) > -1 || !(this.getOwnerComponent().getModel("nav").getProperty("/items") || []).some(inMenu)) { return; }
			this.getOwnerComponent().getRouter().navTo("home", {}, true);
			MessageToast.show(T("nav.notYours"));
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
					if (Session.current()) {
						// signed out by the service while working: the same user goes on where they were, another one starts anew
						if (Session.username() !== r.body.user.username) { window.location.replace(window.location.pathname + window.location.search); return; }
					} else {
						// every sign-in opens on Home and its welcome, never on the last page of an earlier session (p1-trial)
						window.history.replaceState(null, "", window.location.pathname + window.location.search);
					}
					if (!that._session(r.body)) { return; }
					that._firstPage.then(function () {
						if (r.body.mustChangePassword) { that.onChangePw(true); } else if (!Tour.seen("platform")) { setTimeout(that.onTour.bind(that), 1200); }
					});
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
								if (r.status === 204) { 
									oDlg.close(); vm.setProperty("/me/mustChangePassword", false); MessageToast.show(T("signin.pw.done"));
									if (!vm.getProperty("/shell/signedIn")) {
										that._me().then(function () { return that._firstPage; }).then(function () { if (!Tour.seen("platform")) { setTimeout(that.onTour.bind(that), 1200); } });
									}
									return;
								}
								vm.setProperty("/pw/error", r.status === 401 ? T("signin.pw.wrongCurrent") : (r.body && r.body.detail) || T("signin.pw.weak"));
							});
						} }),
						endButton: later ? new Button({ text: T(bFirst ? "signin.first.later" : "signin.pw.cancel"), press: function () { oDlg.close(); } }) : undefined,
						afterClose: function () {
							oDlg.destroy(); vm.setProperty("/pw", {});
							if (bFirst && later && !Tour.seen("platform")) { setTimeout(that.onTour.bind(that), 600); }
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
	}));
});
