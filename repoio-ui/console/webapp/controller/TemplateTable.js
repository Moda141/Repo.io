/* Fields that hold rows (openspec/changes/request-tables): the columns an author defines, a table's settings in the studio, and
   the table or cards a requester fills. Mixed into TemplateStudio.controller.js, which the request form extends (CLAUDE.md
   rule 18), so `this` is the page's controller. */
sap.ui.define([
	"repoio/console/util/templates", "sap/ui/model/json/JSONModel",
	"sap/m/VBox", "sap/m/HBox", "sap/m/FlexBox", "sap/m/Title", "sap/m/Text", "sap/m/Label", "sap/m/Link", "sap/m/Button", "sap/m/Input", "sap/m/Select",
	"sap/m/MultiComboBox", "sap/m/StepInput", "sap/m/CheckBox", "sap/m/Table", "sap/m/Column", "sap/m/ColumnListItem", "sap/m/Toolbar", "sap/m/ToolbarSpacer",
	"sap/m/ObjectStatus", "sap/m/Panel", "sap/m/Dialog", "sap/ui/core/Item", "sap/ui/layout/Grid"
], function (Tpl, JSONModel, VBox, HBox, FlexBox, Title, Text, Label, Link, Button, Input, Select, MultiComboBox, StepInput, CheckBox, Table, Column, ColumnListItem,
	Toolbar, ToolbarSpacer, ObjectStatus, Panel, Dialog, Item, Grid) {
	"use strict";

	var clone = Tpl.clone, MOST = 20, TYPES = ["text", "number", "date", "bool", "ref"],
		bare = function (o) { return Object.assign({ renderType: "Bare" }, o || {}); };

	return {
		/* A row was added or removed: drawn again, and the request form counts and saves */
		_rowsChanged: function () { this._renderPreview(); if (this._progress) { this._progress(); } },

		/* ---------- the author defines the columns ---------- */
		_columnsRow: function (c, editable) {
			var that = this, names = (c.columns || []).map(function (x) { return that._ar() ? x.ar : x.en; }).join(that._ar() ? "، " : ", ");
			return this._row(this.text("ts.col.title"), new VBox(bare({ items: [new Text({ text: names || this.text("ts.col.none") }),
				new Button({ text: this.text("ts.col.edit"), icon: "sap-icon://edit", type: "Transparent", enabled: editable, press: function () { that._editColumns(c); } })] })), "", true);
		},
		_editColumns: function (c) {
			var that = this, blank = function () { return { path: "", en: "", ar: "", type: "text", list: "", required: false }; },
				m = new JSONModel({ rows: (c.columns && c.columns.length ? clone(c.columns) : [blank()]).map(function (x) { return Object.assign(blank(), x); }), ok: false, lists: this._bindableLists(),
					types: TYPES.map(function (k) { return { key: k, text: that.text("ts.t." + k) }; }) }),
				check = function () {
					var r = m.getProperty("/rows");
					m.setProperty("/ok", r.length > 0 && r.length <= MOST && r.every(function (x) { return x.en.trim() && x.ar.trim() && (x.type !== "ref" || x.list); }));
				},
				table = new Table({ fixedLayout: false,
					headerToolbar: new Toolbar({ style: "Clear", content: [new ToolbarSpacer(), new Button({ text: this.text("ts.col.add"), icon: "sap-icon://add", enabled: "{= ${col>/rows}.length < " + MOST + " }",
						press: function () { m.setProperty("/rows", m.getProperty("/rows").concat([blank()])); check(); } })] }),
					columns: ["ts.cf.nameAr", "ts.cf.nameEn", "ts.cf.type", "ts.cf.list"].map(function (k) { return new Column({ header: new Label({ text: that.text(k), required: k !== "ts.cf.list" }) }); })
						.concat([new Column({ width: "6rem", header: new Text({ text: this.text("ts.p.colReq") }) }), new Column({ width: "3rem", header: new Text({ text: "" }) })]),
					items: { path: "col>/rows", templateShareable: false, template: new ColumnListItem({ cells: [
						new Input({ value: "{col>ar}", textDirection: "RTL", valueLiveUpdate: true, maxLength: 80 }), new Input({ value: "{col>en}", textDirection: "LTR", valueLiveUpdate: true, maxLength: 80 }),
						new Select({ width: "100%", selectedKey: "{col>type}", items: { path: "col>/types", templateShareable: false, template: new Item({ key: "{col>key}", text: "{col>text}" }) } }),
						new Select({ width: "100%", forceSelection: false, visible: "{= ${col>type} === 'ref' }", selectedKey: "{col>list}", items: { path: "col>/lists", templateShareable: false, template: new Item({ key: "{col>key}", text: "{col>text}" }) } }),
						new CheckBox({ selected: "{col>required}" }),
						new Button({ icon: "sap-icon://delete", type: "Transparent", tooltip: this.text("ts.col.remove"), press: function (e) {
							var i = Number(e.getSource().getBindingContext("col").getPath().split("/").pop());
							m.setProperty("/rows", m.getProperty("/rows").filter(function (x, n) { return n !== i; })); check();
						} })] }) } }),
				dlg = new Dialog({ title: this.text("ts.col.of", [this._ar() ? c.ar : c.en]), contentWidth: "60rem", draggable: true, resizable: true, content: [new Text({ text: this.text("ts.col.intro") }).addStyleClass("repoioMuted sapUiSmallMargin"), table],
					beginButton: new Button({ text: this.text("gr.ok"), type: "Emphasized", enabled: "{col>/ok}", press: function () { that._saveColumns(c, m.getProperty("/rows")); dlg.close(); } }),
					endButton: new Button({ text: this.text("common.cancel"), press: function () { dlg.close(); } }), afterClose: function () { dlg.destroy(); } });
			m.attachPropertyChange(check);
			dlg.setModel(m, "col");
			this.getView().addDependent(dlg);
			check();
			dlg.open();
		},
		/* A column keeps its key for ever: rows already sent are read by it. The form's settings lose the columns that are gone. */
		_saveColumns: function (c, rows) {
			var used = rows.map(function (x) { return x.path; }).filter(Boolean), that = this;
			c.columns = rows.map(function (x) {
				var o = { path: x.path, en: x.en.trim(), ar: x.ar.trim(), type: x.type }, k, n = 2;
				if (!o.path) {
					k = that._keyFrom(o.en); o.path = k;
					while (used.indexOf(o.path) > -1) { o.path = k + n++; }
					used.push(o.path);
				}
				if (x.type === "ref") { o.list = x.list; }
				if (x.required) { o.required = true; }
				return o;
			});
			this.S.fields(this._w).forEach(function (f) {
				if (f.cfg.path !== "c:" + c.key) { return; }
				delete f.cfg.columns;
				if (f.cfg.unique) { f.cfg.unique = f.cfg.unique.filter(function (u) { return used.indexOf(u) > -1; }); if (!f.cfg.unique.length) { delete f.cfg.unique; } }
			});
			this._pv = null;
			this.S.setCustom(this._w.customFields, this._w.sections);
			this._changed();
			this._readLists();
			this._renderCanvas();
			this._renderProps();
		},

		/* ---------- a table's settings in the studio ---------- */
		_propsTable: function (c, d, editable) {
			var that = this, items = [new Title({ text: this.text("ts.p.table"), level: "H5" })];
			items.push(new HBox(bare({ items: [
				this._row(this.text("ts.p.minRows"), new StepInput({ min: d.minItems || 0, max: 20, value: c.minRows || 0, enabled: editable, width: "100%", change: function (e) { c.minRows = e.getParameter("value"); that._changed(true); that._renderCanvas(); } }),
					d.minItems ? this.text("ts.p.minSchema", [d.minItems]) : ""),
				this._row(this.text("ts.p.maxRows"), new StepInput({ min: 0, max: 50, value: c.maxRows || 0, enabled: editable, width: "100%", change: function (e) { var v = e.getParameter("value"); if (v) { c.maxRows = v; } else { delete c.maxRows; } that._changed(true); that._renderCanvas(); } }),
					this.text("ts.p.maxHint"))
			] })).addStyleClass("repoioTsTwo"));
			items.push(this._row(this.text("ts.p.unique"), new MultiComboBox({ width: "100%", editable: editable, selectedKeys: c.unique || [],
				items: (d.columns || []).map(function (col) { return new Item({ key: col.path, text: that.L(col.path, c.path) }); }),
				selectionFinish: function (e) { var k = e.getSource().getSelectedKeys(); if (k.length) { c.unique = k; } else { delete c.unique; } that._changed(true); that._renderCanvas(); } }), this.text("ts.p.uniqueHint")));
			// Columns: start from the schema's columns; the template may hide optional ones and tighten the rest
			var cols = this.S.columns(c), colBox = new VBox(bare()).addStyleClass("repoioTsCols2");
			var sync = function () { c.columns = cols.filter(function (x) { return x._on !== false; }).map(function (x) { var o = clone(x); delete o._on; return o; }); that._changed(true); that._renderCanvas(); };
			(d.columns || []).forEach(function (sc) {
				var col = cols.filter(function (x) { return x.path === sc.path; })[0];
				if (!col) { col = { path: sc.path, _on: false }; cols.push(col); }
				var ws = that.S.widgets(sc.path, c.path);
				colBox.addItem(new VBox(bare({ items: [
					new CheckBox({ text: that.L(sc.path, c.path) + (sc.required ? " *" : ""), selected: col._on !== false, enabled: editable && !sc.required, tooltip: sc.required ? that.text("ts.p.colSchemaReq") : "",
						select: function (e) { col._on = e.getParameter("selected"); sync(); } }).addStyleClass("repoioTsColName"),
					new FlexBox(bare({ wrap: "Wrap", alignItems: "Center", items: [
						new Select({ width: "11rem", enabled: editable && ws.length > 1, selectedKey: col.widget || ws[0], items: ws.map(function (x) { return new Item({ key: x, text: that.text("ts.w." + x) }); }),
							change: function (e) { var k = e.getSource().getSelectedKey(); if (k === ws[0]) { delete col.widget; } else { col.widget = k; } sync(); } }),
						new CheckBox({ text: that.text("ts.p.colReq"), selected: !!(sc.required || col.required), enabled: editable && !sc.required, select: function (e) { if (e.getParameter("selected")) { col.required = true; } else { delete col.required; } sync(); } }),
						sc.parent ? new CheckBox({ text: that.text("ts.p.colCascade", [that.L(sc.parent, c.path)]), selected: !!col.cascade, enabled: editable, select: function (e) { if (e.getParameter("selected")) { col.cascade = true; } else { delete col.cascade; } sync(); } }) : new Text({ visible: false })
					] })).addStyleClass("repoioTsColOpts")
				].concat(sc.list || sc.enum ? [that._listSource(sc)] : []) })).addStyleClass("repoioTsColRow" + (col._on === false ? " repoioTsColOff" : "")));
			});
			items.push(new Label({ text: this.text("ts.p.columns") }));
			items.push(colBox);
			items.push(new Text({ text: this.text("ts.p.tableRule") }).addStyleClass("repoioMuted repoioTsPropHint"));
			return new VBox(bare({ items: items })).addStyleClass("repoioTsPropGroup");
		},

		/* ---------- the table a requester fills ---------- */
		/* An array as an editable table: a row per item, a cell per column, rows added and removed within the limits.
		   An existing row (pre-filled) is never deleted: removing it marks the sales area to be blocked. */
		_table: function (c, d, lang) {
			var that = this, rows = this._pv[c.path] = this._pv[c.path] || [], cols = this.S.columns(c),
				live = rows.filter(function (r) { return !r._block; }).length, full = c.maxRows && live >= c.maxRows;
			var tbl = new Table({ fixedLayout: false, noDataText: this._pt("ts.pv.noRows"),
				headerToolbar: new Toolbar({ style: "Clear", content: [
					new Text({ text: this._pt("ts.pv.rows", [live]) + (c.minRows || c.maxRows ? " · " + this._pt("ts.pv.limits", [c.minRows || 0, c.maxRows || "∞"]) : "") }).addStyleClass("repoioMuted"),
					new ToolbarSpacer(),
					new Button({ text: this._pt("ts.pv.addRow"), icon: "sap-icon://add", enabled: !c.readonly && !full, press: function () { rows.push({}); that._rowsChanged(); } })
				] }),
				columns: cols.map(function (col) {
					var cd = that.S.def(col.path, c.path) || {};
					return new Column({ header: new Label({ text: that.L(col.path, c.path, lang), required: !!(cd.required || col.required), wrapping: true }), minScreenWidth: "", demandPopin: false });
				}).concat([new Column({ width: "8rem", hAlign: "End", header: new Text({ text: "" }) })])
			}).addStyleClass("repoioTsPvTable");
			rows.forEach(function (r, i) {
				var cells = cols.map(function (col) {
					var cd = that.S.def(col.path, c.path) || {};
					// A blocked row, and the key of an existing row, are shown as text: the key identifies the line to the source system
					if (r._block || (r._existing && (c.unique || []).indexOf(col.path) >= 0)) { return new Text({ text: cd.list ? that._valText(cd.list, r[col.path], lang) : (r[col.path] || "") }); }
					return that._ctl(Object.assign({}, col, { readonly: c.readonly }), cd, r, lang, c.path);
				});
				var act = r._existing
					? (r._block ? new VBox(bare({ items: [new ObjectStatus({ text: that._pt("ts.pv.willBlock"), state: "Warning", icon: "sap-icon://locked" }),
						new Link({ text: that._pt("ts.pv.undo"), press: function () { delete r._block; that._renderPreview(); } })] }))
						: new Button({ icon: "sap-icon://locked", type: "Transparent", tooltip: that._pt("ts.pv.blockRow"), enabled: !c.readonly, press: function () { r._block = true; that._renderPreview(); } }))
					: new Button({ icon: "sap-icon://delete", type: "Transparent", tooltip: that._pt("ts.pv.removeRow"), enabled: !c.readonly, press: function () { rows.splice(i, 1); that._rowsChanged(); } });
				tbl.addItem(new ColumnListItem({ cells: cells.concat([act]), highlight: r._block ? "Warning" : r._existing ? "None" : "Information" }));
			});
			return tbl;
		},
		_cards: function (c, d, lang) {
			var that = this, rows = this._pv[c.path] = this._pv[c.path] || [], cols = this.S.columns(c), full = c.maxRows && rows.length >= c.maxRows;
			var box = new VBox(bare()).addStyleClass("repoioTsPvCards");
			rows.forEach(function (r, i) {
				var g = new Grid({ defaultSpan: "XL4 L4 M6 S12", hSpacing: 1, vSpacing: 0.5 });
				cols.forEach(function (col) {
					var cd = that.S.def(col.path, c.path) || {};
					g.addContent(new VBox(bare({ items: [new Label({ text: that.L(col.path, c.path, lang), required: !!(cd.required || col.required) }), that._ctl(col, cd, r, lang, c.path)] })));
				});
				box.addItem(new Panel({ headerToolbar: new Toolbar({ style: "Clear", content: [new Title({ text: that._pt("ts.pv.item", [i + 1]), level: "H6" }), new ToolbarSpacer(),
					new Button({ icon: "sap-icon://delete", type: "Transparent", enabled: !c.readonly, press: function () { rows.splice(i, 1); that._rowsChanged(); } })] }), content: [g] }).addStyleClass("repoioTsPvCard"));
			});
			box.addItem(new Button({ text: this._pt("ts.pv.addRow"), icon: "sap-icon://add", enabled: !c.readonly && !full, press: function () { rows.push({}); that._rowsChanged(); } }));
			return box;
		}
	};
});
