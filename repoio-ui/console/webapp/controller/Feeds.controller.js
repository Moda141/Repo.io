sap.ui.define([
	"sap/ui/core/Element",
	"repoio/console/controller/BaseController",
	"sap/m/MessageToast",
	"sap/m/MessageBox",
	"sap/m/Menu",
	"sap/m/MenuItem",
	"repoio/console/util/api",
	"repoio/console/util/feedApi",
	"repoio/console/util/feedCards",
	"repoio/console/util/liveFormat",
	"repoio/console/util/live",
	"repoio/console/util/session",
	"repoio/console/util/mentionPicker"
], function (Element, BaseController, MessageToast, MessageBox, Menu, MenuItem, http, Api, Cards, F, Live, Session, MentionPicker) {
	"use strict";

	/* J13 Feeds — the awareness layer (ARCHITECTURE.md §2.7, ADR-0012): what happened in the reader's domains, posts and their
	   discussions, and the announcements. Awareness, never authority: every card opens the page where the work is done. The
	   service filters and pages the stream; this page keeps the items it was given and shows them. */
	return BaseController.extend("repoio.console.controller.Feeds", {
		onInit: function () {
			this.viewModel().setProperty("/fd", { view: "activity", tab: "latest", domain: "", q: "", type: "", cards: [], anns: [], pinned: [], channels: [], tabs: {}, setup: [], post: { domain: "", text: "" } });
			this._items = []; this._changes = []; this._anns = []; this._open = {}; this._drafts = {}; this._names = {}; this._unread = [];
			this._pref = { domains: [], records: [], saved: [], lastVisit: null };
			this.router().getRoute("feeds").attachPatternMatched(this._onMatched, this);
			MentionPicker.attach(this.getView(), { ar: function () { return this.lang() === "ar"; }.bind(this) });
			// a mentioned name opens the person's quick view, like every other name
			this.getView().attachBrowserEvent("click", function (e) {
				var el = e.target.closest && e.target.closest(".repoioFdMention"), o = el && Element.closestTo(el);
				if (o) { this.openPerson(el.textContent.replace(/^@/, ""), o, { at: el }); }
			}, this);
			// The shell's notification tray opens an item here (also when Feeds is already on screen)
			sap.ui.getCore().getEventBus().subscribe("repoio.feeds", "focus", function () { if (this._me) { this._takeFocus(); } }, this);
		},
		_onMatched: function (oEvent) {
			var that = this, v = (oEvent.getParameter("arguments") || {}).view, vm = this.viewModel();
			Promise.all([Session.ready(), this.data().dataLoaded(), this.getOwnerComponent().bundleReady, this.getOwnerComponent().getModel("rules").dataLoaded()]).then(function (r) {
				var u = r[0].user, roles = r[0].roles || [];
				that._me = u.username;
				vm.setProperty("/fd/meInitials", F.initials(u.displayName || u.username));
				vm.setProperty("/fd/admin", roles.indexOf("ADMIN") > -1);
				vm.setProperty("/fd/canWrite", roles.indexOf("ADMIN") > -1 || roles.indexOf("STEWARD") > -1);
				vm.setProperty("/fd/view", v === "announcements" ? v : "activity");
				if (v === "saved") { vm.setProperty("/fd/tab", "saved"); }
				Api.current().then(function (l) { that._anns = l; that._render(); }, function () { /* the stream still shows */ });
				if (!that._takeFocus()) { that._load(); }
			});
		},
		/* An item from the tray: it alone, with its thread open, until "show all" */
		_takeFocus: function () {
			var C = this.getOwnerComponent(), key = C._feedFocus;
			if (!key) { return false; }
			delete C._feedFocus;
			this._open[key] = true;
			Object.assign(this.viewModel().getProperty("/fd"), { view: "activity", tab: "latest", domain: "", type: "", q: "", one: key });
			this._load();
			return true;
		},
		onShowAll: function () { this.viewModel().setProperty("/fd/one", ""); this._load(); },

		/* ---------- reading ---------- */
		/* The first page for the filters, or the next one; an answer for older filters is dropped */
		_load: function (more) {
			var that = this, vm = this.viewModel(), fd = vm.getProperty("/fd"), last = more && this._items[this._items.length - 1], turn = this._turn = (this._turn || 0) + 1,
				q = { domain: this._single(fd.domain), type: fd.type, q: (fd.q || "").trim(), only: fd.tab === "latest" ? "" : fd.tab, item: fd.one || "" };
			if (last) { q.before = last.at; q.beforeKey = last.key; }
			// changes of followed golden records join the first page of Following; they come from the lake, so they never hold the rest up
			if (!last) {
				this._changes = [];
				if (fd.tab === "following" && !q.type && !q.q && !q.item) {
					Api.records().then(function (l) {
						if (that._turn === turn || that._changesTurn === turn) { that._changes = l.filter(function (x) { return !q.domain || x.domain === q.domain; }); that._render(); }
					}, function (e) { MessageToast.show((e && e.detail) || that.text("p.rf.failed")); });
					this._changesTurn = turn;
				}
			}
			vm.setProperty("/fd/busy", true);
			return Api.page(q).then(function (r) {
				if (that._turn !== turn) { return; }
				that._items = (last ? that._items : []).concat(r.items);
				that._pref = r.preference; that._unread = r.unread; that._more = r.more;
				r.people.forEach(function (p) { that._names[p.username] = p.displayName || p.username; });
				vm.setProperty("/fd/busy", false);
				that._render();
			}, function (e) { if (that._turn === turn) { vm.setProperty("/fd/busy", false); that._failed(e); } });
		},
		_failed: function (e) { MessageBox.error((e && e.detail) || this.text("p.rf.failed")); },
		_single: function (d) { return String(d || "").replace(/s$/, ""); },
		_domain: function (key) {
			var d = (this.data().getProperty("/domains") || []).filter(function (x) { return x.id === key + "s"; })[0];
			return d ? { text: this.domainName(d), icon: d.icon } : null;
		},
		/* An attribute's name in the reader's language, from the record's repository */
		_field: function (record, name) {
			var col = F.snake(name), c = (this.getOwnerComponent().getModel("rules").getProperty("/repoColumns/" + Live.repoOfRecord(record)) || []).filter(function (x) { return x.col === col; })[0];
			return c ? (this.lang() === "ar" ? c.ar || c.en : c.en || c.ar) : name;
		},
		/* The items and the record changes in one order. While older items are still to be read, changes older than the last
		   one shown wait for them */
		_cards: function (c) {
			var last = this._more && this._items.length ? new Date(this._items[this._items.length - 1].at) : 0;
			return this._items.map(function (x) { return { at: new Date(x.at), card: Cards.card(c, x) }; })
				.concat(this._changes.filter(function (x) { return new Date(x.at) >= last; }).map(function (x) { return { at: new Date(x.at), card: Cards.change(c, x) }; }))
				.sort(function (a, b) { return b.at - a.at; }).map(function (x) { return x.card; });
		},
		_context: function () {
			var vm = this.viewModel();
			return { T: this.text.bind(this), ar: this.lang() === "ar", me: this._me, admin: vm.getProperty("/fd/admin"), pref: this._pref, open: this._open, drafts: this._drafts, names: this._names, domain: this._domain.bind(this), field: this._field.bind(this) };
		},
		_render: function () {
			var that = this, T = this.text.bind(this), vm = this.viewModel(), fd = vm.getProperty("/fd"), p = this._pref, c = this._context(),
				anns = this._anns.map(function (a) { return Cards.announcement(c, a); }), live = anns.filter(function (a) { return a.active; }).length, dom = fd.domain && this._domain(this._single(fd.domain)),
				sum = function (t) { return that._unread.filter(function (u) { return !t || u.type === t; }).reduce(function (n, u) { return n + u.count; }, 0); };
			var cards;
			// what is being typed stays when the cards are drawn again
			(fd.cards || []).forEach(function (x) { if (x.draft) { that._drafts[x.id] = x.draft; } else { delete that._drafts[x.id]; } });
			cards = this._cards(c);
			vm.setProperty("/fd", Object.assign(fd, {
				cards: cards, more: !!this._more, end: cards.length > 0 && !this._more && !fd.one, empty: !cards.length,
				emptyTitle: fd.tab === "saved" ? T("feed.empty.saved") : fd.tab === "following" ? T("feed.empty.following") : fd.q || fd.type || fd.tab === "important" || fd.one ? T("feed.empty.filter") : dom ? T("feed.empty.domain", [dom.text]) : T("feed.empty.all"),
				emptyText: fd.tab === "saved" ? T("feed.empty.savedText") : fd.tab === "following" ? T("feed.empty.followingText") : T("feed.empty.text"),
				post: { domain: fd.domain || (fd.post && fd.post.domain) || (p.domains[0] || "customer") + "s", text: (fd.post && fd.post.text) || "" },
				heading: fd.view === "announcements" ? T("feed.annsN", [live]) : dom ? dom.text : T("feed.hero.heading"),
				sub: fd.view === "announcements" ? T("feed.anns.sub") : dom ? T("feed.hero.subDomain", [dom.text]) : T("feed.hero.sub"),
				digest: !p.lastVisit ? T("feed.digestFirst") : sum() ? T("feed.digest", [sum(), sum("request"), sum("match"), sum("post")]) : T("feed.digestNone"),
				lastVisitText: p.lastVisit ? T("feed.lastVisit", [Api.local(p.lastVisit).replace("T", " ")]) : "",
				pinned: fd.tab === "latest" && !fd.domain && !fd.q && !fd.one ? anns.filter(function (a) { return a.pinned; }).slice(0, 1) : [], anns: anns,
				channels: (this.data().getProperty("/domains") || []).map(function (d) {
					var key = that._single(d.id), n = that._unread.filter(function (u) { return u.domain === key; }).reduce(function (k, u) { return k + u.count; }, 0);
					return { id: d.id, text: that.domainName(d), icon: d.icon, unread: n > 0, count: n ? T("feed.newN", [n]) : "", following: p.domains.indexOf(key) > -1, selected: fd.domain === d.id };
				}),
				tabs: { latest: T("feed.tab.latest"), important: T("feed.tab.important"), following: T("feed.tab.following"), saved: T("feed.tab.saved", [p.saved.length]) },
				setup: [["domain", p.domains], ["record", p.records], ["save", p.saved]].map(function (s) { return { text: T("feed.setup." + s[0]), done: s[1].length > 0 }; })
			}));
			var done = fd.setup.filter(function (s) { return s.done; }).length;
			vm.setProperty("/fd/setupText", T("feed.setup.progress", [done, 3]));
			vm.setProperty("/fd/setupRing", this._ring(done / 3));
		},
		/* Small progress ring (decorative; the "n of 3" text carries the value) */
		_ring: function (f) {
			var c = 2 * Math.PI * 9, ring = function (col, rest) { return "<circle cx=\"11\" cy=\"11\" r=\"9\" fill=\"none\" stroke=\"" + col + "\" stroke-width=\"3\"" + rest + "/>"; };
			return "<svg width=\"22\" height=\"22\" viewBox=\"0 0 22 22\" aria-hidden=\"true\" class=\"repoioFdRing\">" + ring("var(--sapContent_ForegroundBorderColor,#d9d9d9)", "") +
				ring("var(--sapPositiveElementColor,#30914c)", " stroke-linecap=\"round\" stroke-dasharray=\"" + (c * f).toFixed(1) + " " + c.toFixed(1) + "\" transform=\"rotate(-90 11 11)\"") + "</svg>";
		},

		/* ---------- left rail and header ---------- */
		onView: function (oEvent) {
			var k = oEvent.getParameter("listItem").data("key");
			Object.assign(this.viewModel().getProperty("/fd"), { view: k, domain: "", one: "" });
			this.router().navTo("feeds", { view: k === "activity" ? undefined : k }, true);
		},
		_filter: function (o) { Object.assign(this.viewModel().getProperty("/fd"), { view: "activity", one: "" }, o); this._load(); },
		onChannel: function (oEvent) { var id = this._ctx(oEvent).id; this._filter({ domain: this.viewModel().getProperty("/fd/domain") === id ? "" : id }); },
		onAllDomains: function () { this._filter({ domain: "" }); },
		onPersonOf: function (oEvent) { this.openPerson(this._ctx(oEvent).person, oEvent.getSource()); },
		onDomainChip: function (oEvent) { this._filter({ domain: this._ctx(oEvent).domain + "s" }); },
		onTab: function () { this._filter({}); },
		onSearch: function () { this._filter({}); },
		onType: function () { this._filter({}); },
		onMore: function () { this._load(true); },
		onAudit: function () { this.router().navTo("audit"); },
		onManageAnns: function () { this.router().navTo("announcements"); },
		onMarkRead: function () {
			var that = this;
			Api.visited().then(function () { MessageToast.show(that.text("feed.t.read")); return that._load(); }, this._failed.bind(this));
		},

		/* ---------- what a person follows and saves ---------- */
		_toggle: function (list, value, on, off, args) {
			var that = this, a = this._pref[list], i = a.indexOf(value), before = a.slice();
			if (i > -1) { a.splice(i, 1); } else { a.push(value); }
			this._render();
			Api.prefer(this._pref).then(function () { MessageToast.show(that.text(i > -1 ? off : on, args)); }, function (e) { that._pref[list] = before; that._render(); that._failed(e); });
		},
		onFollowDomain: function (oEvent) { var d = this._ctx(oEvent); this._toggle("domains", this._single(d.id), "feed.t.followDomain", "feed.t.unfollowDomain", [d.text]); },
		onSave: function (oEvent) { this._toggle("saved", this._ctx(oEvent).id, "feed.t.saved", "feed.t.unsaved"); },
		onFollowRecord: function (oEvent) { this._followRecord(this._ctx(oEvent)); },
		_followRecord: function (c) { this._toggle("records", c.record, "feed.t.followRecord", "feed.t.unfollowRecord", [c.record]); },

		/* ---------- cards ---------- */
		_ctx: function (oEvent) { return oEvent.getSource().getBindingContext("view").getObject(); },
		_item: function (key) { return this._items.filter(function (x) { return x.key === key; })[0]; },
		onOpen: function (oEvent) {
			var c = this._ctx(oEvent), t = c.plain ? { route: "goldenRecord", args: { repo: Live.repoOfRecord(c.record), id: c.record } } : Cards.target(this._item(c.id));
			if (t) { this.router().navTo(t.route, t.args); }
		},
		onCardMenu: function (oEvent) {
			var that = this, c = this._ctx(oEvent), T = this.text.bind(this), d = this._domain(c.domain), items = [], admin = this.viewModel().getProperty("/fd/admin");
			if (c.canFollowRec) { items.push(new MenuItem({ text: T(c.followRec ? "feed.unfollowRecord" : "feed.followRecord"), icon: "sap-icon://add-favorite", press: function () { that._followRecord(c); } })); }
			if (d) {
				items.push(new MenuItem({ text: T(this._pref.domains.indexOf(c.domain) > -1 ? "feed.unfollowDomainX" : "feed.followDomainX", [d.text]), icon: "sap-icon://bell",
					press: function () { that._toggle("domains", c.domain, "feed.t.followDomain", "feed.t.unfollowDomain", [d.text]); } }));
			}
			if (c.isPost && !c.deleted && (c.mine || admin)) {
				items.push(new MenuItem({ text: T("feed.deletePost"), icon: "sap-icon://delete", startsSection: true, press: function () { that._remove(function () { return Api.removePost(c.id); }, "feed.deletePostQ"); } }));
			}
			if (this._menu) { this._menu.destroy(); }
			this._menu = new Menu({ items: items });
			this.getView().addDependent(this._menu);
			this._menu.openBy(oEvent.getSource());
		},

		/* ---------- discussions: conversation only ---------- */
		/* Puts the item the service answered in the place of the one shown */
		_put: function (x) {
			this._items = this._items.map(function (i) { return i.key === x.key ? x : i; });
			this._render();
		},
		_write: function (text) { return Api.mentions(text, this.lang() === "ar"); },
		onPost: function (oEvent) {
			var that = this, vm = this.viewModel(), text = (oEvent.getParameter("value") || "").trim(), d = vm.getProperty("/fd/post/domain");
			if (!text) { return; }
			this._write(text).then(function (t) { return Api.post(that._single(d), t); }).then(function () {
				vm.setProperty("/fd/post/text", "");
				MessageToast.show(that.text("feed.t.posted", [that._domain(that._single(d)).text]));
				that._filter({ tab: "latest", type: "", q: "" });
			}).catch(function (e) { vm.setProperty("/fd/post/text", text); that._failed(e); });
		},
		/* the toggle button has already turned over in the model */
		onLike: function (oEvent) { var c = this._ctx(oEvent); Api.like(c.id, c.liked).then(this._put.bind(this), this._failed.bind(this)); },
		onLikeComment: function (oEvent) { var c = this._ctx(oEvent); Api.like("comment:" + c.id, !c.liked).then(this._put.bind(this), this._failed.bind(this)); },
		onThread: function (oEvent) {
			var id = this._ctx(oEvent).id;
			this._open[id] = !this._open[id];
			this._render();
			if (this._open[id]) { this._focusInput(id); }
		},
		_focusInput: function (id) {
			var root = this.getView().getDomRef();
			setTimeout(function () { var el = root && root.querySelector("[data-card='" + id + "'] .repoioFdReply textarea"); if (el) { el.focus(); } }, 150);
		},
		onComment: function (oEvent) {
			var that = this, c = this._ctx(oEvent), text = (oEvent.getParameter("value") || "").trim(), vm = this.viewModel();
			if (!text) { return; }
			var draft = function (v) { that._drafts[c.id] = v; (vm.getProperty("/fd/cards") || []).forEach(function (x) { if (x.id === c.id) { x.draft = v; } }); };
			this._write(text).then(function (t) { return Api.comment(c.id, t); }).then(function (x) { draft(""); that._put(x); return that._people(x.key); })
				.catch(function (e) { draft(text); that._render(); that._failed(e); });
		},
		/* The names of people mentioned since the page was read */
		_people: function (key) {
			var that = this;
			return Api.page({ item: key }).then(function (r) { r.people.forEach(function (p) { that._names[p.username] = p.displayName || p.username; }); that._render(); });
		},
		onReply: function (oEvent) {
			var x = this._ctx(oEvent);
			(this.viewModel().getProperty("/fd/cards") || []).forEach(function (c) { if (c.id === x.item) { c.draft = x.username === this._me ? "" : "@" + x.by + " "; } }, this);
			this._render();
			this._focusInput(x.item);
		},
		_remove: function (call, question) {
			var that = this;
			MessageBox.confirm(this.text(question), { onClose: function (a) {
				if (a === MessageBox.Action.OK) { call().then(function () { MessageToast.show(that.text("feed.t.deleted")); return that._load(); }, that._failed.bind(that)); }
			} });
		},
		onDeleteComment: function (oEvent) { var id = this._ctx(oEvent).id; this._remove(function () { return Api.removeComment(id); }, "feed.deleteCommentQ"); }
	});
});
