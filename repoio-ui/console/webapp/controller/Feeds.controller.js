sap.ui.define([
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"sap/m/Menu",
	"sap/m/MenuItem",
	"repoio/console/util/people"
], function (BaseController, MessageToast, Menu, MenuItem, people) {
	"use strict";

	var PAGE = 12,
		// Event kind → icon of its preview, and whether it is "important" (Important tab)
		KIND = { pair: "sap-icon://combine", record: "sap-icon://customer", workflow: "sap-icon://workflow-tasks" },
		IMPORTANT = { "match.merge": 1, "match.rejected": 1, "workflow.published": 1, "workflow.retired": 1 },
		DEC_STATE = { merge: "Success", distinct: "Information", released: "Information", rejected: "Error" };

	/* J13 Feeds — the awareness layer (README §2.7). A community-style stream of what changed in the user's domains:
	   record changes, match decisions, change requests, workflow versions; and the published announcements.
	   Awareness, never authority: nothing here changes master data, requests or workflows — every card opens the object
	   where the work happens, and the audit log stays the forensic record. Posts, comments, likes and mentions (ADR-0012)
	   are conversation only (POST /feeds/posts, /feeds/{target}/comments, /feeds/{target}/reactions; domain-scoped). Events come from GET /feeds/activity (the `activity`
	   read-model, permission-filtered server-side by role→domain grants); follows and saved items are per-user
	   preferences (PUT /feeds/preferences). Sample values: model/feeds.json (tools/gen-feeds.py). */
	return BaseController.extend("repoio.console.controller.Feeds", {
		onInit: function () {
			this.viewModel().setProperty("/fd", { view: "activity", tab: "latest", domain: "", q: "", type: "", shown: PAGE, cards: [], anns: [], post: { domain: "", text: "" } });
			this._threads = {}; this._drafts = {}; this._seq = 1000;
			this.router().getRoute("feeds").attachPatternMatched(this._onMatched, this);
			// The shell's notification tray opens a post or comment here (also when Feeds is already on screen)
			sap.ui.getCore().getEventBus().subscribe("repoio.feeds", "focus", function () { if (this._prefs) { this._takeFocus(); } }, this);
		},
		_onMatched: function (oEvent) {
			var that = this, C = this.getOwnerComponent(), v = (oEvent.getParameter("arguments") || {}).view;
			Promise.all([C.getModel("feeds").dataLoaded(), C.getModel("admin").dataLoaded(), this.data().dataLoaded()]).then(function () {
				var F = C.getModel("feeds");
				if (!that._prefs) {
					that._prefs = { domains: (F.getProperty("/follows/domains") || []).slice(), records: (F.getProperty("/follows/records") || []).slice(),
						saved: (F.getProperty("/saved") || []).slice(), lastVisit: F.getProperty("/lastVisit") };
				}
				that.viewModel().setProperty("/fd/view", v === "announcements" || v === "saved" ? v : "activity");
				if (v === "saved") { that.viewModel().setProperty("/fd/tab", "saved"); that.viewModel().setProperty("/fd/view", "activity"); }
				that._render(true);
				that._takeFocus();
			});
		},
		/* A target from the notification tray: {item, comment} → show the card, open its thread, scroll to it */
		_takeFocus: function () {
			var C = this.getOwnerComponent(), t = C._feedFocus, vm = this.viewModel(), that = this;
			if (!t) { return; }
			delete C._feedFocus;
			Object.assign(vm.getProperty("/fd"), { view: "activity", tab: "latest", domain: "", type: "", q: "" });
			var i = (this._F().getProperty("/events") || []).map(function (e) { return e.id; }).indexOf(t.item);
			if (i < 0) { return; }
			this._threads[t.item] = true; this._focusCmt = t.comment || "";
			this._render(true);
			if (i >= vm.getProperty("/fd/shown")) { vm.setProperty("/fd/shown", (Math.floor(i / PAGE) + 1) * PAGE); this._render(false); }
			setTimeout(function () {
				var root = that.getView().getDomRef(), el = root && (t.comment && root.querySelector("[data-cmt='" + t.comment + "']") || root.querySelector("[data-card='" + t.item + "']"));
				if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("repoioFdFlash"); setTimeout(function () { el.classList.remove("repoioFdFlash"); }, 2400); }
				that._focusCmt = "";
			}, 400);
		},

		/* ---------- helpers ---------- */
		_F: function () { return this.getOwnerComponent().getModel("feeds"); },
		_ts: function (s) { return new Date(s.replace(" ", "T")).getTime(); },
		_ago: function (s) {
			var m = Math.round((this._ts(this._F().getProperty("/now")) - this._ts(s)) / 60000);
			if (m < 60) { return this.text("feed.ago.m", [Math.max(m, 1)]); }
			if (m < 1440) { return this.text("feed.ago.h", [Math.round(m / 60)]); }
			if (m < 10080) { return this.text("feed.ago.d", [Math.round(m / 1440)]); }
			return s.slice(0, 10);
		},
		_domains: function () { return this.data().getProperty("/domains") || []; },
		_dom: function (id) { return this._domains().filter(function (d) { return d.id === id; })[0]; },
		_person: function (n) { var p = people.get(n); return p && this.lang() !== "ar" ? p.en : n; },
		_follows: function (e) { return this._prefs.domains.indexOf(e.domain) > -1 || (!!e.obj && this._prefs.records.indexOf(e.obj.id) > -1); },
		_me: function () { return this._F().getProperty("/me"); },
		_esc: function (s) { return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
		/* Plain text → FormattedText HTML: escaped first, then @mentions of people in the directory highlighted (ADR-0012:
		   text only, no markup from the author). Mentions are stored with the directory name and shown in the UI language. */
		_rich: function (s) {
			var that = this, tag = function (n) { return "<strong class=\"repoioFdMention\">@" + that._esc(that._person(n)) + "</strong>"; };
			return this._esc(s).replace(/@([^\s@،,.?؟!:]+)(\s[^\s@،,.?؟!:]+)?/g, function (m, a, b) {
				if (b && people.get(a + b)) { return tag(a + b); }
				return people.get(a) ? tag(a) + (b || "") : m;
			}).replace(/\n/g, "<br>");
		},
		/* What the user typed → stored text: "@Sara Adel" (English label) becomes "@سارة عادل" (the directory name) */
		_canon: function (s) {
			people.names().forEach(function (n) { var p = people.get(n); if (p.en) { s = s.split("@" + p.en).join("@" + n); } });
			return s;
		},
		_mentions: function (s) {
			return people.names().filter(function (n) { return s.indexOf("@" + n) > -1; }).filter(function (n, i, a) {
				return !a.some(function (m) { return m !== n && m.indexOf(n) === 0 && s.indexOf("@" + m) > -1; });
			});
		},

		/* One event or post → one card. Likes and comments live in the page session (ADR-0012: POST /feeds/{target}/…). */
		_card: function (e) {
			var that = this, T = this.text.bind(this), ar = this.lang() === "ar", d = this._dom(e.domain), repo = this.data().getProperty("/repos/" + e.repo),
				me = this._me(), likes = e.likes || [], cms = e.comments || [], post = e.type === "post", live = cms.filter(function (x) { return !x.deleted; }).length,
				o = e.obj || {}, sys = !e.actor, title = o.title || (ar ? o.title_ar : o.title_en), c = {
					id: e.id, type: e.type, actor: e.actor, sys: sys, actorText: sys ? T("feed.system") : this._person(e.actor),
					ago: this._ago(e.at), at: e.at, isNew: e.at > this._prefs.lastVisit && e.actor !== me,
					where: T("feed.in", [this.domainName(d)]) + (repo ? " · " + repo.name : ""), domain: e.domain, domIcon: d ? d.icon : "",
					hasObj: !!e.obj, objIcon: KIND[o.kind] || "", objTitle: title || "", objSub: o.sub || "", objId: o.id || "", objKind: o.kind || "",
					openText: o.kind ? T("feed.open." + o.kind) : "", saved: this._prefs.saved.indexOf(e.id) > -1, followRec: !!o.id && this._prefs.records.indexOf(o.id) > -1,
					canFollowRec: o.kind === "record", diff: false, status: "", statusState: "None", meta: "", note: e.note || "",
					isPost: post, mine: post && e.actor === me, deleted: !!e.deleted,
					liked: likes.indexOf(me) > -1, likers: likes, likesText: likes.length === 1 ? T("feed.likes1") : likes.length ? T("feed.likesN", [likes.length]) : "",
					commentsText: live === 1 ? T("feed.comments1") : live ? T("feed.commentsN", [live]) : T("feed.comment"),
					thread: !!this._threads[e.id], draft: this._drafts[e.id] || "", meInitials: (people.get(me) || {}).initials || "",
					comments: cms.map(function (x) {
						var n = (x.likes || []).length;
						return { id: x.id, item: e.id, by: x.by, byText: that._person(x.by), ago: that._ago(x.at), deleted: !!x.deleted,
							html: x.deleted ? "<em>" + that._esc(T("feed.deletedComment")) + "</em>" : that._rich(ar ? x.ar : x.en),
							liked: (x.likes || []).indexOf(me) > -1, likeText: n ? T("feed.likeN", [n]) : T("feed.like"), mine: x.by === me && !x.deleted,
							focus: that._focusCmt === x.id };
					})
				};
			if (post) {
				c.text = e.deleted ? T("feed.deletedPost") : ar ? e.ar : e.en;
				c.html = e.deleted ? "<em>" + this._esc(c.text) + "</em>" : this._rich(c.text);
				c.meta = c.hasObj ? o.id : "";
				return c;
			}
			switch (e.type.split(".")[0]) {
				case "golden":
					c.text = T("feed.e.golden", [e.field, T("feed.src." + e.source)]);
					c.diff = true; c.field = e.field; c.old = e.old || T("qa.empty"); c.new = e.new || T("qa.empty");
					c.meta = T("feed.rule", [T("mr.rule." + e.rule), e.version]) + (e.cr ? " · " + e.cr : "");
					break;
				case "request":
					c.text = T("feed.e.request", [e.cr, e.field]);
					c.status = T("feed.step." + e.step); c.statusState = e.step === "writeBack" ? "Information" : "Warning";
					c.meta = e.cr;
					break;
				case "match":
					var dec = e.type.split(".")[1];
					c.text = T("feed.e.match." + dec);
					c.status = T("md.dec." + dec); c.statusState = DEC_STATE[dec];
					c.meta = o.id + (e.prob ? " · " + T("feed.prob", [Math.round(e.prob * 100)]) : "");
					break;
				default:
					c.text = T("feed.e." + e.type, [e.version]);
					c.status = T("feed.wf." + e.type.split(".")[1]); c.statusState = e.type === "workflow.retired" ? "None" : e.type === "workflow.inReview" ? "Warning" : "Success";
					c.meta = o.id + " · " + T("feed.steps", [e.steps]) + (e.writeback ? " · " + T("feed.writeback") : "");
			}
			c.html = this._esc(c.text);
			return c;
		},

		/* Published announcements for the caller's audience (role/domain filtered by the API): active first, then recent */
		_anns: function () {
			var that = this, T = this.text.bind(this), ar = this.lang() === "ar", now = this._F().getProperty("/now").replace(" ", "T");
			return (this.getOwnerComponent().getModel("admin").getProperty("/announcements") || []).filter(function (a) {
				return a.status !== "draft" && a.from && a.from <= now;
			}).map(function (a) {
				var active = a.status === "published" && (!a.until || a.until > now);
				return { id: a.id, title: ar ? a.ar : a.en, body: ar ? a.body_ar : a.body_en, author: a.author, authorText: that._person(a.author),
					ago: that._ago(a.from.replace("T", " ")), active: active, pinned: a.pinned && active, typeText: T("an.type." + a.type),
					typeState: a.type === "maintenance" ? "Warning" : a.type === "release" ? "Success" : "Information",
					windowText: T("feed.window", [a.from.replace("T", " "), a.until ? a.until.replace("T", " ") : "—"]),
					icon: a.type === "maintenance" ? "sap-icon://wrench" : a.type === "release" ? "sap-icon://lightbulb" : "sap-icon://marketing-campaign" };
			}).sort(function (x, y) { return (y.active - x.active) || (y.pinned - x.pinned) || (x.id < y.id ? 1 : -1); });
		},

		_render: function (bReset) {
			var that = this, T = this.text.bind(this), vm = this.viewModel(), fd = vm.getProperty("/fd"), F = this._F(),
				all = F.getProperty("/events") || [], q = (fd.q || "").trim().toLowerCase(), p = this._prefs;
			if (bReset) { vm.setProperty("/fd/shown", PAGE); fd.shown = PAGE; }
			(fd.cards || []).forEach(function (c) { if (c.draft) { that._drafts[c.id] = c.draft; } else { delete that._drafts[c.id]; } });
			var list = all.filter(function (e) {
				if (fd.domain && e.domain !== fd.domain) { return false; }
				if (fd.type && e.type.split(".")[0] !== fd.type) { return false; }
				if (fd.tab === "important" && !IMPORTANT[e.type]) { return false; }
				if (fd.tab === "following" && !that._follows(e)) { return false; }
				if (fd.tab === "saved" && p.saved.indexOf(e.id) < 0) { return false; }
				return true;
			}).map(function (e) { return that._card(e); }).filter(function (c) {
				return !q || [c.text, c.objTitle, c.objId, c.actorText, c.meta, c.field || ""].join(" ").toLowerCase().indexOf(q) > -1;
			});
			var fresh = all.filter(function (e) { return e.at > p.lastVisit; }),
				cnt = function (t) { return fresh.filter(function (e) { return e.type.indexOf(t) === 0; }).length; },
				anns = this._anns(), pinned = anns.filter(function (a) { return a.pinned; })[0];
			var dom = fd.domain ? this._dom(fd.domain) : null;
			vm.setProperty("/fd", Object.assign(fd, {
				total: list.length, cards: list.slice(0, fd.shown), more: list.length > fd.shown,
				moreText: T("feed.more", [Math.min(PAGE, list.length - fd.shown)]), end: list.length > 0 && list.length <= fd.shown,
				empty: list.length === 0,
				emptyTitle: fd.tab === "saved" ? T("feed.empty.saved") : fd.tab === "following" ? T("feed.empty.following") : dom ? T("feed.empty.domain", [this.domainName(dom)]) : T("feed.empty.all"),
				emptyText: fd.tab === "saved" ? T("feed.empty.savedText") : fd.tab === "following" ? T("feed.empty.followingText") : T("feed.empty.text"),
				post: { domain: fd.domain || (fd.post && fd.post.domain) || p.domains[0] || "customers", text: (fd.post && fd.post.text) || "" },
				meInitials: (people.get(this._me()) || {}).initials || "",
				heading: fd.view === "announcements" ? T("feed.annsN", [anns.filter(function (a) { return a.active; }).length]) : dom ? this.domainName(dom) : T("feed.hero.heading"),
				sub: fd.view === "announcements" ? T("feed.anns.sub") : dom ? T("feed.hero.subDomain", [this.domainName(dom)]) : T("feed.hero.sub"),
				digest: fresh.length ? T("feed.digest", [fresh.length, cnt("match"), cnt("request"), cnt("golden")]) : T("feed.digestNone"),
				lastVisitText: T("feed.lastVisit", [p.lastVisit]),
				pinned: fd.view === "activity" && fd.tab === "latest" && !fd.domain && !q && pinned ? [pinned] : [],
				anns: anns, annsTitle: T("feed.annsN", [anns.filter(function (a) { return a.active; }).length]),
				channels: this._domains().map(function (d) {
					var n = all.filter(function (e) { return e.domain === d.id; }).length;
					return { id: d.id, text: that.domainName(d), icon: d.icon, unread: fresh.some(function (e) { return e.domain === d.id; }),
						following: p.domains.indexOf(d.id) > -1, count: String(n), selected: fd.domain === d.id };
				}),
				tabs: { latest: T("feed.tab.latest"), important: T("feed.tab.important"), following: T("feed.tab.following", [all.filter(function (e) { return that._follows(e); }).length]), saved: T("feed.tab.saved", [p.saved.length]) },
				setup: [
					{ text: T("feed.setup.domain"), done: p.domains.length > 0 },
					{ text: T("feed.setup.record"), done: p.records.length > 0 },
					{ text: T("feed.setup.save"), done: p.saved.length > 0 }
				]
			}));
			var done = vm.getProperty("/fd/setup").filter(function (s) { return s.done; }).length;
			vm.setProperty("/fd/setupText", T("feed.setup.progress", [done, 3]));
			vm.setProperty("/fd/setupRing", this._ring(done / 3));
			vm.setProperty("/fd/setupDone", done === 3);
		},
		/* Small progress ring (decorative; the "n of 3" text carries the value) */
		_ring: function (f) {
			var r = 9, c = 2 * Math.PI * r;
			return "<svg width=\"22\" height=\"22\" viewBox=\"0 0 22 22\" aria-hidden=\"true\" class=\"repoioFdRing\"><circle cx=\"11\" cy=\"11\" r=\"" + r + "\" fill=\"none\" stroke=\"var(--sapContent_ForegroundBorderColor,#d9d9d9)\" stroke-width=\"3\"/>" +
				"<circle cx=\"11\" cy=\"11\" r=\"" + r + "\" fill=\"none\" stroke=\"var(--sapPositiveElementColor,#30914c)\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-dasharray=\"" + (c * f).toFixed(1) + " " + c.toFixed(1) + "\" transform=\"rotate(-90 11 11)\"/></svg>";
		},

		/* ---------- left rail ---------- */
		onView: function (oEvent) {
			var k = oEvent.getParameter("listItem").data("key");
			this.viewModel().setProperty("/fd/view", k);
			this.viewModel().setProperty("/fd/domain", "");
			this.router().navTo("feeds", { view: k === "activity" ? undefined : k }, true);
			this._render(true);
		},
		onChannel: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("view").getProperty("id"), vm = this.viewModel();
			vm.setProperty("/fd/domain", vm.getProperty("/fd/domain") === id ? "" : id);
			vm.setProperty("/fd/view", "activity");
			this._render(true);
		},
		onAllDomains: function () { this.viewModel().setProperty("/fd/domain", ""); this._render(true); },
		onFollowDomain: function (oEvent) {
			var id = oEvent.getSource().getBindingContext("view").getProperty("id"), a = this._prefs.domains, i = a.indexOf(id), d = this._dom(id);
			if (i > -1) { a.splice(i, 1); } else { a.push(id); }
			MessageToast.show(this.text(i > -1 ? "feed.t.unfollowDomain" : "feed.t.followDomain", [this.domainName(d)]));
			this._render(false);
		},
		onAudit: function () { this.router().navTo("audit"); },
		onManageAnns: function () { this.router().navTo("announcements"); },

		/* ---------- header ---------- */
		onTab: function () { this._render(true); },
		onSearch: function () { this._render(true); },
		onType: function () { this._render(true); },
		onMarkRead: function () {
			this._prefs.lastVisit = this._F().getProperty("/now");
			MessageToast.show(this.text("feed.t.read"));
			this._render(false);
		},
		onMore: function () {
			this.viewModel().setProperty("/fd/shown", this.viewModel().getProperty("/fd/shown") + PAGE);
			this._render(false);
		},

		/* ---------- cards ---------- */
		_ctx: function (oEvent) { return oEvent.getSource().getBindingContext("view").getObject(); },
		_event: function (id) { return (this._F().getProperty("/events") || []).filter(function (e) { return e.id === id; })[0]; },
		onOpen: function (oEvent) {
			var e = this._event(this._ctx(oEvent).id);
			if (e.obj) { this.router().navTo(e.obj.route, e.obj.args); }
		},
		onSave: function (oEvent) {
			var id = this._ctx(oEvent).id, a = this._prefs.saved, i = a.indexOf(id);
			if (i > -1) { a.splice(i, 1); } else { a.push(id); }
			MessageToast.show(this.text(i > -1 ? "feed.t.unsaved" : "feed.t.saved"));
			this._render(false);
		},
		onFollowRecord: function (oEvent) { this._toggleRecord(this._ctx(oEvent)); },
		_toggleRecord: function (c) {
			var a = this._prefs.records, i = a.indexOf(c.objId);
			if (i > -1) { a.splice(i, 1); } else { a.push(c.objId); }
			MessageToast.show(this.text(i > -1 ? "feed.t.unfollowRecord" : "feed.t.followRecord", [c.objTitle]));
			this._render(false);
		},
		onDomainChip: function (oEvent) {
			this.viewModel().setProperty("/fd/domain", this._ctx(oEvent).domain);
			this._render(true);
		},
		onCardMenu: function (oEvent) {
			var that = this, c = this._ctx(oEvent), T = this.text.bind(this), d = this._dom(c.domain), following = this._prefs.domains.indexOf(c.domain) > -1,
				items = [];
			if (c.canFollowRec) { items.push(new MenuItem({ text: c.followRec ? T("feed.unfollowRecord") : T("feed.followRecord"), icon: "sap-icon://add-favorite", press: function () { that._toggleRecord(c); } })); }
			items.push(new MenuItem({ text: T(following ? "feed.unfollowDomainX" : "feed.followDomainX", [this.domainName(d)]), icon: "sap-icon://bell",
				press: function () { var a = that._prefs.domains, i = a.indexOf(c.domain); if (i > -1) { a.splice(i, 1); } else { a.push(c.domain); } that._render(false); } }));
			items.push(new MenuItem({ text: T("feed.copyLink"), icon: "sap-icon://chain-link", press: function () {
				var e = that._event(c.id), url = location.href.split("#")[0] + "#" + (e.obj ? that.router().getURL(e.obj.route, e.obj.args) : that.router().getURL("feeds", {}));
				try { navigator.clipboard.writeText(url); } catch (x) { /* clipboard blocked */ }
				MessageToast.show(T("feed.t.copied"));
			} }));
			items.push(new MenuItem({ text: T("feed.inAudit"), icon: "sap-icon://history", press: function () { that.router().navTo("audit"); } }));
			if (c.mine && !c.deleted) {
				items.push(new MenuItem({ text: T("feed.deletePost"), icon: "sap-icon://delete", startsSection: true, press: function () {
					that._event(c.id).deleted = true; MessageToast.show(T("feed.t.deleted")); that._render(false);
				} }));
			}
			if (this._menu) { this._menu.destroy(); }
			this._menu = new Menu({ items: items });
			this.getView().addDependent(this._menu);
			this._menu.openBy(oEvent.getSource());
		},
		onPerson: function (oEvent) { this.openPerson(this._ctx(oEvent).actor || this._ctx(oEvent).author, oEvent.getSource()); },

		/* ---------- discussions (ADR-0012): conversation only — nothing here changes data, requests or workflows ---------- */
		_mentionToast: function (s) {
			var that = this, m = this._mentions(s).filter(function (n) { return n !== that._me(); });
			if (m.length) { MessageToast.show(this.text("feed.t.mentioned", [m.map(function (n) { return that._person(n); }).join("، ")])); }
		},
		/* Composer: a post to one domain channel (the caller needs the feed.post permission and a grant on the domain) */
		onPost: function (oEvent) {
			var v = this._canon((oEvent.getParameter("value") || "").trim()), vm = this.viewModel(), dom = vm.getProperty("/fd/post/domain"), F = this._F();
			if (!v) { return; }
			var ev = F.getProperty("/events");
			ev.unshift({ id: "PO-" + (++this._seq), type: "post", actor: this._me(), domain: dom, repo: "", at: F.getProperty("/now"), ar: v, en: v,
				obj: null, likes: [], comments: [], followers: [] });
			vm.setProperty("/fd/post/text", "");
			MessageToast.show(this.text("feed.t.posted", [this.domainName(this._dom(dom))]));
			this._mentionToast(v);
			Object.assign(vm.getProperty("/fd"), { tab: "latest", type: "", q: "" });
			this._render(true);
		},
		_toggle: function (a) { var me = this._me(), i = a.indexOf(me); if (i > -1) { a.splice(i, 1); } else { a.push(me); } return i < 0; },
		onLike: function (oEvent) { this._toggle(this._event(this._ctx(oEvent).id).likes); this._render(false); },
		onThread: function (oEvent) {
			var id = this._ctx(oEvent).id; this._threads[id] = !this._threads[id]; this._render(false);
			if (this._threads[id]) { this._focusInput(id); }
		},
		_focusInput: function (id) {
			var root = this.getView().getDomRef();
			setTimeout(function () { var el = root && root.querySelector("[data-card='" + id + "'] .repoioFdReply textarea"); if (el) { el.focus(); } }, 150);
		},
		onComment: function (oEvent) {
			var c = this._ctx(oEvent), v = this._canon((oEvent.getParameter("value") || "").trim()), e = this._event(c.id), F = this._F();
			if (!v) { return; }
			e.comments.push({ id: "C-" + (++this._seq), by: this._me(), at: F.getProperty("/now"), ar: v, en: v, likes: [] });
			delete this._drafts[c.id]; c.draft = "";
			this._mentionToast(v);
			this._render(false);
		},
		_comment: function (x) { return this._event(x.item).comments.filter(function (m) { return m.id === x.id; })[0]; },
		onLikeComment: function (oEvent) { this._toggle(this._comment(this._ctx(oEvent)).likes); this._render(false); },
		onReply: function (oEvent) {
			var x = this._ctx(oEvent), card = (this.viewModel().getProperty("/fd/cards") || []).filter(function (c) { return c.id === x.item; })[0];
			this._drafts[x.item] = x.by === this._me() ? "" : "@" + this._person(x.by) + " ";
			if (card) { card.draft = this._drafts[x.item]; }
			this._render(false);
			this._focusInput(x.item);
		},
		/* Authors delete their own; a placeholder keeps the thread readable (admins can hide any — moderation, audited) */
		onDeleteComment: function (oEvent) { this._comment(this._ctx(oEvent)).deleted = true; MessageToast.show(this.text("feed.t.deleted")); this._render(false); }
	});
});
