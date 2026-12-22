sap.ui.define([
	"sap/ui/model/json/JSONModel", "sap/m/Dialog", "sap/m/Button", "sap/m/Input", "sap/m/Label", "sap/m/Select", "sap/m/MultiComboBox", "sap/m/CheckBox",
	"sap/m/VBox", "sap/m/SegmentedButton", "sap/m/SegmentedButtonItem", "sap/m/MessageStrip", "sap/m/MessageToast", "sap/m/MessageBox", "sap/m/Text", "sap/ui/core/Item",
	"repoio/console/util/refApi", "repoio/console/util/directory"
], function (JSONModel, Dialog, Button, Input, Label, Select, MultiComboBox, CheckBox, VBox, SegmentedButton, SegmentedButtonItem, MessageStrip, MessageToast, MessageBox, Text, Item, Ref, Directory) {
	"use strict";

	function names(s) { return String(s || "").split(/[,،]/).map(function (x) { return x.trim(); }).filter(Boolean); }
	function field(label, ctl, vis) {
		var b = new VBox({ items: [new Label({ text: label, required: true, labelFor: ctl, wrapping: true }), ctl] }).addStyleClass("repoioRlField");
		if (vis) { b.bindProperty("visible", { parts: ["nl>/kind"], formatter: function (k) { return k === vis; } }); }
		return b;
	}

	/* New reference list filled from its Excel template (ADR-0017 §1a): names, where it applies, its hierarchy and the
	   backup approver. The creator owns it; the server gives it its code. */
	return {
		open: function (ctl, lists, done) {
			var T = ctl.text.bind(ctl), ar = ctl.lang() === "ar", S = ctl.getOwnerComponent().getModel("templates").getData(),
				domains = ctl.data().getProperty("/domains") || [],
				m = new JSONModel({ ar: "", en: "", domains: [], systems: [], sysItems: [], backup: "", kind: "flat", parent: "", levelsEn: "", levelsAr: "", leavesOnly: true, ok: false, people: [], busy: false });
			var check = function () {
				var d = m.getData(), en = names(d.levelsEn), arn = names(d.levelsAr);
				m.setProperty("/ok", !!d.ar.trim() && !!d.en.trim() && d.domains.length > 0 && d.systems.length > 0 && !!d.backup && (d.kind !== "parent" || !!d.parent) &&
					(d.kind !== "levels" || (en.length >= 2 && en.length <= 5 && arn.length === en.length)));
			};
			// the systems the chosen domains have, all of them ticked at first
			var systems = function () {
				var out = [];
				m.getProperty("/domains").forEach(function (d) { ((S.systems || {})[d] || []).forEach(function (s) { if (out.indexOf(s) < 0) { out.push(s); } }); });
				m.setProperty("/sysItems", out.map(function (s) { return { key: s, text: S.systemNames[s] || s }; }));
				m.setProperty("/systems", out);
			};
			m.attachPropertyChange(check);
			Directory.items(ar, { roles: ["STEWARD"], notMe: true }).then(function (p) { m.setProperty("/people", p); });
			var item = function (path) { return { path: "nl>" + path, template: new Item({ key: "{nl>key}", text: "{nl>text}" }), templateShareable: false }; };
			var dlg = new Dialog({ title: T("rd.nl.title"), contentWidth: "36rem", busy: "{nl>/busy}", content: [new VBox({ items: [
				new MessageStrip({ text: T("rd.nl.xlsNote"), type: "Information", showIcon: true }).addStyleClass("sapUiSmallMarginBottom"),
				field(T("ts.cf.nameAr"), new Input({ value: "{nl>/ar}", textDirection: "RTL", valueLiveUpdate: true, maxLength: 120 })),
				field(T("ts.cf.nameEn"), new Input({ value: "{nl>/en}", textDirection: "LTR", valueLiveUpdate: true, maxLength: 120 })),
				field(T("tl.vf.domain"), new MultiComboBox({ width: "100%", selectedKeys: "{nl>/domains}", selectionChange: function () { setTimeout(function () { systems(); check(); }, 0); },
					items: domains.map(function (d) { return new Item({ key: d.id, text: ctl.domainName(d) }); }) })),
				field(T("tl.vf.system"), new MultiComboBox({ width: "100%", selectedKeys: "{nl>/systems}", selectionChange: function () { setTimeout(check, 0); }, items: item("/sysItems") })),
				field(T("rd.own.backup"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/backup}", items: item("/people") })),
				new Text({ text: T("rd.own.note") }).addStyleClass("repoioUmMuted repoioDqTh sapUiSmallMarginBottom"),
				field(T("rd.c.hier"), new SegmentedButton({ selectedKey: "{nl>/kind}", selectionChange: function () { setTimeout(check, 0); }, items: ["flat", "parent", "levels"].map(function (k) {
					return new SegmentedButtonItem({ key: k, text: T(k === "flat" ? "rd.flat" : k === "parent" ? "rd.nl.underParent" : "rd.kind.levels") }); }) })),
				field(T("rd.nl.parent"), new Select({ width: "100%", forceSelection: false, selectedKey: "{nl>/parent}",
					items: lists.map(function (l) { return new Item({ key: l.code, text: ar ? l.ar : l.en }); }) }), "parent"),
				field(T("rd.nl.levelsEn"), new Input({ value: "{nl>/levelsEn}", textDirection: "LTR", valueLiveUpdate: true, placeholder: "Stage, Grade" }), "levels"),
				field(T("rd.nl.levelsAr"), new Input({ value: "{nl>/levelsAr}", textDirection: "RTL", valueLiveUpdate: true, placeholder: "المرحلة، الصف" }), "levels"),
				new CheckBox({ text: T("rd.hint.leafOnly"), selected: "{nl>/leavesOnly}", visible: "{= ${nl>/kind} === 'levels' }" })
			] }).addStyleClass("sapUiSmallMargin repoioRlForm")],
				beginButton: new Button({ text: T("rd.nl.create"), type: "Emphasized", enabled: "{nl>/ok}", press: function () {
					var d = m.getData(), en = names(d.levelsEn), arn = names(d.levelsAr), scope = [];
					// a domain is served only by the systems it has
					d.domains.forEach(function (x) { d.systems.forEach(function (s) { if (((S.systems || {})[x] || []).indexOf(s) > -1) { scope.push({ domain: x.replace(/s$/, ""), system: s }); } }); });
					m.setProperty("/busy", true);
					Ref.create({ nameAr: d.ar.trim(), nameEn: d.en.trim(), kind: d.kind, parentList: d.kind === "parent" ? d.parent : null,
						levels: d.kind === "levels" ? en.map(function (x, i) { return { en: x, ar: arn[i] }; }) : [], leavesOnly: d.kind === "levels" && d.leavesOnly, scope: scope, backup: d.backup })
						.then(function (l) { dlg.close(); MessageToast.show(T("rd.nl.created", [ar ? l.nameAr : l.nameEn])); done(l); })
						.catch(function (e) { m.setProperty("/busy", false); MessageBox.error((e && e.detail) || T("p.rf.failed")); });
				} }),
				endButton: new Button({ text: T("common.cancel"), press: function () { dlg.close(); } }),
				afterClose: function () { dlg.destroy(); } });
			dlg.setModel(m, "nl");
			ctl.getView().addDependent(dlg);
			dlg.open();
		}
	};
});
