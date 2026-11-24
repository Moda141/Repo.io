/*
 * Source picker for reference lists (ADR-0017 §1a). A list can be fed by several source systems — one column per
 * system (governorate: C4C, S/4HANA and SuccessFactors each hold their own code) — and every source is picked the same
 * way: connection (Connections hub) → table from its catalog → column. The values of each source are matched to the
 * list's master codes through the `code_<system>` column of the Excel template (crosswalk, §3).
 */
sap.ui.define([
	"sap/m/VBox", "sap/m/HBox", "sap/m/Label", "sap/m/Select", "sap/m/Button", "sap/m/Title", "sap/m/MessageStrip", "sap/ui/core/Item", "sap/ui/core/ListItem"
], function (VBox, HBox, Label, Select, Button, Title, MessageStrip, Item, ListItem) {
	"use strict";

	var SYS = { c4c: "c4c", hana: "erp" };

	/* Every connected source (file uploads excluded: that is the Excel origin) with its tables and columns, and which
	   column already feeds which list */
	function catalog(ctrl) {
		var R = ctrl.getOwnerComponent().getModel("refdata").getData(), S = ctrl.getOwnerComponent().getModel("sync").getData(),
			ar = ctrl.lang() === "ar", used = {}, cat = {}, conns = [];
		R.lists.forEach(function (l) { Object.keys(l.seed || {}).forEach(function (s) { used[s + ":" + l.seed[s].column] = l.code; }); });
		(ctrl.data().getProperty("/connections") || []).filter(function (c) { return c.type !== "file"; }).forEach(function (c) {
			var sys = c.system || SYS[c.type] || c.id, t = cat[c.id] = {};
			conns.push({ key: c.id, text: ar ? c.name : c.nameEn, sys: sys });
			var add = function (table, cols) {
				t[table] = { cols: {} };
				cols.forEach(function (col) {
					var full = table + "." + col.name, f = Object.keys(used).filter(function (k) { return k.split(":")[0] === sys && (k.slice(sys.length + 1) === full || k.slice(-full.length - 1) === "." + full); })[0];
					t[table].cols[col.name] = { key: col.name, en: col.label || col.name, feeds: f ? used[f] : "" };
				});
			};
			((S.catalog || {})[c.id] || []).forEach(function (table) { add(table, (S.source || {})[table] || []); });
			((c.props || {}).resources || []).forEach(function (r) { add(r.name, (r.columns || []).map(function (n) { return { name: n }; })); });
		});
		return { cat: cat, conns: conns, conn: function (k) { return conns.filter(function (c) { return c.key === k; })[0]; } };
	}

	function blank() { return { conn: "", table: "", column: "", tables: [], cols: [] }; }

	/* Is every source complete, free, and from a different system? Returns "" or an i18n hint */
	function problem(C, sources, T, taken) {
		var seen = {};
		for (var i = 0; i < sources.length; i++) {
			var s = sources[i], c = C.conn(s.conn);
			if (!s.column) { return " "; }
			var col = C.cat[s.conn][s.table].cols[s.column];
			if (col.feeds) { return T("rd.nl.colTaken", [col.feeds]); }
			if (seen[c.sys] || (taken || []).indexOf(c.sys) > -1) { return T("rd.src.sameSystem", [c.text]); }
			seen[c.sys] = 1;
		}
		return "";
	}

	/**
	 * Renders the source rows of model `m` at `path` (an array) into `box`; `onChange` runs after any change.
	 * Each row: connection → table → column, and a remove button from the second row on.
	 */
	function render(ctrl, C, m, path, box, onChange, T) {
		var rows = m.getProperty(path);
		box.destroyItems();
		rows.forEach(function (s, i) {
			var p = path + "/" + i, cat = function () { return C.cat[m.getProperty(p + "/conn")] || {}; };
			var conn = new Select({ width: "100%", forceSelection: false, selectedKey: s.conn, showSecondaryValues: true,
				items: [new ListItem({ key: "", text: "" })].concat(C.conns.map(function (c) { return new ListItem({ key: c.key, text: c.text, additionalText: c.key }); })),
				change: function (e) {
					m.setProperty(p + "/conn", e.getSource().getSelectedKey());
					m.setProperty(p + "/tables", Object.keys(cat()).sort());
					m.setProperty(p + "/table", ""); m.setProperty(p + "/column", ""); m.setProperty(p + "/cols", []);
					render(ctrl, C, m, path, box, onChange, T); onChange();
				} });
			var table = new Select({ width: "100%", forceSelection: false, selectedKey: s.table, visible: !!s.conn, textDirection: "LTR",
				items: [new Item({ key: "", text: "" })].concat((s.tables || []).map(function (t) { return new Item({ key: t, text: t }); })),
				change: function (e) {
					var t = e.getSource().getSelectedKey(), tb = cat()[t];
					m.setProperty(p + "/table", t); m.setProperty(p + "/column", "");
					m.setProperty(p + "/cols", tb ? Object.keys(tb.cols).sort() : []);
					render(ctrl, C, m, path, box, onChange, T); onChange();
				} });
			var tb = cat()[s.table] || { cols: {} };
			var column = new Select({ width: "100%", forceSelection: false, selectedKey: s.column, visible: !!s.table, showSecondaryValues: true,
				items: [new ListItem({ key: "", text: "" })].concat((s.cols || []).map(function (k) { var c = tb.cols[k];
					return new ListItem({ key: k, text: k, additionalText: c.en + (c.feeds ? " · " + T("rd.nl.hasList", [c.feeds]) : "") }); })),
				change: function (e) { m.setProperty(p + "/column", e.getSource().getSelectedKey()); onChange(i); } });
			var lbl = function (k, ctl, vis) { return new VBox({ visible: vis, items: [new Label({ text: T(k), required: true, labelFor: ctl }), ctl] }).addStyleClass("repoioRlField"); };
			box.addItem(new VBox({ items: [
				new HBox({ alignItems: "Center", justifyContent: "SpaceBetween", items: [
					new Title({ text: T("rd.src.n", [i + 1]), level: "H6" }),
					new Button({ icon: "sap-icon://decline", type: "Transparent", tooltip: T("rd.src.remove"), visible: i > 0,
						press: function () { rows.splice(i, 1); m.setProperty(path, rows); render(ctrl, C, m, path, box, onChange, T); onChange(); } })
				] }),
				lbl("rd.nl.srcSystem", conn, true), lbl("rd.nl.table", table, !!s.conn), lbl("rd.nl.column", column, !!s.table)
			] }).addStyleClass("repoioRlSrcRow"));
		});
	}

	return { catalog: catalog, blank: blank, render: render, problem: problem };
});
