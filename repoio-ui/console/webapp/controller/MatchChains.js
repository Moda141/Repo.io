/* Match detection: chains, records that would be one golden record through each other while something speaks against it
   (openspec/changes/match-chains). The stream found them and the split; a steward's answer is the ordinary decision of each
   pair. Mixed into MatchDetection.controller.js (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define(["sap/m/MessageToast", "sap/m/MessageBox", "repoio/console/util/live"], function (MessageToast, MessageBox, Live) {
	"use strict";

	var STATES = ["Indication05", "Indication04", "Indication06", "Indication07", "Indication08"],
		FILLS = ["#d1efff", "#ffe8c4", "#e5daf9", "#d5f4e3", "#fde2ee"], STROKES = ["#0064d9", "#c35500", "#7a3ec7", "#188918", "#c0399f"],
		DRAWN = 10; // more records than this read better in the tables than as a drawing

	function left(c) { return c.pairs.filter(function (p) { return p.status === "open" && !p.pendingAction; }); }
	function groups(c) { return c.records.reduce(function (m, r) { return Math.max(m, r.group === null ? 0 : r.group + 1); }, 0); }
	function mark(c, i) { return c.records.length > 26 ? String(i + 1) : String.fromCharCode(65 + i); }

	return {
		_loadChains: function () {
			var that = this, domains = Object.keys(this._pAll || {}).filter(function (d) { return !!Live.repoOfDomain(d); });
			return Live.chains(domains).then(function (r) {
				that._chains = r;
				that._chainRows();
			}, function () { /* the queue itself is on screen; the next visit reads the chains again */ });
		},
		/* The tab's rows; how many chains wait for a decision */
		_chainRows: function () {
			var that = this, T = this.text.bind(this), vm = this.viewModel(), all = this._chains || { total: 0, items: [] };
			vm.setProperty("/md/cl", all.items.map(function (c) {
				var n = groups(c), done = !left(c).length;
				return { id: c.chainId, title: c.records[0].name || c.records[0].uid.slice(2), names: c.records.slice(0, 5).map(function (r) { return r.name || r.uid.slice(2); }).join(" · ") + (c.records.length > 5 ? " …" : ""),
					summary: n ? T("opt.cl.summary", [that.fmt.num(c.records.length), that.fmt.num(n)]) : T("opt.cl.summaryNone", [that.fmt.num(c.records.length)]),
					done: done, stateText: T(done ? "opt.cl.sent" : "opt.cl.conflict") };
			}));
			vm.setProperty("/md/count/clusters", all.total);
		},
		onCluster: function (oEvent) {
			var that = this, id = oEvent.getSource().getBindingContext("view").getProperty("id");
			this._frag("ClusterResolve").then(function (d) { that._chainShow(id); d.open(); });
		},
		_chainShow: function (id) {
			var that = this, T = this.text.bind(this), c = this._chains.items.filter(function (x) { return x.chainId === id; })[0], n = groups(c),
				asked = {}, key = function (x) { return x.a + "-" + x.b; };
			c.pairs.forEach(function (p) { asked[key(p)] = p; });
			this._chain = c;
			this.viewModel().setProperty("/md/clx", {
				title: T("opt.cl.title", [this.fmt.num(c.records.length)]), why: T(n ? "opt.cl.why" : "opt.cl.whyNone"), split: n > 0, bestN: this.fmt.num(n),
				exactText: n ? T(c.exact ? "opt.cl.exact" : "opt.cl.notExact") : "", canAccept: n > 0 && left(c).length > 0, svg: c.records.length <= DRAWN && n ? this._chainSvg(c) : "",
				records: c.records.map(function (r, i) {
					return { letter: mark(c, i), name: r.name || "\u2014", sub: r.uid.slice(2) + (r.sourceSystem ? " · " + that._srcName(r.sourceSystem) : "") + (r.phone ? " · " + r.phone : ""),
						clusterText: r.group === null ? "" : T("opt.cl.clusterN", [r.group + 1]), clusterState: r.group === null ? "None" : STATES[r.group % STATES.length] };
				}),
				pairs: (c.links.length ? c.links : c.pairs.map(function (p) { return { a: p.a, b: p.b, weight: 0, probability: null }; })).map(function (l) {
					var p = asked[key(l)], same = n > 0 && c.records[l.a].group === c.records[l.b].group;
					return { pair: mark(c, l.a) + "–" + mark(c, l.b), prob: l.probability === null ? "—" : l.probability.toFixed(3),
						weight: l.weight === null ? T("opt.cl.never") : T(l.weight > 0 ? "opt.cl.for" : l.weight < 0 ? "opt.cl.against" : "opt.cl.neutral"),
						weightState: l.weight === null || l.weight < 0 ? "Error" : l.weight > 0 ? "Success" : "None",
						decision: !p ? "—" : p.status !== "open" || p.pendingAction ? T("opt.cl.sent") : n ? T(same ? "opt.cl.same" : "opt.cl.distinct") : T("opt.cl.yours"),
						state: !p ? "None" : same ? "Success" : "Information", icon: !p || !n ? "" : same ? "sap-icon://combine" : "sap-icon://split" };
				})
			});
		},
		/* The group as a drawing (the tables carry the same information) */
		_chainSvg: function (c) {
			var W = 340, H = 260, cx = W / 2, cy = H / 2 - 6, R = 88, out = [], esc = function (t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;"); },
				pos = c.records.map(function (_r, i) { var a = -Math.PI / 2 + i * 2 * Math.PI / c.records.length; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
			c.links.forEach(function (l) {
				var p = pos[l.a], q = pos[l.b], good = l.weight > 0, w = l.weight === null ? 9 : Math.min(Math.abs(l.weight), 9);
				out.push("<line x1='" + p[0].toFixed(1) + "' y1='" + p[1].toFixed(1) + "' x2='" + q[0].toFixed(1) + "' y2='" + q[1].toFixed(1) + "' stroke='" + (good ? "#30914c" : "#d22020") +
					"' stroke-width='" + (1 + w / 2.2).toFixed(1) + "'" + (good ? "" : " stroke-dasharray='5 4'") + " stroke-opacity='0.75'/>");
			});
			pos.forEach(function (p, i) {
				var g = c.records[i].group % FILLS.length, name = c.records[i].name || c.records[i].uid.slice(2);
				out.push("<circle cx='" + p[0].toFixed(1) + "' cy='" + p[1].toFixed(1) + "' r='17' fill='" + FILLS[g] + "' stroke='" + STROKES[g] + "' stroke-width='2'/>");
				out.push("<text x='" + p[0].toFixed(1) + "' y='" + (p[1] + 4).toFixed(1) + "' text-anchor='middle' font-size='13' font-weight='700' fill='" + STROKES[g] + "'>" + mark(c, i) + "</text>");
				out.push("<text x='" + p[0].toFixed(1) + "' y='" + (p[1] + (p[1] > cy ? 32 : -24)).toFixed(1) + "' text-anchor='middle' font-size='11' fill='#556b82'>" + esc(name.length > 22 ? name.slice(0, 21) + "…" : name) + "</text>");
			});
			return "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 " + W + " " + H + "' width='100%' style='max-width:" + W + "px' role='img' aria-hidden='true' class='repoioClSvg'>" + out.join("") + "</svg>";
		},
		onClusterAccept: function () {
			var that = this, c = this._chain, dlg = this.byId("clDlg"), decisions = left(c).map(function (p) {
				return { pair: p, action: c.records[p.a].group === c.records[p.b].group ? "confirm" : "reject" };
			});
			dlg.setBusy(true);
			var after = function () { dlg.setBusy(false); that._loadPairs(); return that._loadChains(); };
			Live.decidePairs(c.domain, decisions.map(function (x) { return { id: x.pair.pairId, action: x.action }; })).then(function () {
				dlg.close();
				MessageToast.show(that.text("opt.cl.accepted", [that.fmt.num(decisions.length)]));
				return after();
			}, function (e) {
				// what was sent before the refusal stays sent: the chain is read again and shows what is left
				after().then(function () { dlg.close(); MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
			});
		}
	};
});
