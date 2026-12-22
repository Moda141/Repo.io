/* Match detection: one possible duplicate, its two records side by side (openspec/changes/match-rules-in-model §6). Both
   customers' whole records are read when the pair opens, from the golden record API, masked for the reader by the
   service; every attribute shows, and what is the same or similar is marked. Split out of
   MatchDetection.controller.js (CLAUDE.md rule 18); mixed into it, so `this` is the page's controller. */
sap.ui.define([
	"repoio/console/util/live",
	"repoio/console/util/api",
	"repoio/console/util/liveFormat",
	"repoio/console/util/modelAttrs",
	"repoio/console/util/pairCompare",
	"sap/m/MessageToast"
], function (Live, api, F, MA, Pair, MessageToast) {
	"use strict";

	var FIELDS = ["name", "mobile_1", "mobile_2", "whatsapp", "email", "account_type", "state_id", "main_territory_id", "territory_1_id", "final_subject",
			"final_stages", "parent_name", "national_id", "changed"],
		COMP = { name: "name", mobile_1: "phones", state_id: "state_id", main_territory_id: "main_territory_id", territory_1_id: "territory_1_id",
			final_subject: "final_subject", final_stages: "final_stages", parent_name: "parent_name", national_id: "national_id" },
		PHONES = ["mobile_1", "mobile_2", "whatsapp"],
		LTR = ["mobile_1", "mobile_2", "whatsapp", "email", "account_type", "main_territory_id", "territory_1_id", "national_id", "changed"];

	/* an attribute's value on a record: the API may answer a contract attribute under its JSON name (mobile1 for mobile_1) */
	function valueOf(values, name) {
		var v = (values || {})[name];
		if (v === undefined) {
			var bare = name.replace(/_/g, "").toLowerCase(), k = Object.keys(values || {}).filter(function (x) { return x.replace(/_/g, "").toLowerCase() === bare; })[0];
			v = k === undefined ? "" : values[k];
		}
		return v === null || v === undefined ? "" : v;
	}

	return {
		/* ---------- the two whole records ---------- */
		_sides: function (f) {
			var that = this, it = f.it;
			if (!it.domain || it.sides || it.kind !== "pair") { return; }
			it.sides = "reading";
			Promise.all(it.records.map(function (r) {
				if (!/^GR-/.test(r.id)) { return null; }  // not mastered yet: its name and phone from the queue
				return api.get("api/v1/goldenRecords/" + it.domain + "/" + encodeURIComponent(r.id)).catch(function () { return null; });
			})).then(function (got) {
				got.forEach(function (x, i) {
					var r = it.records[i];
					r.values = x ? F.flatten(x.record) : { name: r.name, mobile_1: r.mobile_1 };
					r.changed = x ? F.day(x.record.changedAt) : "";
					r.sourceRows = x ? (x.sources || []).map(function (s) { return { source: s.sourceSystem, at: String(s.receivedAt || ""), values: F.flatten(s) }; }) : [];
				});
				it.sides = got.every(Boolean) ? "read" : "part";
				if (that._openId === it.id) { that._show(f); }
			});
		},
		/* one row per attribute of the model, filled on either side */
		_pairFields: function (it) {
			var that = this, T = this.text.bind(this), A = it.records[0].values || {}, B = it.records[1].values || {}, m = this._model() || {},
				roles = (((m.match || {}).roles) || {}), carried = Object.keys(Object.assign({}, A, B)),
				attrs = MA.of(this.getOwnerComponent().getModel("rules").getProperty("/models"), this._repo(), this._ar(), carried),
				phones = attrs.filter(function (a) { return a.type === "phone"; }).map(function (a) { return valueOf(B, a.name); }),
				MARK = { same: ["Success", "sap-icon://accept"], similar: ["Success", "sap-icon://accept"], shared: ["Success", "sap-icon://accept"] };
			return attrs.map(function (a) {
				var x = valueOf(A, a.name), y = valueOf(B, a.name), c = Pair.one(a, x, y, phones), mk = MARK[c.level], role = (roles[a.name] || {}).role;
				return { col: a.name, label: a.label, a: String(x === "" ? "\u2014" : x), b: String(y === "" ? "\u2014" : y),
					dir: MA.ltr(a) ? "LTR" : "Inherit", aCls: mk ? "repoioMdSame" : "", bCls: mk ? "repoioMdSame" : "", level: c.level, match: !!mk,
					levelText: c.level === "none" ? "" : T("md.eq." + c.level, [c.pct]), levelState: mk ? mk[0] : "None", levelIcon: mk ? mk[1] : "",
					wText: role && role !== "none" ? T("mr.rr.r." + role) : "", highlight: mk ? "Success" : "None" };
			}).filter(function (r) { return r.level !== "none"; });
		},
		/* the golden record a merge would give: per attribute the first filled value of the two records' sources, by the
		   model's source priority, then the newest (survivorship.py decides; this shows the same order) */
		_pairMerged: function (it) {
			var that = this, prio = ((this._model() || {}).survivorship || {}).priority || [], rank = function (s) { var i = prio.indexOf(s.source); return i < 0 ? 99 : i; },
				rows = [];
			it.records.forEach(function (r, i) { (r.sourceRows || []).forEach(function (s) { rows.push(Object.assign({ of: String.fromCharCode(65 + i) }, s)); }); });
			rows.sort(function (a, b) { return rank(a) - rank(b) || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0); });
			return this._pairFields(it).map(function (x) {
				var s = rows.filter(function (r) { return valueOf(r.values, x.col) !== ""; })[0];
				return s ? { label: x.label, value: String(valueOf(s.values, x.col)), dir: x.dir, from: s.of + " \u00b7 " + that._srcName(s.source), rule: that.text("mr.rule.sourcePriority") } : null;
			}).filter(Boolean);
		},
		onShow: function () { var f = this._find(this._openId); if (f) { this._show(f); } },

		_show: function (f) {
			var that = this, it = f.it, vm = this.viewModel(), T = this.text.bind(this), me = this._me(), recs = it.records || [],
				inc = it.include || recs.map(function () { return true; });
			it.include = inc;
			this._sides(f);
			if (f.list === "decided") {
				vm.setProperty("/md/it", { title: it.names, subtitle: it.id + " · " + this._segText(it.segment), probText: it.prob.toFixed(3), probState: "None", weightText: "",
					facts: [{ label: T("md.c.decision"), value: T("md.dec." + it.decision) }, { label: T("md.c.by"), value: it.by + " · " + it.at }, { label: T("md.c.note"), value: it.note || "—" }],
					fields: [], members: [], merged: [], impact: [{ icon: "sap-icon://history", text: T("md.decidedNote") }], canMerge: false, whyText: "", whyHeight: "1px",
					actions: it.decision === "merge" ? "decidedMerge" : "", strip: "", footNote: "" });
				this.byId("mdWhy").setOption(null);
				return;
			}
			var parts = {};
			(it.parts || []).forEach(function (p) { parts[p.comp] = p; });
			var only = vm.getProperty("/md/onlyDiff"), A = recs[0], B = recs[1];
			var fields = FIELDS.map(function (k) {
				var a = A[k] || "", b = B[k] || "", comp = COMP[k], p = comp && parts[comp], same = a === b,
					phoneShared = PHONES.indexOf(k) > -1 && a && [B.mobile_1, B.mobile_2, B.whatsapp].indexOf(a) > -1;
				return { col: k, label: that._col(k), a: that._val(k, a), b: that._val(k, b), dir: LTR.indexOf(k) > -1 ? "LTR" : "Inherit",
					aCls: !same && a && b ? "repoioMdDiff" : "", bCls: !same && a && b ? "repoioMdDiff" : "",
					levelText: p ? that._levelText(p) : phoneShared ? T("md.lv.share") : "", levelState: p ? (p.w > 0 ? "Success" : p.w < 0 ? "Error" : "None") : "None",
					levelIcon: p ? (p.w > 0 ? "sap-icon://accept" : p.w < 0 ? "sap-icon://decline" : "") : "",
					wText: p ? (p.w > 0 ? "+" : "") + p.w.toFixed(1) : "", highlight: p && p.w < 0 ? "Warning" : "None", diff: !same, empty: !a && !b };
			}).filter(function (r) { return !r.empty && (!only || r.diff); });
			var live = !!it.domain && it.kind === "pair", all = live ? this._pairFields(it) : [], show = vm.getProperty("/md/show") || "all";
			if (live) { fields = all.filter(function (r) { return show === "all" || (show === "match") === r.match; }); }
			var second = f.list === "second", risky = this._needsSecond(it), isReq = it.kind === "request",
				reasonsSecond = (it.risks || []).filter(function (r) { return r !== "numbers"; }).map(function (r) { return T("md.risk." + r); }).join(that._ar() ? "، " : ", ");
			var strip = "", stripType = "Information";
			if (second) {
				strip = T(it.first.by === me ? "md.strip.ownFirst" : "md.strip.second", [it.first.by, T("md.dec." + (it.first.decision === "release" ? "released" : "merge")), it.first.at]);
				stripType = it.first.by === me ? "Warning" : "Information";
			} else if (isReq) {
				strip = T("md.strip.request", [T("mr.chk." + it.check), it.ref]) + (risky ? " " + T("md.strip.releaseSecond") : "");
				stripType = "Warning";
			} else if (risky) {
				strip = T("md.strip.risky", [reasonsSecond || T("md.risk.cluster")]); stripType = "Warning";
			} else if (this._eligible(it)) { strip = T("md.strip.eligible", [this._cfg.batch.minProb.toFixed(2)]); stripType = "Success"; }
			var survivors = recs.map(function (r, i) { return { key: String(i), text: (i === 0 ? "A" : String.fromCharCode(65 + i)) + " · " + r.id }; });
			if (it.survivor === undefined) { it.survivor = recs.findIndex(function (r) { return r.id.indexOf("GR-") === 0; }); if (it.survivor < 0) { it.survivor = 0; } }
			var members = it.kind === "cluster" ? recs.map(function (r, i) {
				return { idx: i, name: r.name, idText: String.fromCharCode(65 + i) + " · " + r.id + " · " + that._srcName(r.source), on: inc[i], canDrop: i !== it.survivor,
					links: (it.links || []).filter(function (l) { return l.a === i || l.b === i; }).map(function (l) {
						return String.fromCharCode(65 + (l.a === i ? l.b : l.a)) + " " + l.prob.toFixed(2); }).join(" · ") };
			}) : [];
			vm.setProperty("/md/it", {
				id: it.id, title: this._names(it), subtitle: [it.records.map(function (r) { return r.id; }).join("  \u2194  "), this._segText(it.segment), T("md.since", [it.since])].filter(Boolean).join(" \u00b7 "),
				live: live, reading: it.sides === "reading", tAll: T("md.show.all", [all.length]), tMatch: T("md.show.match", [all.filter(function (r) { return r.match; }).length]), tDiff: T("md.show.diff", [all.filter(function (r) { return !r.match; }).length]),
				partText: it.sides === "part" ? T("md.sidesPart") : "", hasWhy: (it.parts || []).length > 0,
				probText: it.prob.toFixed(3), probState: it.prob >= 0.93 ? "Success" : it.prob >= 0.85 ? "Information" : "Warning",
				weightText: T("md.weight", [(it.weight > 0 ? "+" : "") + Number(it.weight).toFixed(2)]),
				facts: [it.segment ? { label: T("gr.f.seg"), value: this._segText(it.segment) } : null,
					{ label: T("md.c.band"), value: T("md.band." + this._band(it)) },
					{ label: isReq ? T("md.c.requester") : T("md.c.assigned"), value: isReq || it.assigned ? "" : T("md.as.none"), person: isReq ? it.requester : it.assigned || "" },
					it.owner && it.owner !== it.assigned && !isReq ? { label: T("md.c.slaOwner"), value: "", person: it.owner } : null,
					{ label: T("md.c.from"), value: isReq ? T("md.fromCheck") : T("md.fromRun", [it.run]).trim() }].filter(Boolean),
				colA: isReq ? T("md.colRequest") : "A · " + this._srcName(A.source), colB: isReq ? T("md.colGolden", [B.id]) : "B · " + this._srcName(B.source),
				fields: fields, members: members, canMerge: !isReq, survivors: survivors, survivor: String(it.survivor),
				strip: strip, stripType: stripType,
				actions: second ? "second" : isReq ? "request" : "pair",
				mergeText: risky ? T("md.a.mergeSecond") : T("md.a.merge"),
				releaseText: risky ? T("md.a.releaseSecond") : T("md.a.release"),
				canRelease: it.requester !== me, releaseWhy: it.requester === me ? T("md.sod.request") : "",
				canSecond: second && it.first.by !== me, secondWhy: second && it.first.by === me ? T("md.sod.second") : "",
				footNote: second ? T("md.foot.second") : T("md.foot.labelled", [this._cfg.training.since])
			});
			this._merged(it);
			this._impact(it, f.list);
			this._why(it);
		},
		_why: function (it) {
			var that = this, C = this.colors, rtl = this.isRtl(), parts = [{ comp: "prior", w: this._cfg.prior, level: "" }].concat((it.parts || []).filter(function (p) { return p.level !== "null"; })),
				names = parts.map(function (p) { return p.comp === "prior" ? that.text("md.prior") : that._compLabel(p.comp); }),
				vals = parts.map(function (p) { return { value: p.w, itemStyle: { color: p.comp === "prior" ? C.neutral : p.w >= 0 ? C.pos : C.neg } }; });
			if (it.domain && !(it.parts || []).length) {
				// the queue keeps a pair's total weight, not each comparison's: the text says what the records show
				var rows = this._pairFields(it), names = function (on) { return rows.filter(function (r) { return r.level !== "oneSide" && r.level !== "hidden" && r.match === on; }).map(function (r) { return r.label; }).join(that._ar() ? "\u060c " : ", ") || "\u2014"; };
				this.viewModel().setProperty("/md/it/whyText", it.sides === "reading" ? "" : this.text("md.whyFields", [Number(it.weight).toFixed(2), it.prob.toFixed(3), names(true), names(false)]));
				return;
			}
			this.viewModel().setProperty("/md/it/whyText", this.text("md.whyText", [Number(it.weight).toFixed(2), it.prob.toFixed(3)]));
			this.viewModel().setProperty("/md/it/whyHeight", (parts.length * 26 + 40) + "px");
			this.byId("mdWhy").setOption({
				animation: false, grid: { left: rtl ? 50 : 10, right: rtl ? 10 : 50, top: 10, bottom: 20, containLabel: true },
				xAxis: { type: "value", inverse: rtl, axisLabel: { color: C.label }, splitLine: { lineStyle: { color: C.grid } } },
				yAxis: { type: "category", data: names, inverse: true, position: rtl ? "right" : "left", axisLabel: { color: C.text }, axisTick: { show: false } },
				tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
				series: [{ type: "bar", data: vals, barMaxWidth: 16, label: { show: true, position: rtl ? "left" : "right", color: C.text,
					formatter: function (p) { return (p.value > 0 ? "+" : "") + p.value.toFixed(1); } } }]
			});
		},
		/* Preview of the golden record after the merge, by the active survivorship rules (the survivorship job decides). */
		_merged: function (it) {
			var that = this, vm = this.viewModel(), m = this._model();
			if (it.domain && it.kind === "pair") { vm.setProperty("/md/it/merged", this._pairMerged(it)); return; }
			if (it.kind === "request" || !m) { vm.setProperty("/md/it/merged", []); return; }
			var sv = m.survivorship, recs = it.records.filter(function (r, i) { return it.include[i]; }), groupOf = {}, done = {}, out = [];
			sv.groups.forEach(function (g) { g.cols.forEach(function (c) { groupOf[c] = g; }); });
			var rank = function (r) { var i = sv.priority.indexOf(r.source); return i < 0 ? 9 : i; },
				pick = function (rule, cands, col) {
					var c = cands.slice();
					if (rule === "recent") { c.sort(function (a, b) { return b.changed > a.changed ? 1 : b.changed < a.changed ? -1 : rank(a) - rank(b); }); }
					else if (rule === "complete") { c.sort(function (a, b) { return String(b[col]).length - String(a[col]).length || rank(a) - rank(b); }); }
					else if (rule === "frequent") { c.sort(function (a, b) { var fa = cands.filter(function (x) { return x[col] === a[col]; }).length, fb = cands.filter(function (x) { return x[col] === b[col]; }).length; return fb - fa || rank(a) - rank(b); }); }
					else { c.sort(function (a, b) { return rank(a) - rank(b); }); }
					return c[0];
				},
				letter = function (r) { return String.fromCharCode(65 + it.records.indexOf(r)); };
			FIELDS.filter(function (k) { return k !== "changed"; }).forEach(function (k) {
				if (done[k]) { return; }
				var g = groupOf[k];
				if (g) {
					var cands = recs.filter(function (r) { return g.cols.some(function (c) { return r[c]; }); }), w = cands.length && pick(g.rule, cands, g.cols[0]);
					g.cols.forEach(function (c) {
						done[c] = true;
						if (FIELDS.indexOf(c) < 0 || !w || !w[c]) { return; }
						out.push({ label: that._col(c), value: that._val(c, w[c]), dir: LTR.indexOf(c) > -1 ? "LTR" : "Inherit",
							from: letter(w) + " · " + that._srcName(w.source), rule: that.text("mr.grp." + g.key) + " · " + that.text("mr.rule." + g.rule) });
					});
					return;
				}
				var r = sv.rules.filter(function (x) { return x.col === k; })[0], rule = r ? r.rule : "sourcePriority", c2 = recs.filter(function (x) { return x[k]; });
				if (!c2.length) { return; }
				var val, from;
				if (rule === "union") {
					var all = [];
					c2.forEach(function (x) { String(x[k]).split(/،\s*/).forEach(function (v) { if (all.indexOf(v) < 0) { all.push(v); } }); });
					val = all.join("، "); from = c2.map(letter).join(" + ");
				} else { var wn = pick(rule, c2, k); val = wn[k]; from = letter(wn) + " · " + that._srcName(wn.source); }
				out.push({ label: that._col(k), value: that._val(k, val), dir: LTR.indexOf(k) > -1 ? "LTR" : "Inherit", from: from, rule: that.text("mr.rule." + rule) });
			});
			vm.setProperty("/md/it/merged", out);
		},
		_impact: function (it, list) {
			var T = this.text.bind(this), recs = it.records, keep = recs[it.survivor || 0], out = [];
			if (it.kind === "request") {
				out.push({ icon: "sap-icon://open-command-field", text: T("md.imp.release", [it.id]) });
				out.push({ icon: "sap-icon://decline", text: T("md.imp.reject", [it.requester, it.ref]) });
				if (this._needsSecond(it)) { out.push({ icon: "sap-icon://group", text: T("md.imp.releaseSecond") }); }
			} else {
				var others = recs.filter(function (r, i) { return r !== keep && it.include[i]; });
				out.push({ icon: "sap-icon://combine", text: T("md.imp.keep", [keep.id, others.map(function (r) { return r.id; }).join(", ")]) });
				out.push({ icon: "sap-icon://chain-link", text: T("md.imp.sameAs", [others.length]) });
				out.push({ icon: "sap-icon://history", text: T("md.imp.changeLog") });
				if ((it.risks || []).indexOf("openCr") > -1) { out.push({ icon: "sap-icon://request", text: T("md.imp.openCr") }); }
				if (it.kind === "cluster" && it.include.some(function (x) { return !x; })) { out.push({ icon: "sap-icon://split", text: T("md.imp.dropped") }); }
				out.push({ icon: "sap-icon://learning-assistant", text: T("md.imp.labelled") });
				if (this._needsSecond(it) && list !== "second") { out.push({ icon: "sap-icon://group", text: T("md.imp.second") }); }
			}
			this.viewModel().setProperty("/md/it/impact", out);
		},
		onOnlyDiff: function () { var f = this._find(this._openId); if (f) { this._show(f); } },
		onSurvivor: function () {
			var f = this._find(this._openId);
			f.it.survivor = Number(this.viewModel().getProperty("/md/it/survivor"));
			this._show(f);
		},
		onMember: function (oEvent) {
			var f = this._find(this._openId), i = oEvent.getSource().getBindingContext("view").getProperty("idx");
			f.it.include[i] = oEvent.getParameter("selected");
			if (f.it.include.filter(Boolean).length < 2) { f.it.include[i] = true; MessageToast.show(this.text("md.t.keepTwo")); }
			this._show(f);
		}
	};
});
