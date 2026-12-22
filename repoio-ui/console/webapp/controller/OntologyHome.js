/* Ontology: the one screen (openspec/changes/ontology-helicopter-view §8) — a domain's records as a network; the network
   itself lives in controller/OntologyNet.js. This part holds the page's frame: the domains, the viewer's choices kept in
   this browser, the side panel's selection and the search across domains, which brings a record found into the
   network. Mixed into Ontology.controller.js (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define(["repoio/console/util/goldenMap", "repoio/console/util/liveFormat"], function (GM, F) {
	"use strict";

	var SEP = "\u001f";

	return {
		_homeInit: function () {
			var m = this.viewModel(), ar = this.lang() === "ar",
				doms = (this.data().getProperty("/domains") || []).filter(function (d) { return (d.repoNames || []).length; }),
				o = this._o || { concepts: [], relations: [], versions: [] }, ver = (o.versions[0] || {}).key, that = this;
			this._doms = doms.map(function (d) {
				return { key: d.key, name: ar ? d.name : d.en, repo: (d.repoNames[0] || {}).id, color: F.COLOR[d.key] || "#5D36FF" };
			});
			this._maps = {};
			this._saved = this._viewLoad();
			m.setProperty("/onto/home", {
				core: { sub: ver && ver !== "—" ? "v" + ver : this.text("onto.home.noVersion") },
				sel: "", detail: null, tab: "details", results: [],
				queue: o.versions.filter(function (v) { return v.state === "review"; }).map(function (v) {
					return { title: that.text("onto.home.queueVersion", [v.key]), by: v.by || "", date: v.date || "" };
				})
			});
			this._netInit();
		},

		/* the viewer's choices (domain, kinds of links shown), kept in this browser for this viewer */
		_viewLoad: function () {
			try { return JSON.parse(window.localStorage.getItem("repoio.ontology.groups") || "{}") || {}; } catch (e) { return {}; }
		},
		_viewSave: function () {
			try { window.localStorage.setItem("repoio.ontology.groups", JSON.stringify({ net: (this._saved || {}).net || {} })); } catch (e) { /* no storage here: the choices last this visit */ }
		},
		_D: function (key) { return (this._doms || []).filter(function (d) { return d.key === key; })[0]; },
		_label: function (dom, field) {
			var f = ((this._maps[dom] || {}).fields || []).filter(function (x) { return x.field === field || x.column === field; })[0];
			return f ? (this.lang() === "ar" ? f.ar : f.en) : field;
		},

		/* a node picked in a list of the side panel ("n:<node>") */
		onHomeSelect: function (e) {
			var id = typeof e === "string" ? e : e.getParameter("key");
			this.onNetSelect(id && id.indexOf("n:") === 0 ? id.slice(2) : "");
		},
		onHomeItem: function (e) { this.onHomeSelect(e.getSource().getBindingContext("view").getProperty("id")); },
		onHomeClear: function () { this.onNetSelect(""); },
		onHomeAction: function () { this._netAction(); },

		/* the search: each domain's list search side by side (one page each); a result is brought into the network */
		onHomeSearch: function (e) {
			var that = this, m = this.viewModel(), q = (e.getParameter("query") || "").trim();
			if (!q) { m.setProperty("/onto/home/results", []); return; }
			m.setProperty("/onto/home/net/busy", true);
			this._found = {};
			Promise.all(this._doms.map(function (d) {
				return GM.search(d.key, q).then(function (res) {
					return (res.rows || []).map(function (r) {
						that._found[d.key + SEP + r.id] = r;
						return { id: d.key + SEP + r.id, title: r.name, info: r.id, desc: d.name, icon: "sap-icon://product" };
					});
				}, function () { return []; });
			})).then(function (all) {
				m.setProperty("/onto/home/results", [].concat.apply([], all).slice(0, 40));
				m.setProperty("/onto/home/net/busy", false);
			});
		},
		onHomeFound: function (e) {
			var key = e.getSource().getBindingContext("view").getProperty("id"), dom = key.split(SEP)[0], r = (this._found || {})[key];
			if (r) { this.viewModel().setProperty("/onto/home/results", []); this._netShowRecord(dom, r); }
		}
	};
});
