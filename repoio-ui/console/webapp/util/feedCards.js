sap.ui.define(["repoio/console/util/feedApi", "repoio/console/util/liveFormat", "repoio/console/util/people"], function (Api, F, People) {
	"use strict";

	/* An item of the stream → the card the Feeds page shows. c is the page's context: T (texts), ar, me (username), pref, open
	   (threads), drafts, names (username → name) and domain (key → { text, icon }). Texts of people are escaped here. */
	var ICON = { record: "sap-icon://customer", request: "sap-icon://request", match: "sap-icon://combine", quarantine: "sap-icon://alert", model: "sap-icon://database", template: "sap-icon://form", list: "sap-icon://list" },
		STATE = { submitted: "Warning", approved: "Success", deployed: "Success", rejected: "Error", withdrawn: "None", confirm: "Success", reject: "Information", release: "Success", discard: "Error" },
		TYPE = { Create: "create", Change: "change", Deactivate: "status" };

	/* The name the platform itself acts under (applying a request, for one): shown with its mark */
	var SYSTEM = "repoio-system";

	function esc(s) { return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

	return {
		esc: esc,
		ago: function (T, iso) {
			var m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
			if (m < 60) { return T("feed.ago.m", [Math.max(m, 1)]); }
			if (m < 1440) { return T("feed.ago.h", [Math.round(m / 60)]); }
			return m < 10080 ? T("feed.ago.d", [Math.round(m / 1440)]) : Api.local(iso).slice(0, 10);
		},
		/* Plain text → FormattedText: escaped, and the people the service recognised shown by name (ADR-0012: no markup) */
		rich: function (c, s) {
			return esc(s).replace(/(^|[^\w.])@([\w.%+-]+(?:@[\w-]+(?:\.[\w-]+)+)?)/g, function (all, before, name) {
				var n = name.replace(/\.+$/, ""), label = c.names[n.toLowerCase()], p = label && People.get(n);
				if (p) { label = c.ar ? p.ar : p.en; }
				return label ? before + "<strong class=\"repoioFdMention\">@" + esc(label) + "</strong>" + name.slice(n.length) : all;
			}).replace(/\n/g, "<br>");
		},
		/* Where the item's object opens; null when it has none */
		target: function (x) {
			if (x.type === "request") { return { route: "request", args: { id: x.object } }; }
			if (x.type === "match") { return { route: x.title === "pair" ? "matches" : "quarantine", args: {} }; }
			if (x.type !== "setup") { return null; }
			return x.status === "model" ? { route: "repository", args: { repo: x.object } } : { route: x.status === "list" ? "refList" : "template", args: { id: x.object } };
		},
		card: function (c, x) {
			var that = this, T = c.T, d = c.domain(x.domain), post = x.type === "post", live = x.comments.filter(function (m) { return !m.deleted; }).length,
				by = x.actor ? x.actor.displayName || x.actor.username : "", sys = !x.actor || x.actor.username === SYSTEM, kind = x.type === "setup" ? x.status : x.type === "match" && x.title !== "pair" ? "quarantine" : x.type,
				names = function (l) { return l.map(function (u) { return c.names[u] || u; }); };
			return {
				id: x.key, type: x.type, actor: by, person: sys ? "" : x.actor.username, initials: F.initials(by), sys: sys, actorText: (sys || People.label(x.actor.username, c.ar) === x.actor.username ? by : People.label(x.actor.username, c.ar)) || T("feed.system"), ago: this.ago(T, x.at), isNew: !!c.pref.lastVisit && new Date(x.at) > new Date(c.pref.lastVisit) && !(x.actor && x.actor.username === c.me),
				where: d ? T("feed.in", [d.text]) : "", domain: x.domain, isPost: post, deleted: x.deleted, mine: post && !!x.actor && x.actor.username === c.me,
				html: x.deleted ? "<em>" + esc(T("feed.deletedPost")) + "</em>" : post ? this.rich(c, x.body) : esc(T("feed.x." + (x.type === "setup" ? "publish" : x.type) + "." + x.status)),
				hasObj: !post, objIcon: ICON[kind] || "", objTitle: post ? "" : x.type === "match" ? T("feed.obj." + kind) : x.type === "setup" ? x.title : x.object,
				objSub: x.type === "request" ? T("ts.type." + (TYPE[x.title] || "change")) + (x.record ? " · " + x.record : "") : "", meta: x.type === "setup" ? x.object : "",
				note: post ? "" : x.body || "", status: STATE[x.status] ? T("feed.s." + x.status) : "", statusState: STATE[x.status] || "None",
				openText: T("feed.openIt"), record: x.record || "", canFollowRec: !!x.record, followRec: !!x.record && c.pref.records.indexOf(x.record) > -1, saved: c.pref.saved.indexOf(x.key) > -1,
				liked: x.likes.indexOf(c.me) > -1, likers: names(x.likes), likesText: x.likes.length === 1 ? T("feed.likes1") : x.likes.length ? T("feed.likesN", [x.likes.length]) : "",
				commentsText: live === 1 ? T("feed.comments1") : live ? T("feed.commentsN", [live]) : T("feed.comment"), thread: !!c.open[x.key], draft: c.drafts[x.key] || "",
				comments: x.comments.map(function (m) {
					var who = m.by.displayName || m.by.username;
					return { id: String(m.id), item: x.key, by: who, initials: F.initials(who), username: m.by.username, person: m.by.username, byText: People.label(m.by.username, c.ar) === m.by.username ? who : People.label(m.by.username, c.ar), ago: that.ago(T, m.at), deleted: m.deleted, html: m.deleted ? "<em>" + esc(T("feed.deletedComment")) + "</em>" : that.rich(c, m.body),
						liked: m.likes.indexOf(c.me) > -1, likeText: m.likes.length ? T("feed.likeN", [m.likes.length]) : T("feed.like"), mine: !m.deleted && (m.by.username === c.me || c.admin) };
				})
			};
		},
		/* A change of a followed golden record: it opens the record, and is not discussed or saved */
		change: function (c, x) {
			var T = c.T, d = c.domain(x.domain), created = x.fields.every(function (f) { return f.oldValue === null; }), rest = x.count - x.fields.length,
				value = function (v) { return "\u2068" + (v === null || v === "" ? "—" : v) + "\u2069"; };
			return { id: x.key, type: "golden", plain: true, sys: true, actor: "", actorText: T("feed.system"), ago: this.ago(T, x.at), isNew: !!c.pref.lastVisit && new Date(x.at) > new Date(c.pref.lastVisit),
				where: d ? T("feed.in", [d.text]) : "", domain: x.domain, html: esc(T(created ? "feed.x.golden.filled" : "feed.x.golden.changed", [x.count])), hasObj: true, objIcon: ICON.record, objTitle: x.name || x.record, objSub: x.record,
				meta: x.source ? T("feed.from", [F.SOURCE_NAMES[F.sourceOf(x.source)] || F.sourceOf(x.source)]) : "", note: "", status: "", statusState: "None", record: x.record, canFollowRec: true, followRec: c.pref.records.indexOf(x.record) > -1,
				lines: x.fields.map(function (f) { return (c.ar ? "\u200f" : "\u200e") + "\u2068" + c.field(x.record, f.field) + "\u2069: " + (f.oldValue === null ? "" : value(f.oldValue) + (c.ar ? " ← " : " → ")) + value(f.newValue); }).concat(rest > 0 ? [T("feed.moreFields", [rest])] : []).join("\n"),
				openText: T("feed.openIt"), liked: false, likers: [], likesText: "", commentsText: "", thread: false, draft: "", comments: [], saved: false, deleted: false };
		},
		announcement: function (c, a) {
			var live = a.state === "live";
			return { id: a.id, title: c.ar ? a.ar : a.en, body: c.ar ? a.body_ar : a.body_en, initials: F.initials(a.author), person: a.author, authorText: People.label(a.author, c.ar), ago: this.ago(c.T, a.from), active: live, pinned: a.pinned && live,
				typeText: c.T("an.type." + a.type), typeState: a.type === "maintenance" ? "Warning" : a.type === "release" ? "Success" : "Information",
				windowText: c.T("feed.window", [a.from.replace("T", " "), a.until ? a.until.replace("T", " ") : "—"]),
				icon: a.type === "maintenance" ? "sap-icon://wrench" : a.type === "release" ? "sap-icon://lightbulb" : "sap-icon://marketing-campaign" };
		}
	};
});
