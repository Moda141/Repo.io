sap.ui.define(["repoio/console/util/saveFile"], function (saveFile) {
	"use strict";

	/* The look of every Excel template the console hands out, the same as the service's own (api/TemplateSheet.java): the first
	   sheet is what is filled and read back (column names in row 1), the second says what each column takes. */
	var FONT = "Arial", INK = "FF061235", VIOLET = "FF7C3AED", SLATE = "FF5B6472", MIST = "FFF2F0F8", LINE = "FFDCD8F3", MAX = 5000;

	function head(cell, fill, rtl) {
		cell.font = { name: FONT, size: 11, bold: true, color: { argb: "FFFFFFFF" } };
		cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
		cell.alignment = { vertical: "middle", horizontal: rtl ? "right" : "left", indent: 1 };
	}

	/* o: { file, sheet, columns: [{ name, need: "req"|"opt"|…, needText, example, arabic?, choices? }], guide: { sheet, column, need, example }, rtl } */
	function build(ExcelJS, o) {
		var wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(o.sheet, { views: [{ state: "frozen", ySplit: 1 }] }),
			last = ws.getColumn(o.columns.length).letter, filled = "COUNTA($A2:$" + last + "2)>0";
		o.columns.forEach(function (c, i) {
			var col = ws.getColumn(i + 1);
			col.width = 24;
			// cells are text: a phone or a code such as 01 keeps its zero
			col.style = { numFmt: "@", font: { name: FONT, size: 11 }, alignment: { vertical: "middle", horizontal: c.arabic ? "right" : "left", readingOrder: c.arabic ? "rtl" : "ltr", indent: 1 } };
			ws.getCell(1, i + 1).value = c.name;
			head(ws.getCell(1, i + 1), c.need === "opt" ? SLATE : VIOLET);
			ws.getCell(1, i + 1).note = c.needText;
			if (c.choices) { ws.dataValidations.add(col.letter + "2:" + col.letter + MAX, { type: "list", allowBlank: true, showErrorMessage: true, formulae: ["\"" + c.choices.join(",") + "\""] }); }
		});
		ws.getRow(1).height = 26;
		ws.autoFilter = "A1:" + last + "1";
		// lines and banding follow what is filled, so an empty row stays empty for the reader
		ws.addConditionalFormatting({ ref: "A2:" + last + MAX, rules: [
			{ type: "expression", priority: 1, formulae: ["AND(MOD(ROW(),2)=1," + filled + ")"], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: MIST } } } },
			{ type: "expression", priority: 2, formulae: [filled], style: { border: { bottom: { style: "thin", color: { argb: LINE } } } } }] });
		var g = wb.addWorksheet(o.guide.sheet, { views: [{ state: "frozen", ySplit: 1, rightToLeft: !!o.rtl }] });
		g.addRow([o.guide.column, o.guide.need, o.guide.example]);
		o.columns.forEach(function (c) { g.addRow([c.name, c.needText, c.example || ""]); });
		[26, 46, 34].forEach(function (w, i) { g.getColumn(i + 1).width = w; });
		g.eachRow(function (row, n) {
			row.eachCell(function (cell, k) {
				if (n === 1) { head(cell, INK, o.rtl); return; }
				cell.font = { name: FONT, size: 11 }; cell.numFmt = "@"; cell.alignment = { vertical: "middle", wrapText: true, horizontal: o.rtl ? "right" : "left", readingOrder: o.rtl && k === 2 ? "rtl" : "ltr", indent: 1 };
			});
		});
		g.getRow(1).height = 26;
		return wb.xlsx.writeBuffer();
	}

	return {
		build: build,
		download: function (o) {
			return new Promise(function (ok, fail) { sap.ui.require(["repoio/console/thirdparty/exceljs.min"], function () { ok(window.ExcelJS); }, fail); })
				.then(function (X) { return build(X, o); })
				.then(function (buf) { saveFile(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), o.file); });
		}
	};
});
