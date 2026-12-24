sap.ui.define([
	"repoio/console/controller/BaseController",
	"repoio/console/util/access",
	"sap/ui/core/Fragment",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"repoio/console/util/views",
	"repoio/console/controller/UserValidity",
	"repoio/console/controller/UserImport",
	"repoio/console/controller/UserLifecycle",
	"repoio/console/controller/UserQuickView",
	"repoio/console/util/accessPreview"
], function (BaseController, A, Fragment, MessageToast, MessageBox, Views, Validity, Import, Lifecycle, QuickView, AccessPreview) {
	"use strict";

	var ME = "",
		SRC = { entra: ["Entra ID", "Information", "sap-icon://cloud"], sf: ["SuccessFactors", "Information", "sap-icon://employee"], manual: ["", "Warning", "sap-icon://edit"] };

	var pad = function (n) { return (n < 10 ? "0" : "") + n; };
	var isoDate = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
	var csvCell = function (v) { v = String(v === undefined || v === null ? "" : v); return /[",\n]/.test(v) ? "\"" + v.replace(/"/g, "\"\"") + "\"" : v; };

	/* User management (J17, ADR-0009, ADR-0026). The lists and what a directory adds are here; files in are in UserImport, the
	   cycle of a user in UserLifecycle, the quick view in UserQuickView. The API decides access; the page shows what it answers. */
	return BaseController.extend("repoio.console.controller.UserManagement", Object.assign({}, Validity, Import, Lifecycle, QuickView, {
		onInit: function () {
			// the signed-in user, never a sample name
			sap.ui.require(["repoio/console/util/directory"], function (Directory) { Directory.me().then(function (u) { ME = u; }); });
			this.viewModel().setProperty("/um", { tab: "users", local: true, unit: "", q: "", src: "all", uq: "", st: "all", roleF: "",
				u: { roles: [] }, emps: [], users: [], reviews: [], tree: [], sync: {}, c: { vs: {} }, imp: { rows: [] }, asg: { rows: [] }, bu: { items: [] },
				ud: { roles: [], access: [], history: [], conflicts: [] }, pv: { items: [] }, rv: { items: [] }, rs: {}, selNoUser: 0, selUsers: 0 });
			this.router().getRoute("users").attachPatternMatched(this._onMatched, this);
			// saved views and the reset on return (openspec/changes/saved-list-views)
			this._vw = Views.create(this, { page: "userManagement", button: "umViews", routes: ["users"], paths: ["/um/q", "/um/uq", "/um/roleF", "/um/src", "/um/st", "/um/tab"], after: function () { this._apply(); } });
		},

		_onMatched: function (oEvent) {
			this._vw.enter();
			var that = this, oM = this.getOwnerComponent().getModel("users"), sUser = oEvent.getParameter("arguments").user;
			Promise.all([oM.dataLoaded(), this.data().dataLoaded()]).then(function () {
				var pend0 = that.viewModel().getProperty("/umPending");
				// shown again with the same directory read: the page is as it was left (5,000 users rebuilt took 380 ms)
				if (that._d && that._readVersion === oM.__readVersion && !pend0 && !sUser) { return; }
				that._readVersion = oM.__readVersion;
				that._d = oM.getData();
				that._idx = A.index(that._d.org);
				that._now = new Date(that._d.now);
				var pend = that.viewModel().getProperty("/umPending");
				if (pend) { that.viewModel().setProperty("/um/unit", pend); that.viewModel().setProperty("/um/tab", "users"); that.viewModel().setProperty("/umPending", null); }
				that._refresh();
				if (sUser) { that._openUser(sUser); }
			});
		},

		/* ---------- helpers ---------- */
		_ar: function () { return this.lang() === "ar"; },
		_t: function (o) { return o ? (this._ar() ? o.ar : o.en) : ""; },
		/* A person's name in the page's language, and their manager's by e-mail (the e-mail itself for someone without an account) */
		_ename: function (e) { return this._ar() ? e.name : e.nameEn || e.name; },
		_managerText: function (e) {
			var m = e.manager && this._d.employees.filter(function (x) { return x.email.toLowerCase() === e.manager.toLowerCase(); })[0];
			return m ? this._ename(m) : e.manager;
		},
		/* By id, rebuilt when the list changes (a linear search per row made 5,000 users take seconds) */
		_emp: function (id) {
			var list = this._d.employees;
			if (this._empList !== list || this._empN !== list.length) {
				var m = {};
				list.forEach(function (e) { if (!m[e.id]) { m[e.id] = e; } });
				this._empIdx = m; this._empList = list; this._empN = list.length;
			}
			return this._empIdx[id];
		},
		_today: function () { return isoDate(this._now); },
		_ago: function (iso) {
			if (!iso) { return this.text("um.never"); }
			var m = Math.round((this._now - new Date(iso)) / 6e4);
			if (m < 60) { return this.text("um.ago.min", [Math.max(m, 1)]); }
			if (m < 1440) { return this.text("um.ago.h", [Math.round(m / 60)]); }
			return this.text("um.ago.d", [Math.round(m / 1440)]);
		},
		_unitPath: function (sTeam, bFull) {
			var that = this, t = this._idx[sTeam]; if (!t) { return ""; }
			return t.path.slice(bFull ? 1 : Math.min(2, t.path.length - 1)).map(function (k) { return that._t(that._idx[k].unit); }).join(" › ");
		},
		_roleText: function (sRole) { return this._t(A.role(this._d, sRole)); },
		_domText: function (aIds) {
			var that = this, doms = this.data().getProperty("/domains") || [];
			if (aIds.indexOf("*") > -1) { return this.text("ra.allDomains"); }
			return aIds.map(function (id) { return that.domainName(doms.filter(function (x) { return x.id === id; })[0]); }).join(" · ");
		},
		_domainsText: function (r) { return this._domText(r.domains); },
		_audit: function (sUser, en, ar, sRole) {
			this._d.history.unshift({ at: this._today() + "T" + pad(this._now.getHours()) + ":" + pad(this._now.getMinutes()) + ":00", by: ME, user: sUser || "", role: sRole || "", en: en, ar: ar });
		},
		_statusOf: function (u) { return A.status(this._d, u, this._emp(u.employee)); },
		_noAdminLeft: function () { MessageBox.error(this.text("um.v.lastAdmin")); },
		_download: function (sName, sCsv) {
			try {
				var a = document.createElement("a"), url = URL.createObjectURL(new Blob(["﻿" + sCsv], { type: "text/csv;charset=utf-8" }));
				a.href = url; a.download = sName; document.body.appendChild(a); a.click(); a.remove();
				setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
				return true;
			} catch (e) { MessageToast.show(this.text("um.t.downloadFail")); return false; }
		},

		/* Local accounts (until a directory is connected, M5): one list of users; employees, sync, default roles of org units and
		   access reviews have nothing behind them yet and are not shown */
		_mode: function () {
			var vm = this.viewModel(), local = this._d.sync.source === "local";
			vm.setProperty("/um/local", local);
			this.byId("umTabs").toggleStyleClass("repoioUmLocal", local);
			if (local) { vm.setProperty("/um/tab", "users"); }
			vm.setProperty("/um/stFilter", (local ? ["all", "active", "invited", "locked", "expired", "notYet"]
				: ["all", "active", "invited", "notFound", "disabled", "expired", "notYet", "locked", "left", "conflict"]).map(function (k) { return { key: k, text: this.text("um.st." + k) }; }, this));
		},
		_refresh: function () { this._mode(); this._syncHeader(); this._tree(); this._unit(); this._apply(); this._reviews(); },

		/* ---------- header: sync status ---------- */
		_syncHeader: function () {
			var s = this._d.sync, vm = this.viewModel(), name = s.source === "sf" ? "SuccessFactors" : "Entra ID", r = s.lastResult,
				flagged = this._d.employees.filter(function (e) { return e.flagged; }).length;
			vm.setProperty("/um/syncText", s.source === "local" ? this.text("p.um.localOnly") : this.text("um.syncStatus", [name, this._ago(s.lastSync)]));
			vm.setProperty("/um/syncState", "Success");
			vm.setProperty("/um/syncTip", this.text("um.syncTip", [r.added, r.updated, r.moved, r.flagged]));
			vm.setProperty("/um/pending", (s.pending || []).length);
			vm.setProperty("/um/flagged", flagged);
			vm.setProperty("/um/flagText", this.text("um.flag.text", [flagged, name]));
		},

		/* ---------- org tree ---------- */
		_tree: function () {
			var that = this, sel = this.viewModel().getProperty("/um/unit"), d = this._d;
			// people per unit in one pass over the directory (a filter per unit was 41 passes over 5,000 people)
			var per = {}, active = 0;
			d.employees.forEach(function (e) {
				if (e.left) { return; }
				active++;
				var t = that._idx[e.team];
				(t ? t.path : []).forEach(function (k) { per[k] = (per[k] || 0) + 1; });
			});
			var node = function (u) {
				var n = u.type === "org" ? active : (per[u.id] || 0);
				return { key: u.type === "org" ? "" : u.id, text: that._t(u), icon: A.TYPE_ICON[u.type], count: n, tip: that.text("um.type." + u.type),
					selected: (u.type === "org" ? "" : u.id) === sel, nodes: (u.units || []).slice().sort(function (a, b) { return String(that._t(a)).localeCompare(String(that._t(b)), undefined, { numeric: true }); }).map(node) };
			};
			var tree = [node(d.org)], sig = JSON.stringify(tree);
			// the same tree is left as it is: expanding it again rebuilt every node on each visit
			var oTree = this.byId("umTree"), same = sig === this._treeSig;
			this._treeSig = sig;
			if (!same) { this.viewModel().setProperty("/um/tree", tree); oTree.expandToLevel(2); }
			if (!same && sel && this._idx[sel]) {
				this._idx[sel].path.slice(1, -1).forEach(function (k) {
					var i = oTree.getItems().map(function (it) { return it.getBindingContext("view").getProperty("key"); }).indexOf(k);
					if (i > -1 && !oTree.getItems()[i].getExpanded()) { oTree.expand(i); }
				});
			}
			var teams = [];
			Object.keys(this._idx).forEach(function (k) { if (that._idx[k].unit.type === "team") { teams.push({ key: k, text: that._unitPath(k) }); } });
			this.viewModel().setProperty("/um/teams", teams.sort(function (a, b) { return a.text < b.text ? -1 : 1; }));
			this.viewModel().setProperty("/um/peopleList", d.employees.filter(function (e) { return !e.left && /@/.test(e.email); }).map(function (e) { return { key: e.email, text: that._ename(e), email: e.email }; }));
			this.viewModel().setProperty("/um/roleFilter", [{ key: "", text: this.text("um.role.all") }].concat(d.roles.map(function (r) { return { key: r.id, text: that._t(r) }; })));
		},

		onUnit: function (oEvent) {
			this.viewModel().setProperty("/um/unit", oEvent.getParameter("listItem").getBindingContext("view").getProperty("key"));
			this._unit(); this._apply();
		},

		/* Selected unit header: department and team roles are editable; a team also shows what it inherits. */
		_unit: function () {
			var that = this, vm = this.viewModel(), k = vm.getProperty("/um/unit"), d = this._d,
				u = k ? this._idx[k].unit : d.org, n = A.underUnit(d, this._idx, k).filter(function (e) { return !e.left; }).length,
				assignable = u.type === "department" || u.type === "team", roles = [];
			var chip = function (r, own, oFrom) {
				var o = A.role(d, r);
				return { id: r, text: that._t(o), icon: o.icon, own: own, tip: that._domainsText(o), fromText: oFrom ? that.text("um.unit.from", [that._t(oFrom)]) : "" };
			};
			(d.unitRoles[k] || []).forEach(function (r) { if (A.role(d, r)) { roles.push(chip(r, true)); } });
			// a team inherits its department's roles; a team directly under the organisation (local users) has none
			var depId = u.type === "team" ? this._idx[k].path.filter(function (x) { return that._idx[x] && that._idx[x].unit.type === "department"; })[0] : null;
			if (depId) {
				var dep = this._idx[depId].unit;
				(d.unitRoles[dep.id] || []).forEach(function (r) { if (A.role(d, r) && !roles.some(function (x) { return x.id === r; })) { roles.push(chip(r, false, dep)); } });
			}
			vm.setProperty("/um/u", {
				icon: A.TYPE_ICON[u.type], title: this._t(u), assignable: assignable, roles: roles,
				sub: [this.text("um.type." + u.type)].concat(k ? [this._idx[k].path.slice(1, -1).map(function (x) { return that._t(that._idx[x].unit); }).join(" › ")] : []).filter(Boolean).concat([this.text("um.unit.people", [n])]).join(" · "),
				rolesTitle: this.text(u.type === "team" ? "um.unit.rolesTeam" : "um.unit.rolesDept", [n])
			});
		},

		/* ---------- tables ---------- */
		onEmpPage: function (e) { this.viewModel().setProperty("/um/empSize", e.getParameter("pageSize")); this.viewModel().setProperty("/um/empPage", e.getParameter("page")); this._apply(); },
		onUserPage: function (e) { this.viewModel().setProperty("/um/userSize", e.getParameter("pageSize")); this.viewModel().setProperty("/um/userPage", e.getParameter("page")); this._apply(); },
		_apply: function () {
			var that = this, vm = this.viewModel(), d = this._d, um = vm.getProperty("/um"), q = (um.q || "").toLowerCase(), uq = (um.uq || "").toLowerCase();
			var under = A.underUnit(d, this._idx, um.unit), ids = under.map(function (e) { return e.id; }), inUnit = {};
			ids.forEach(function (id) { inUnit[id] = true; });
			// Both tables show one page (50 by default): the filters run over everyone, the rows are built for the page only
			var empSize = um.empSize || 50, userSize = um.userSize || 50,
				eSig = [um.unit, q, um.src].join("|"), uSig = [um.unit, uq, um.st, um.roleF].join("|");
			if (eSig !== this._eSig) { this._eSig = eSig; um.empPage = 1; }  // a new search or filter starts at the first page
			if (uSig !== this._uSig) { this._uSig = uSig; um.userPage = 1; }
			var empsAll = under.filter(function (e) {
				var hasUser = !!A.user(d, e.id);
				var match = !q || [e.id, e.name, that._ename(e), e.email, e.title_en, e.title_ar].join(" ").toLowerCase().indexOf(q) > -1;
				if (um.src === "left") { return !!e.left && match; }
				if (e.left) { return false; }
				if (um.src === "flagged" && !e.flagged) { return false; }
				if (um.src === "noUser" && hasUser) { return false; }
				if (["entra", "sf", "manual"].indexOf(um.src) > -1 && e.source !== um.src) { return false; }
				return !q || [e.id, e.name, that._ename(e), e.email, e.title_en, e.title_ar].join(" ").toLowerCase().indexOf(q) > -1;
			});
			var empPage = Math.min(um.empPage || 1, Math.max(1, Math.ceil(empsAll.length / empSize)));
			var emps = empsAll.slice((empPage - 1) * empSize, empPage * empSize).map(function (e) {
				var s = SRC[e.source], hasUser = !!A.user(d, e.id);
				return { initials: that._initials(e.nameEn || e.name), id: e.id, name: e.name, nameText: that._ename(e), email: e.email, title: that._ar() ? e.title_ar : e.title_en,
					unitText: that._unitPath(e.team), unitTip: that._unitPath(e.team, true), hasUser: hasUser, manual: e.source === "manual" && !e.left, flagged: !!e.flagged,
					sourceText: e.left ? that.text("um.st.left") : e.source === "manual" ? that.text(e.flagged ? "um.src.flaggedShort" : "um.src.manual") : s[0],
					sourceState: e.left ? "None" : e.flagged ? "Error" : s[1], sourceIcon: e.left ? A.STATUS.left[1] : e.flagged ? "sap-icon://alert" : s[2],
					sourceTip: e.left ? that.text("um.leftOn", [e.left]) : e.flagged ? that.text("um.flag.rowTip") : "" };
			});
			var usersAll = d.users.filter(function (u) {
				var e = that._emp(u.employee);
				if (!e || !inUnit[e.id]) { return false; }
				var st = A.status(d, u, e);
				if (um.st === "conflict") { if (!A.conflicts(d, that._idx, u, e).length) { return false; } } else if (um.st !== "all" && st !== um.st) { return false; }
				if (um.roleF && !A.effective(d, that._idx, u, e).some(function (x) { return x.role === um.roleF; })) { return false; }
				return !uq || [e.id, e.name, that._ename(e), u.upn].join(" ").toLowerCase().indexOf(uq) > -1;
			});
			var userPage = Math.min(um.userPage || 1, Math.max(1, Math.ceil(usersAll.length / userSize)));
			this._userIds = usersAll.map(function (u) { return u.employee; });
			var users = usersAll.slice((userPage - 1) * userSize, userPage * userSize).map(function (u) {
				var e = that._emp(u.employee), eff = A.effective(d, that._idx, u, e), st = A.status(d, u, e), sv = A.STATUS[st],
					cf = A.conflicts(d, that._idx, u, e);
				return { initials: that._initials(e.nameEn || e.name), id: e.id, name: e.name, nameText: that._ename(e), upn: u.upn,
					statusText: that.text("um.st." + st), statusState: sv[0], statusIcon: sv[1], statusTip: u.locked ? that.text("um.lockedBy", [u.lockReason || "—"]) : "",
					unitText: that._unitPath(e.team), unitTip: that._unitPath(e.team, true),
					rolesText: that.text("um.rolesCount", [eff.length, eff.filter(function (x) { return x.type === "direct"; }).length]),
					rolesTip: eff.map(function (x) { return that._roleText(x.role); }).join(", "),
					conflict: cf.length > 0, conflictTip: cf.map(function (c) { return that._t(c.rule); }).join("\n"),
					validText: u.validTo ? that.text("um.validTo", [u.validTo]) : that.text("um.noEnd"), validState: u.validTo && u.validTo < that._today() ? "Error" : "None",
					lastText: u.lastSignIn ? that._ago(u.lastSignIn) : that.text("um.never") };
			});
			this.putRows("/um/emps", emps);
			this.putRows("/um/users", users);
			vm.setProperty("/um/empPage", empPage); vm.setProperty("/um/empSize", empSize); vm.setProperty("/um/empCount", empsAll.length);
			vm.setProperty("/um/userPage", userPage); vm.setProperty("/um/userSize", userSize); vm.setProperty("/um/userCount", usersAll.length);
			vm.setProperty("/um/nEmp", under.filter(function (e) { return !e.left; }).length);
			vm.setProperty("/um/nUsers", d.users.filter(function (u) { return inUnit[u.employee]; }).length);
			vm.setProperty("/um/empTitle", this.text("um.empTitle", [this.fmt.num(empsAll.length)]));
			vm.setProperty("/um/userTitle", this.text("um.userTitle", [this.fmt.num(usersAll.length)]));
			this.byId("empTable").removeSelections(true);
			this.byId("userTable").removeSelections(true);
			vm.setProperty("/um/selNoUser", 0);
			vm.setProperty("/um/selUsers", 0);
		},

		onFilter: function () { this._apply(); },
		onTab: function () { /* selectedKey is two-way bound */ },
		onShowFlagged: function () {
			var vm = this.viewModel(); vm.setProperty("/um/tab", "employees"); vm.setProperty("/um/src", "flagged"); vm.setProperty("/um/unit", "");
			this._tree(); this._unit(); this._apply();
		},
		onEmpSelect: function () {
			var d = this._d, sel = this.byId("empTable").getSelectedItems().map(function (it) { return it.getBindingContext("view").getObject(); });
			this.viewModel().setProperty("/um/selNoUser", sel.filter(function (r) { return !A.user(d, r.id); }).length);
		},
		onUserSelect: function () { this.viewModel().setProperty("/um/selUsers", this.byId("userTable").getSelectedItems().length); },

		/* ---------- dialogs ---------- */
		_dlg: function (sId) {
			var that = this;
			if (!this._pFrag) {
				this._pFrag = Fragment.load({ id: this.getView().getId(), name: "repoio.console.fragment.UserMgmt", controller: this }).then(function (a) {
					a.forEach(function (o) { that.getView().addDependent(o); });
				});
			}
			return this._pFrag.then(function () { return that.byId(sId); });
		},
		onCloseDlg: function (oEvent) { var o = oEvent.getSource(); while (o && !o.isA("sap.m.Dialog")) { o = o.getParent(); } if (o) { o.close(); } },

		/* Warn (not block) when a change creates a separation-of-duties conflict. */
		_sodWarn: function (aEmpIds, before) {
			var that = this, d = this._d, hits = [];
			aEmpIds.forEach(function (id) {
				var u = A.user(d, id), e = that._emp(id); if (!u || !e) { return; }
				var now = A.conflicts(d, that._idx, u, e).map(function (c) { return c.rule.id; });
				if (now.some(function (r) { return (before[id] || []).indexOf(r) < 0; })) { hits.push(that._ename(e)); }
			});
			if (hits.length) { MessageBox.warning(this.text("um.sod.warn", [hits.join(", ")])); }
		},
		_sodBefore: function (aEmpIds) {
			var that = this, d = this._d, out = {};
			aEmpIds.forEach(function (id) { var u = A.user(d, id), e = that._emp(id); out[id] = u && e ? A.conflicts(d, that._idx, u, e).map(function (c) { return c.rule.id; }) : []; });
			return out;
		},

		/* ---------- sync: settings, preview, apply ---------- */
		onSyncNow: function () {
			var that = this, s = this._d.sync, items = (s.pending || []).map(function (p, i) {
				return { i: i, kind: p.kind, text: that._ar() ? p.ar : p.en, icon: { add: "sap-icon://add-employee", move: "sap-icon://journey-change", left: "sap-icon://leave-request" }[p.kind],
					state: p.kind === "left" ? "Warning" : "None", kindText: that.text("um.pv." + p.kind), on: true };
			});
			if (!items.length) {
				this.viewModel().setProperty("/um/syncing", true);
				setTimeout(function () {
					s.lastSync = that._d.now; s.lastResult = { added: 0, updated: 0, moved: 0, flagged: that._d.employees.filter(function (e) { return e.flagged; }).length };
					that.viewModel().setProperty("/um/syncing", false); that._syncHeader();
					MessageToast.show(that.text("um.t.synced", [s.source === "sf" ? "SuccessFactors" : "Entra ID"]));
				}, 700);
				return;
			}
			this.viewModel().setProperty("/um/pv", { items: items, intro: this.text("um.pv.intro", [items.length, s.source === "sf" ? "SuccessFactors" : "Entra ID"]) });
			this._dlg("umPreviewDlg").then(function (o) { o.open(); });
		},
		onPreviewApply: function (oEvent) {
			var that = this, d = this._d, s = d.sync, pick = this.viewModel().getProperty("/um/pv/items").filter(function (x) { return x.on; }).map(function (x) { return x.i; }),
				res = { added: 0, updated: 0, moved: 0, flagged: 0 }, held = [];
			s.pending.forEach(function (p, i) {
				if (pick.indexOf(i) < 0) { return; }
				if (p.kind === "add") {
					var e = p.employee;
					d.employees.push(e); res.added++;
					that._audit(e.id, "Added by directory sync", "أضافته مزامنة الدليل");
				} else if (p.kind === "move") {
					var m = that._emp(p.id); if (m) { m.team = p.to; res.moved++; that._audit(p.id, p.en, p.ar); }
				} else if (p.kind === "left") {
					var ok = A.keepsAdmin(d, that._idx, function (c) { c.employees.forEach(function (x) { if (x.id === p.id) { x.left = p.date; } }); });
					if (!ok) { held.push(p); return; }
					var l = that._emp(p.id), u = A.user(d, p.id);
					l.left = p.date;
					if (u) { var gone = u.direct.slice(); u.direct = []; u.until = {}; that._audit(p.id, "Left the organization on " + p.date + " — sign-in blocked; direct roles removed: " + (gone.join(", ") || "none"), "غادر المؤسسة في " + p.date + " — الدخول ممنوع؛ إزالة الأدوار المباشرة"); }
					res.updated++;
				}
			});
			s.pending = s.pending.filter(function (p, i) { return pick.indexOf(i) < 0 || held.indexOf(p) > -1; });
			s.lastSync = d.now; res.flagged = d.employees.filter(function (e) { return e.flagged; }).length; s.lastResult = res;
			d.history.unshift({ at: d.now, by: "sync", user: "", role: "", en: "Directory sync applied: " + res.added + " added, " + res.moved + " moved, " + res.updated + " left", ar: "تطبيق مزامنة الدليل" });
			this.onCloseDlg(oEvent);
			this._refresh();
			if (held.length) { MessageBox.warning(this.text("um.pv.held")); } else { MessageToast.show(this.text("um.t.applied", [pick.length])); }
		},

		onSyncSettings: function () {
			var that = this, s = this._d.sync;
			this.viewModel().setProperty("/um/sync", { source: s.source, schedule: s.schedule, secretRef: s.secretRef, teamFrom: s.teamFrom || "attribute",
				groups: (s.groups || []).map(function (g) { return { group: g.group, team: g.team }; }) });
			this._syncRows();
			this._dlg("umSyncDlg").then(function (o) { o.open(); });
		},
		_syncRows: function () {
			var that = this, vm = this.viewModel(), src = vm.getProperty("/um/sync/source"), s = this._d.sync, groups = src === "entra" && vm.getProperty("/um/sync/teamFrom") === "groups";
			vm.setProperty("/um/sync/endpointText", s.endpoint[src]);
			vm.setProperty("/um/sync/sourceNote", this.text("um.sync.note." + src));
			vm.setProperty("/um/sync/isEntra", src === "entra");
			vm.setProperty("/um/sync/useGroups", groups);
			vm.setProperty("/um/sync/attrTitle", this.text("um.sync.attr", [src === "sf" ? "SuccessFactors" : "Entra ID"]));
			vm.setProperty("/um/sync/rows", s.mapping.filter(function (m) { return !(groups && m.field === "team"); }).map(function (m) { return { field: m.field, fieldText: that.text("um.sync.f." + m.field), attr: m[src] }; }));
		},
		onSyncSource: function () { this._syncRows(); },
		onAddGroup: function () { var vm = this.viewModel(); vm.setProperty("/um/sync/groups", vm.getProperty("/um/sync/groups").concat([{ group: "", team: "" }])); },
		onRemoveGroup: function (oEvent) {
			var vm = this.viewModel(), o = oEvent.getSource().getBindingContext("view").getObject();
			vm.setProperty("/um/sync/groups", vm.getProperty("/um/sync/groups").filter(function (g) { return g !== o; }));
		},
		onSyncSave: function (oEvent) {
			var vm = this.viewModel(), s = this._d.sync, o = vm.getProperty("/um/sync"), changed = o.source !== s.source,
				groups = o.groups.filter(function (g) { return g.group && g.team; });
			if (o.source === "entra" && o.teamFrom === "groups" && !groups.length) { MessageBox.error(this.text("um.sync.noGroups")); return; }
			o.rows.forEach(function (r) { s.mapping.filter(function (m) { return m.field === r.field; })[0][o.source] = r.attr; });
			s.source = o.source; s.schedule = o.schedule; s.teamFrom = o.teamFrom; s.groups = groups;
			this._audit("", "Directory sync settings changed (source " + o.source + ", teams from " + (o.source === "entra" ? o.teamFrom : "attribute") + ", every " + o.schedule + ")", "تغيير إعدادات مزامنة الدليل");
			this.onCloseDlg(oEvent);
			this._syncHeader();
			MessageToast.show(this.text(changed ? "um.t.sourceChanged" : "um.t.saved"));
		},

		/* ---------- duplicate: manual record vs directory record ---------- */
		onResolve: function (oEvent) {
			var that = this, m = this._emp(oEvent.getSource().getBindingContext("view").getProperty("id")), s = this._emp(m.match), u = A.user(this._d, m.id), su = s ? A.user(this._d, s.id) : null;
			var card = function (e, bUser) {
				return { id: e.id, nameText: that._ename(e), email: e.email, unit: that._unitPath(e.team, true), source: e.source === "manual" ? that.text("um.src.manual") : SRC[e.source][0],
					userText: bUser ? that.text("um.rs.hasUser", [(bUser.direct || []).length]) : that.text("um.rs.noUser") };
			};
			this.viewModel().setProperty("/um/rs", { manual: card(m, u), dir: s ? card(s, su) : null, note: this.text(u ? "um.rs.noteUser" : "um.rs.note") });
			this._rs = m.id;
			this._dlg("umResolveDlg").then(function (o) { o.open(); });
		},
		onResolveKeep: function (oEvent) {
			var d = this._d, m = this._emp(this._rs), s = this._emp(m.match), u = A.user(d, m.id), su = A.user(d, s.id);
			if (u && !su) { u.employee = s.id; u.upn = s.email; u.link = "linked"; this._d.users.__n = -1; }
			else if (u && su) { u.direct.forEach(function (r) { if (su.direct.indexOf(r) < 0) { su.direct.push(r); } }); d.users = d.users.filter(function (x) { return x !== u; }); }
			d.employees = d.employees.filter(function (e) { return e.id !== m.id; });
			this._audit(s.id, "Duplicate resolved: manual record " + m.id + " retired; user and direct roles moved to " + s.id, "حل التكرار: إلغاء السجل اليدوي " + m.id + " ونقل المستخدم والأدوار إلى " + s.id);
			this.onCloseDlg(oEvent);
			this._refresh();
			MessageToast.show(this.text("um.t.resolved"));
		},

		/* ---------- step 2: employee → business user ---------- */
		onMaintainUser: function () {
			var that = this, d = this._d, items = this.byId("empTable").getSelectedItems().map(function (it) { return it.getBindingContext("view").getObject(); })
				.filter(function (r) { return !A.user(d, r.id); }).map(function (r) {
					var e = that._emp(r.id), l = e.source === "manual" ? "notFound" : "active";
					return { initials: that._initials(e.nameEn || e.name), id: e.id, name: e.name, nameText: that._ename(e), email: e.email, link: l === "active" ? "linked" : l, linkText: that.text("um.st." + l), linkState: A.STATUS[l][0], linkIcon: A.STATUS[l][1] };
				});
			this.viewModel().setProperty("/um/bu", { items: items, from: this._today(), to: "", intro: this.text("um.bu.intro", [items.length]), btnText: this.text("um.bu.btn", [items.length]) });
			this._dlg("umBuDlg").then(function (o) { o.open(); });
		},
		onMaintainUserSave: function (oEvent) {
			var that = this, b = this.viewModel().getProperty("/um/bu");
			if (b.to && b.to < b.from) { MessageBox.error(this.text("um.v.dates")); return; }
			b.items.forEach(function (it) {
				that._d.users.push({ employee: it.id, upn: it.email, link: it.link, validFrom: b.from, validTo: b.to || "", lastSignIn: "", direct: [], until: {} });
				that._audit(it.id, "Business user created (valid from " + b.from + ")", "إنشاء مستخدم (صالح من " + b.from + ")");
			});
			this.onCloseDlg(oEvent);
			this._refresh();
			MessageToast.show(this.text("um.t.usersCreated", [b.items.length]));
		},

		/* ---------- users: export ---------- */
		onExport: function () {
			var that = this, d = this._d, ids = (this._userIds || []).slice(),  // every user the filters keep, not only the page
				lines = [["employee_id", "name_en", "user_name", "status", "department", "team", "role_id", "role_name", "assigned_through", "until"].join(",")];
			ids.forEach(function (id) {
				var u = A.user(d, id), e = that._emp(id), pl = A.placement(that._idx, e.team), st = A.status(d, u, e), eff = A.effective(d, that._idx, u, e);
				(eff.length ? eff : [null]).forEach(function (x) {
					var r = x ? A.role(d, x.role) : null;
					lines.push([e.id, e.nameEn || e.name, u.upn, st, pl.department ? pl.department.en : "", pl.team ? pl.team.en : "",
						r ? r.id : "", r ? r.en : "", x ? (x.type === "direct" ? "direct" : x.type + ": " + x.unit.en) : "", x && x.until ? x.until : ""].map(csvCell).join(","));
				});
			});
			if (this._download("repoio-users-and-roles-" + this._today() + ".csv", lines.join("\n") + "\n")) {
				this._audit("", "Exported users and role assignments (" + ids.length + " users)", "تصدير المستخدمين والأدوار (" + ids.length + " مستخدم)");
				MessageToast.show(this.text("um.t.exported", [ids.length]));
			}
		},

		/* Two letters for a person's avatar (the name is shown next to it once) */
		_initials: function (n) {
			return String(n || "").split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join("") || "?";
		},

		/* ---------- org unit default roles (departments and teams; sensitive roles are user-only, template authoring
		   may also go on a team) ---------- */
		onUnitAddRole: function () {
			var that = this, k = this.viewModel().getProperty("/um/unit"), have = this._d.unitRoles[k] || [];
			var ut = this._idx[k].unit.type, d0 = this._d;
			A.pickRoles(this, this._d.roles.filter(function (r) { return A.fitsUnit(d0, r, ut) && have.indexOf(r.id) < 0; }), this.text("um.unit.addRoleTo", [this._t(this._idx[k].unit)]), function (aIds) {
				var ids = A.underUnit(that._d, that._idx, k).map(function (e) { return e.id; }), before = that._sodBefore(ids);
				that._d.unitRoles[k] = have.concat(aIds);
				aIds.forEach(function (id) { that._audit("", "Role " + A.role(that._d, id).en + " assigned to " + that._idx[k].unit.en, "إسناد دور " + A.role(that._d, id).ar + " إلى " + that._idx[k].unit.ar, id); });
				that._unit(); that._apply();
				MessageToast.show(that.text("um.t.unitRoles", [ids.length]));
				that._sodWarn(ids, before);
			});
		},
		onUnitRemoveRole: function (oEvent) {
			var that = this, r = oEvent.getSource().getBindingContext("view").getObject(), k = this.viewModel().getProperty("/um/unit"),
				n = A.underUnit(this._d, this._idx, k).length;
			if (!A.keepsAdmin(this._d, this._idx, function (c) { c.unitRoles[k] = (c.unitRoles[k] || []).filter(function (x) { return x !== r.id; }); })) { this._noAdminLeft(); return; }
			MessageBox.confirm(this.text("um.unit.removeConfirm", [r.text, n]), { onClose: function (a) {
				if (a !== MessageBox.Action.OK) { return; }
				that._d.unitRoles[k] = (that._d.unitRoles[k] || []).filter(function (x) { return x !== r.id; });
				that._audit("", "Role " + A.role(that._d, r.id).en + " removed from " + that._idx[k].unit.en, "إزالة دور " + A.role(that._d, r.id).ar + " من " + that._idx[k].unit.ar, r.id);
				that._unit(); that._apply();
			} });
		},

		/* ---------- access reviews (periodic certification of direct roles by each person's manager) ---------- */
		_reviews: function () {
			var that = this, today = this._today();
			this.viewModel().setProperty("/um/reviews", (this._d.reviews || []).map(function (r) {
				var items = r.items.filter(function (i) { return i.role; }), done = items.filter(function (i) { return i.decision; }).length,
					overdue = r.status === "open" && r.due < today;
				return { id: r.id, text: that._t(r), period: r.start + " – " + r.due, total: items.length, done: done, pct: items.length ? Math.round(done * 100 / items.length) : 100,
					progress: that.text("um.rv.progress", [done, items.length]), statusText: that.text(overdue ? "um.rv.overdue" : "um.rv." + r.status),
					statusState: overdue ? "Error" : r.status === "open" ? "Information" : "Success",
					removed: items.filter(function (i) { return i.decision === "remove"; }).length };
			}));
			var open = (this._d.reviews || []).filter(function (r) { return r.status === "open"; }).length;
			this.viewModel().setProperty("/um/nReviews", open);
		},
		onStartReview: function () {
			var that = this, d = this._d;
			if (d.reviews.some(function (r) { return r.status === "open"; })) { MessageBox.information(this.text("um.rv.oneOpen")); return; }
			var due = new Date(this._now.getTime() + 14 * 864e5), items = [];
			d.users.forEach(function (u) {
				var e = that._emp(u.employee); if (!e || A.status(d, u, e) === "left") { return; }
				u.direct.forEach(function (r) { items.push({ user: e.id, role: r, reviewer: e.manager && e.manager !== e.name ? e.manager : ME, decision: "", at: "" }); });
			});
			var n = d.reviews.length + 1, id = "AR-" + this._today().slice(0, 4) + "-" + n;
			d.reviews.unshift({ id: id, en: "Access review " + this._today(), ar: "مراجعة الصلاحيات " + this._today(), start: this._today(), due: isoDate(due), status: "open", items: items });
			this._audit("", "Access review started: " + items.length + " direct role assignments", "بدء مراجعة الصلاحيات: " + items.length + " إسناد مباشر");
			this._reviews();
			this._openReview(id);
		},
		onOpenReview: function (oEvent) { this._openReview(oEvent.getSource().getBindingContext("view").getProperty("id")); },
		_openReview: function (sId) {
			this._rvId = sId; this._fillReview();
			this._dlg("umReviewDlg").then(function (o) { if (!o.isOpen()) { o.open(); } });
		},
		_fillReview: function () {
			var that = this, d = this._d, r = d.reviews.filter(function (x) { return x.id === that._rvId; })[0], items = r.items.filter(function (i) { return i.role && A.role(d, i.role); });
			this.viewModel().setProperty("/um/rv", { title: this._t(r), open: r.status === "open", period: r.start + " – " + r.due,
				progress: this.text("um.rv.progress", [items.filter(function (i) { return i.decision; }).length, items.length]),
				canClose: r.status === "open" && items.every(function (i) { return i.decision; }),
				items: items.map(function (i) {
					var e = that._emp(i.user);
					return { initials: that._initials(e ? e.nameEn || e.name : i.user), key: i.user + "|" + i.role, name: e ? e.name : i.user, nameText: e ? that._ename(e) : i.user, role: that._roleText(i.role), reviewer: i.reviewer,
						decision: i.decision, decisionText: i.decision ? that.text("um.rv.d." + i.decision) + (i.at ? " · " + i.at : "") : "",
						decisionState: i.decision === "remove" ? "Error" : "Success", pending: !i.decision && r.status === "open" };
				}) });
		},
		_rvItem: function (oEvent) {
			var k = oEvent.getSource().getBindingContext("view").getProperty("key").split("|"), that = this,
				r = this._d.reviews.filter(function (x) { return x.id === that._rvId; })[0];
			return r.items.filter(function (i) { return i.user === k[0] && i.role === k[1]; })[0];
		},
		onReviewKeep: function (oEvent) {
			var i = this._rvItem(oEvent); i.decision = "keep"; i.at = this._today();
			this._audit(i.user, "Access review: kept " + A.role(this._d, i.role).en, "مراجعة الصلاحيات: إبقاء " + A.role(this._d, i.role).ar, i.role);
			this._fillReview(); this._reviews();
		},
		onReviewRemove: function (oEvent) {
			var that = this, i = this._rvItem(oEvent), d = this._d;
			if (!A.keepsAdmin(d, this._idx, function (c) { c.users.forEach(function (x) { if (x.employee === i.user) { x.direct = x.direct.filter(function (y) { return y !== i.role; }); } }); })) { this._noAdminLeft(); return; }
			var u = A.user(d, i.user); if (u) { u.direct = u.direct.filter(function (y) { return y !== i.role; }); if (u.until) { delete u.until[i.role]; } }
			i.decision = "remove"; i.at = this._today();
			this._audit(i.user, "Access review: removed " + A.role(d, i.role).en, "مراجعة الصلاحيات: إزالة " + A.role(d, i.role).ar, i.role);
			this._fillReview(); this._reviews(); this._apply();
			MessageToast.show(that.text("um.t.rvRemoved"));
		},
		onCloseReview: function () {
			var that = this, r = this._d.reviews.filter(function (x) { return x.id === that._rvId; })[0];
			r.status = "closed";
			this._audit("", "Access review closed: " + r.id, "إغلاق مراجعة الصلاحيات: " + r.id);
			this._fillReview(); this._reviews();
			MessageToast.show(this.text("um.t.rvClosed"));
		},

		onPreviewUser: function () {
			var d = this._d, u = A.user(d, this._ud), e = this._emp(this._ud), active = ["active", "invited"].indexOf(A.status(d, u, e)) > -1, doms = {};
			A.access(d, this._idx, u, e).forEach(function (a) { Object.keys(a.domains).forEach(function (k) { doms[k] = 1; }); });
			AccessPreview.open(this, this.text("ra.pv.titleUser", [this._ename(e)]), active ? A.effective(d, this._idx, u, e).map(function (x) { return x.role; }) : [],
				active ? this._domText(Object.keys(doms)) : this.text("um.ud.blocked"));
		},
		onUserAudit: function () {
			var o = this.byId("umUserDlg"); this._noBack = true; if (o) { o.close(); }
			this.router().navTo("audit", { query: { object: (A.user(this._d, this._ud) || {}).upn } });
		},
		onRoleLink: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("view").getProperty("id"), o = this.byId("umUserDlg");
			if (o && o.isOpen()) { this._noBack = true; o.close(); }
			this.router().navTo("roles", { role: id });
		}
	}));
});
