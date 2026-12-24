sap.ui.define([
	"sap/ui/core/UIComponent",
	"sap/ui/model/json/JSONModel",
	"sap/ui/Device",
	"sap/ui/core/ResizeHandler",
	"repoio/console/util/live",
	"repoio/console/util/links",
	"repoio/console/util/later"
], function (UIComponent, JSONModel, Device, ResizeHandler, Live, Links, Later) {
	"use strict";

	return UIComponent.extend("repoio.console.Component", {
		metadata: {
			manifest: "json",
			interfaces: ["sap.ui.core.IAsyncContentCreation"]
		},

		/* The pages' view model leaves a list or an object alone when it is set again with the same content: setting
		   a new but equal array made its table or select re-render all its items on every visit (the lag that stayed
		   on each page). Only a value equal to the one last set, and not changed in place since, is skipped. */
		_quietModel: function (oModel) {
			var orig = oModel.setProperty, snap = {};
			var json = function (v) { try { return JSON.stringify(v); } catch (e) { return null; } };
			oModel.setProperty = function (sPath, vValue, oContext) {
				if (!oContext && vValue && typeof vValue === "object" && typeof sPath === "string" && sPath.charAt(0) === "/") {
					var s = json(vValue);
					if (s !== null && snap[sPath] === s) {
						var cur = this.getProperty(sPath);
						if (cur !== vValue && json(cur) === s) { return true; }
					}
					snap[sPath] = s;
				}
				var r = this.resolve(sPath, oContext);
				if (r && changed) { changed.push(r); } else if (!r) { full = true; }
				return orig.apply(this, arguments);
			};
			/* Every page shares this model (thousands of bindings once the pages are built), and UI5 checks every binding
			   after each change: about 3 ms per setProperty, so a page that sets 30 values lost 100 ms. A change now checks
			   only the bindings on the changed path, its parents and its children; setData, refresh and a forced update
			   still check them all. */
			var changed = [], full = false, origCheck = oModel.checkUpdate, origSetData = oModel.setData;
			oModel.setData = function () { full = true; return origSetData.apply(this, arguments); };
			oModel.checkUpdate = function (bForce, bAsync) {
				if (bAsync) { return origCheck.apply(this, arguments); }  // the timer calls back here without bAsync
				bForce = this.bForceUpdate || bForce;
				if (bForce || full || !changed.length) {
					changed = []; full = false;
					return origCheck.call(this, bForce);
				}
				if (this.sUpdateTimer) { clearTimeout(this.sUpdateTimer); this.sUpdateTimer = null; this.bForceUpdate = undefined; }
				var paths = changed;
				changed = [];
				var hit = function (bp) {
					for (var i = 0; i < paths.length; i++) {
						var p = paths[i];
						if (bp === p || bp.indexOf(p + "/") === 0 || p.indexOf(bp + "/") === 0 || bp === "/") { return true; }
					}
					return false;
				};
				this.getBindings().forEach(function (b) {
					var bp = b.getResolvedPath ? b.getResolvedPath() : null;
					if (!bp || hit(bp)) { b.checkUpdate(false); }
				});
			};
			return oModel;
		},
		init: function () {
			UIComponent.prototype.init.apply(this, arguments);
			this.setModel(new JSONModel(Device), "device");
			// Per-page UI state (filters, open tabs) and the session (/me, /shell)
			this.setModel(this._quietModel(new JSONModel({})), "view");
			// The approved prototype's pages read these models. In the product they hold what the APIs return, in the
			// prototype's shapes (util/live.js); configuration (check catalog, widgets, API catalog) comes from
			// model/config. No sample data is shipped (CLAUDE.md rule 2).
			Live.attach(this);
			// The i18n model loads asynchronously; start routing once texts are available.
			this.bundleReady = Promise.resolve(this.getModel("i18n").getResourceBundle()).then(function (oBundle) {
				this.bundle = oBundle;
				var oRouter = this.getRouter();
				// links show the page and a key, never record IDs, filters or search text (ADR-0032)
				Links.install(this.getManifestEntry("/sap.ui5/routing/routes"), oBundle.getText("links.expired"));
				oRouter.attachRouteMatched(this._pending, this);
				oRouter.attachRouteMatched(this._warmUp, this);
				return oBundle;
			}.bind(this));
		},

		/* The first page opens once somebody is signed in: a page built earlier would read, and keep, what the service
		   answers to nobody (2026-12-24: "Needs the Data steward role" shown to the administrator after sign-in) */
		startPages: function () {
			return this.bundleReady.then(function () { this.getRouter().initialize(); }.bind(this));
		},

		/* p1-trial B18: the first open of a page builds its view (XML to controls), ~100–300 ms on a fast laptop. Once
		   the first page shows, the P1 pages are built one at a time while the browser is idle, into the router's own view
		   cache, so opening them later only places them. A page opened before its turn is built as before. */
		_warmUp: function () {
			var oRouter = this.getRouter(), T = this.getManifestEntry("/sap.ui5/routing/targets") || {};
			oRouter.detachRouteMatched(this._warmUp, this);
			var queue = ["domains", "repository", "connections", "jobs", "jobRun", "table", "dataSync", "dataSyncFlow", "models",
				"goldenRecords", "goldenRecord", "users", "roles", "audit", "quarantine"].filter(function (k) { return T[k]; });
			var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 200); };
			var next = function () {
				var k = queue.shift();
				if (!k) { return; }
				idle(function () {
					oRouter.getViews().getView({ viewName: "repoio.console.view." + T[k].name, type: "XML", id: T[k].id })
						.then(next, next);
				}, { timeout: 3000 });
			};
			setTimeout(next, 2500);  // after the first page and its data
		},

		/* A page whose backend is not built yet keeps its layout and shows a strip naming the milestone (model/pages.json). */
		_pending: function (oEvent) {
			this._fitPages(oEvent.getParameter("view"));
			var sRoute = oEvent.getParameter("name"), oView = oEvent.getParameter("view"), oPages = this.getModel("pages"), vm = this.getModel("view"), B = this.bundle;
			oPages.dataLoaded().then(function () {
				var p = (oPages.getProperty("/pending") || {})[sRoute];
				vm.setProperty("/shell/pending", !p ? "" : p.text ? B.getText(p.text) :
					B.getText(B.hasText("p.pending." + p.milestone) ? "p.pending." + p.milestone : "p.pending.later", [p.milestone]) + " " + B.getText("p.pending.noSample"));
				// buttons whose backend is not built never answer as if they worked
				Later.apply(oView, (oPages.getProperty("/later") || {})[sRoute], p && B.getText("p.later", [p.milestone]));
			});
		},

		/* The prototype's pages get their data before the first render; here it arrives from the API afterwards. A
		   sap.f.DynamicPage decides once, at render time, whether its content fits (white fill, no separation between the
		   tab strip and the table card) and does not look again when the content grows. Watching the content's size keeps
		   that decision current, so a page that scrolls looks like the prototype's. */
		_fitPages: function (oView) {
			if (!oView) { return; }
			oView.findAggregatedObjects(true, function (o) { return o.isA("sap.f.DynamicPage"); }).forEach(function (oPage) {
				// a page whose content is a full-height canvas (lineage) has its own height: watching it only flips the
				// page's scrolling mode, and with it the canvas's height, back and forth
				if (oPage._repoioFit || oPage.hasStyleClass("repoioNoFit")) { return; }
				oPage._repoioFit = true;
				// a page whose content changes height when its scrolling mode does (a table that fills what is left, in a
				// split screen) would flip back and forth on some screens (2026-12-21, the quarantine list on a 1904×962
				// window): the mode is looked at again only once things settle, and a page that keeps flipping is left
				// as it is
				var flips = [], timer = null, stop = function () {
					if (oPage._repoioFitId) { ResizeHandler.deregister(oPage._repoioFitId); oPage._repoioFitId = null; }
				};
				var watch = function () {
					var oContent = oPage.getContent(), oDom = oContent && oContent.getDomRef();
					stop();
					if (oDom && typeof oPage._toggleScrollingStyles === "function") {
						oPage._repoioFitId = ResizeHandler.register(oDom, function () {
							var now = Date.now(), toggle = function () {
								flips = flips.filter(function (t) { return Date.now() - t < 3000; }).concat([Date.now()]);
								if (flips.length > 4) { stop(); return; }
								oPage._toggleScrollingStyles();
							};
							clearTimeout(timer);
							// at once as before when the page is calm; only a page already moving waits for it to settle
							if (!flips.length || now - flips[flips.length - 1] > 500) { toggle(); } else { timer = setTimeout(toggle, 150); }
						});
					}
				};
				oPage.addEventDelegate({ onAfterRendering: watch });
				if (oPage.getDomRef()) { watch(); }
			});
		},

		getContentDensityClass: function () {
			return "sapUiSizeCompact";
		}
	});
});
