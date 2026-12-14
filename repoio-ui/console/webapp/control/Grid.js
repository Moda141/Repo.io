/*
 * Grid — the console's list table: a sap.ui.table grid (only the rows on screen are drawn, Fiori's grid table) with
 * the defaults every list page wants, so a page declares only its columns.
 *
 * - Height follows the data and the page: as many rows as there are, up to what fits in the page's height
 *   (util/gridFit; then it scrolls); an empty table keeps
 *   emptyRows of height so its "no data" message is shown whole and at one size on every page (Spot).
 * - noDataText shows as an illustrated message (Fiori's empty state).
 * - press: a click on a row (not on a link, button or field in it) or on its navigation arrow (rowNav). The handler
 *   gets the row's binding context as the "rowContext" parameter (BaseController.rowContext reads it).
 * - Multi selection with mode="MultiSelect" (sap.m.Table's name), selectionChange fired as sap.m.Table fires it, and
 *   getSelectedItems() / removeSelections() as on sap.m.Table, so a page's selection code keeps working.
 */
sap.ui.define([
	"sap/ui/table/Table",
	"sap/ui/table/TableRenderer",
	"sap/ui/table/rowmodes/Fixed",
	"sap/ui/table/RowAction",
	"sap/ui/table/RowActionItem",
	"sap/m/IllustratedMessage",
	"repoio/console/util/gridFit"
], function (Table, TableRenderer, Fixed, RowAction, RowActionItem, IllustratedMessage, GridFit) {
	"use strict";

	var INTERACTIVE = ["sap.m.Link", "sap.m.Button", "sap.m.InputBase", "sap.m.CheckBox", "sap.m.Switch", "sap.m.Select", "sap.m.ComboBoxBase",
		"sap.m.SegmentedButton", "sap.m.RatingIndicator", "sap.m.MenuButton"];

	var Grid = Table.extend("repoio.console.control.Grid", {
		metadata: {
			properties: {
				/** "MultiSelect" turns on multi selection (sap.m.Table's name); "None" (default) has none. */
				mode: { type: "string", defaultValue: "None" },
				maxRows: { type: "int", defaultValue: 15 },
				emptyRows: { type: "int", defaultValue: 7 },
				/** Height of a row's content in px; 0 keeps the theme's. Two-line cells want about 52. */
				rowHeight: { type: "int", defaultValue: 0 },
				noDataText: { type: "string", defaultValue: "" },
				/** A navigation arrow at the end of each row, firing press. */
				rowNav: { type: "boolean", defaultValue: false }
			},
			events: {
				press: { parameters: { rowContext: { type: "object" }, row: { type: "object" } } },
				selectionChange: { parameters: { listItems: { type: "object[]" } } }
			}
		},
		renderer: TableRenderer,

		init: function () {
			Table.prototype.init.apply(this, arguments);
			this.addStyleClass("repoioGrid");
			this.setEnableColumnReordering(false);
			this.setSelectionMode("None");
			this._fixed = new Fixed({ rowCount: this.getEmptyRows() });
			this.setRowMode(this._fixed);
			this.attachCellClick(this._onCellClick, this);
			this.attachRowSelectionChange(function () {
				if (!this._quietSel) { this.fireSelectionChange({ listItems: this.getSelectedItems() }); }
			}, this);
			GridFit.attach(this, this.getEmptyRows());
		},

		setMode: function (s) {
			this.setProperty("mode", s, true);
			Table.prototype.setSelectionMode.call(this, s === "MultiSelect" ? "MultiToggle" : s === "SingleSelect" || s === "SingleSelectLeft" ? "Single" : "None");
			return this;
		},

		setNoDataText: function (s) {
			this.setProperty("noDataText", s, true);
			// one message, its title changed with the text (a bound text changes often)
			if (!this._empty) {
				// the page's own text only: the default "Try adjusting your search" was wrong on a list that is simply empty
				this._empty = new IllustratedMessage({ illustrationType: "sapIllus-NoEntries", illustrationSize: "Spot", enableDefaultTitleAndDescription: false });
				this.setNoData(this._empty);
			}
			this._empty.setTitle(s);
			return this;
		},

		setRowHeight: function (n) {
			this.setProperty("rowHeight", n, true);
			if (n > 0) { this._fixed.setRowContentHeight(n); }
			return this;
		},

		setRowNav: function (b) {
			this.setProperty("rowNav", b, true);
			if (b && !this.getRowActionTemplate()) {
				var that = this;
				this.setRowActionCount(1);
				this.setRowActionTemplate(new RowAction({ items: [new RowActionItem({ type: "Navigation", press: function (e) {
					var row = e.getParameter("row");
					that.firePress({ rowContext: row && row.getRowBindingContext(), row: row });
				} })] }));
			}
			return this;
		},

		/** When every visible column has a fixed width, the widest one takes the rest of the row (no empty strip beside
		    the columns), and gives way first when the row is too narrow. */
		_fill: function () {
			var cols = this.getColumns().filter(function (c) { return c.getVisible(); });
			if (!cols.length || cols.some(function (c) { return !c.getWidth() || c.getWidth() === "auto"; })) { return; }
			var px = function (w) { var n = parseFloat(w); return /rem$/.test(w) ? n * 16 : /px$/.test(w) ? n : 0; },
				widest = cols.reduce(function (a, c) { return px(c.getWidth()) > px(a.getWidth()) ? c : a; }, cols[0]);
			// it may shrink (to 15rem at most) so the other columns fit before a horizontal scroll is needed
			widest.setMinWidth(Math.min(Math.round(px(widest.getWidth())) || 160, 240));
			widest.setWidth("");
		},

		onBeforeRendering: function () {
			this._fill();
			return Table.prototype.onBeforeRendering && Table.prototype.onBeforeRendering.apply(this, arguments);
		},

		onAfterRendering: function () {
			if (Table.prototype.onAfterRendering) { Table.prototype.onAfterRendering.apply(this, arguments); }
			var d = this.getDomRef(), that = this;
			if (d && !d.__repoioDown) {
				// cellClick does not say what was clicked inside the cell: remember it, to leave links and buttons alone
				d.__repoioDown = true;
				d.addEventListener("pointerdown", function (e) { that._down = e.target; }, true);
			}
		},

		_onCellClick: function (e) {
			var c = e.getParameter("rowBindingContext"), cell = e.getParameter("cellControl");
			if (!c || !this.hasListeners("press")) { return; }
			// a click on a control that acts on its own (a link, a button, a field) is that control's
			var src = cell, el = this._down;
			this._down = null;
			if (el && el.closest && el.closest("a,button,input,textarea,select,[role='button'],[role='link'],[role='checkbox'],[role='switch']")) { return; }
			if (src && INTERACTIVE.some(function (t) { return src.isA(t); })) { return; }
			this.firePress({ rowContext: c });
		},

		/* ---------- sap.m.Table's selection API, for the pages' selection code ---------- */
		getSelectedItems: function () {
			var that = this;
			return this.getSelectedIndices().map(function (i) {
				var c = that.getContextByIndex(i);
				return { getBindingContext: function () { return c; }, getBindingContextPath: function () { return c && c.getPath(); },
					getSelected: function () { return true; } };
			}).filter(function (x) { return !!x.getBindingContext(); });
		},
		getSelectedContexts: function () { return this.getSelectedItems().map(function (x) { return x.getBindingContext(); }); },
		removeSelections: function () {
			this._quietSel = true;
			this.clearSelection();
			this._quietSel = false;
			return this;
		}
	});

	return Grid;
});
