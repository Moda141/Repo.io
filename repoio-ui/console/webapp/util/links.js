/* Opaque console links (ADR-0032, openspec/changes/opaque-console-links), as SAP Fiori does with app states.
   The router keeps its readable internal routes (golden-records/customer-master/GR-C-000184); the address bar only
   ever shows the page and a random key (golden-records?s=K7Q2…), the route itself kept by the service under that key.
   Nothing in a link can be decrypted, because nothing is in it. The key is made here, so navigation never waits; the
   service stores it in the background, and a link opened elsewhere is read back before the page opens. A key is not a
   permission: what the page then shows is authorised by its own API calls. */
sap.ui.define([
	"sap/ui/core/routing/HashChanger",
	"sap/ui/core/routing/HashChangerBase",
	"sap/ui/thirdparty/hasher",
	"sap/m/MessageToast",
	"repoio/console/util/api"
], function (HashChanger, HashChangerBase, hasher, MessageToast, api) {
	"use strict";

	var B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
		OPAQUE = /^([^?]*)\?s=([A-Z2-7]{26})$/,
		STORE = "repoio.links",
		prefixes = [""],         // the routes' static parts, longest first: the page a route belongs to
		toKey = {}, toHash = {}, // route <-> key, for this tab
		saving = {},             // key -> the service's answer
		beforeOpen = null,       // called as a page starts to open (the shell shows its loading indicator)
		expiredText = "This link has expired or is not available.";

	try {
		var j = JSON.parse(window.sessionStorage.getItem(STORE) || "{}");
		toKey = j.k || {};
		toHash = j.h || {};
	} catch (e) { /* storage blocked: links are made again */ }

	function persist() {
		try { window.sessionStorage.setItem(STORE, JSON.stringify({ k: toKey, h: toHash })); } catch (e) { /* storage blocked */ }
	}
	function newKey() {
		var b = new Uint8Array(26), s = "";
		window.crypto.getRandomValues(b);
		for (var i = 0; i < b.length; i++) { s += B32[b[i] & 31]; }
		return s; // 130 random bits
	}
	function remember(hash, key) {
		toKey[hash] = key;
		toHash[key] = hash;
		persist();
	}
	/* The page a route belongs to: its route's static part (golden-records for golden-records/{repo}/{id}). */
	function page(hash) {
		for (var i = 0; i < prefixes.length; i++) {
			var p = prefixes[i];
			if (p === "" || hash === p || hash.indexOf(p + "/") === 0 || hash.indexOf(p + "?") === 0) { return p; }
		}
		return "";
	}
	function save(hash, key, retried) {
		saving[key] = api.post("api/v1/app-states", { key: key, hash: hash }).then(function () {
			return key;
		}, function (e) {
			if (e && e.status === 409 && !retried) { // key taken (one chance in 2^130): another one, shown in its place
				var k2 = newKey();
				remember(hash, k2);
				var m = OPAQUE.exec(hasher.getHash());
				if (m && m[2] === key) { hasher.replaceHash(m[1] + "?s=" + k2); }
				return save(hash, k2, true);
			}
			return key; // the link works in this tab; elsewhere it opens the page without its parameters
		});
		return saving[key];
	}
	/* The address-bar form of an internal route: the page alone when it has no parameters. */
	function visible(hash) {
		if (!hash) { return ""; }
		var p = page(hash);
		if (hash === p) { return hash; }
		var k = toKey[hash];
		if (!k) {
			k = newKey();
			remember(hash, k);
			save(hash, k);
		}
		return p + "?s=" + k;
	}
	function internal(vis) {
		var m = OPAQUE.exec(vis || "");
		return m ? toHash[m[2]] : vis;
	}

	var OpaqueHashChanger = HashChanger.extend("repoio.console.util.OpaqueHashChanger", {
		setHash: function (sHash) {
			HashChangerBase.prototype.setHash.apply(this, arguments);
			hasher.setHash(visible(sHash));
		},
		replaceHash: function (sHash) {
			HashChangerBase.prototype.replaceHash.apply(this, arguments);
			hasher.replaceHash(visible(sHash));
		},
		getHash: function () {
			var i = internal(hasher.getHash());
			return i === undefined ? "" : i;
		},
		fireHashChanged: function (sNew, sOld) {
			var that = this, m = OPAQUE.exec(sNew || ""), oldI = internal(sOld) || "",
				fire = function (h) {
					// the loading indicator is drawn first, then the page is built as an ordinary task: one frame for the
					// indicator, and the build keeps its small steps (built inside a frame callback it was one long block
					// that the UI budget refused, S9)
					if (beforeOpen) { beforeOpen(); }
					requestAnimationFrame(function () {
						setTimeout(function () { HashChanger.prototype.fireHashChanged.call(that, h, oldI); }, 0);
					});
				};
			if (m) {
				if (toHash[m[2]] !== undefined) { fire(toHash[m[2]]); return; }
				// a link opened from elsewhere: read its route, then open it. A link copied the moment it was made can be
				// read before the other tab has saved it, so "not found" is asked again (0.5, 1, 2 s) before it counts
				var read = function (wait) {
					api.get("api/v1/app-states/" + m[2]).then(function (r) {
						remember(r.hash, m[2]);
						if (hasher.getHash() === sNew) { fire(r.hash); }
					}, function (e) {
						if (e && e.status === 404 && wait <= 2000 && hasher.getHash() === sNew) { setTimeout(function () { read(wait * 2); }, wait); return; }
						MessageToast.show(expiredText);
						if (hasher.getHash() === sNew) { fire(m[1]); }
					});
				};
				read(500);
				return;
			}
			// a readable route (an in-app link, an old bookmark): shown in its opaque form before the page opens
			var v = visible(sNew || "");
			if (v !== (sNew || "")) {
				setTimeout(function () { hasher.replaceHash(v); }, 0);
				return;
			}
			fire(sNew);
		}
	});

	return {
		/* Called once before the router starts, with the manifest's routes. */
		install: function (routes, expired) {
			prefixes = (routes || []).map(function (r) { return String(r.pattern || "").split(/[{:]/)[0].replace(/\/$/, ""); })
				.filter(function (p, i, a) { return a.indexOf(p) === i; })
				.sort(function (a, b) { return b.length - a.length; });
			if (prefixes.indexOf("") < 0) { prefixes.push(""); }
			if (expired) { expiredText = expired; }
			HashChanger.replaceHashChanger(new OpaqueHashChanger());
		},
		/* Called as a page starts to open, before it is built. */
		onBeforeOpen: function (fn) { beforeOpen = fn; },
		/* A shareable link to an internal route, once the service has stored its key. */
		share: function (hash) {
			var v = visible(hash), m = OPAQUE.exec(v), base = window.location.href.split("#")[0] + "#/";
			return m ? Promise.resolve(saving[m[2]] || m[2]).then(function (k) { return base + m[1] + "?s=" + k; })
				: Promise.resolve(base + v);
		},
		/* for tests */
		_page: page,
		_visible: visible
	};
});
