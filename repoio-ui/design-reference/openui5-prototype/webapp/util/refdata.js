/*
 * Reference list Excel template and upload check (ADR-0017 §1a). In the product the template is served by
 * GET /refdata/lists/{code}/template.xlsx and the upload is checked by POST /refdata/lists/{code}/uploads on the
 * server; this module stands in for both so the prototype can show the per-row result. The hierarchy travels in
 * the same file: `parent_code` (a value of the parent list, several separated by `;`, or the value one level up)
 * and `level` (lists with levels).
 */
sap.ui.define([], function () {
	"use strict";

	var split = function (s) { return String(s || "").split(/[;,،]/).map(function (x) { return x.trim(); }).filter(Boolean); };
	var same = function (a, b) { return (a || []).slice().sort().join("|") === (b || []).slice().sort().join("|"); };

	/* The columns of a list's template */
	function columns(l) {
		var c = ["code", "name_ar", "name_en"];
		if (l.levels && l.levels.length) { c.push("level"); }
		if (l.parent || (l.levels && l.levels.length)) { c.push("parent_code"); }
		c.push("systems");
		l.systems.forEach(function (s) { c.push("code_" + s); });
		return c;
	}
	function levelOf(l, v) {
		var n = 1, cur = v, guard = 0;
		while (cur && cur.up && guard++ < 6) { n++; cur = l.values.filter(function (x) { return x.code === cur.up; })[0]; }
		return n;
	}
	/* Rows of the template: the list's current values (proposed and approved), so the owner edits and uploads the same file */
	function templateRows(l) {
		var cols = columns(l);
		return [cols].concat(l.values.filter(function (v) { return v.status !== "retired"; }).map(function (v) {
			return cols.map(function (c) {
				if (c === "code") { return v.code; }
				if (c === "name_ar") { return v.ar; }
				if (c === "name_en") { return v.en; }
				if (c === "level") { return String(levelOf(l, v)); }
				if (c === "parent_code") { return v.up || (v.parents || []).join(";"); }
				if (c === "systems") { return v.systems.join(";"); }
				var s = c.slice(5);
				return v.codes && v.codes[s] !== undefined ? v.codes[s] : "";
			});
		}));
	}

	/**
	 * Checks an uploaded matrix (first row = headers) against the list. Returns rows with result new | changed |
	 * unchanged | rejected, the reason (i18n key + args) and the value to propose.
	 * @param {object} l the list
	 * @param {array} matrix rows of cells
	 * @param {function} find (code) => list by code
	 */
	function check(l, matrix, find) {
		var head = (matrix[0] || []).map(function (h) { return String(h).trim().toLowerCase(); }),
			need = ["code", "name_ar", "name_en"], miss = need.filter(function (h) { return head.indexOf(h) < 0; });
		if (l.parent || (l.levels && l.levels.length)) { if (head.indexOf("parent_code") < 0) { miss.push("parent_code"); } }
		if (l.levels && l.levels.length && head.indexOf("level") < 0) { miss.push("level"); }
		if (miss.length) { return { error: miss }; }
		var P = l.parent ? find(l.parent) : null, lv = l.levels || [], source = l.origin === "source",
			get = function (r, h) { var i = head.indexOf(h); return i < 0 ? "" : String(r[i] === undefined ? "" : r[i]).trim(); },
			seen = {}, file = {};
		matrix.slice(1).forEach(function (r) { var c = get(r, "code"); if (c) { file[c] = { level: parseInt(get(r, "level"), 10) || 0 }; } });
		var rows = matrix.slice(1).map(function (r, i) {
			var o = { row: i + 2, code: get(r, "code"), ar: get(r, "name_ar"), en: get(r, "name_en"), parentText: get(r, "parent_code") },
				rej = function (key, args) { o.result = "rejected"; o.reason = { key: key, args: args || [] }; return o; };
			if (!o.code) { return rej("rd.err.code"); }
			if (seen[o.code]) { return rej("rd.err.dup", [seen[o.code]]); }
			seen[o.code] = o.row;
			if (!o.ar || !o.en) { return rej("rd.err.name"); }
			var ex = l.values.filter(function (v) { return v.code === o.code; })[0],
				systems = split(get(r, "systems")).map(function (s) { return s.toLowerCase(); });
			if (!systems.length) { systems = ex ? ex.systems.slice() : l.systems.slice(); }
			var badSys = systems.filter(function (s) { return l.systems.indexOf(s) < 0; });
			if (badSys.length) { return rej("rd.err.system", [badSys.join(", ")]); }
			if (ex && ex.status === "retired") { return rej("rd.err.retired"); }
			var val = { code: o.code, ar: o.ar, en: o.en, systems: systems }, codes = {};
			l.systems.forEach(function (s) { var x = get(r, "code_" + s); if (head.indexOf("code_" + s) > -1 && x !== "" && x !== o.code) { codes[s] = x; } });
			if (Object.keys(codes).length) { val.codes = codes; }
			if (lv.length) {
				var n = parseInt(get(r, "level"), 10);
				if (!(n >= 1 && n <= lv.length)) { return rej("rd.err.level", [lv.length]); }
				if (n < lv.length) { val.node = true; }
				if (n === 1 && o.parentText) { return rej("rd.err.topParent"); }
				if (n > 1) {
					var up = o.parentText, upEx = l.values.filter(function (v) { return v.code === up && v.node && v.status !== "retired"; })[0];
					if (!up || (!upEx && !(file[up] && file[up].level === n - 1))) { return rej("rd.err.up", [up || "–", n - 1]); }
					if (up === o.code) { return rej("rd.err.cycle"); }
					val.up = up;
				}
				// Codes come from the source; only grouping nodes of upper levels may be added in the file
				if (source && !ex && !val.node) { return rej("rd.err.notInSource"); }
			} else {
				if (source && !ex) { return rej("rd.err.notInSource"); }
				if (P) {
					var ps = split(o.parentText), bad = ps.filter(function (c) { return !P.values.some(function (v) { return v.code === c && v.status !== "retired"; }); });
					if (!ps.length) { return rej("rd.err.noParent", [P.en]); }
					if (bad.length) { return rej("rd.err.parent", [bad.join(", ")]); }
					val.parents = ps;
				}
			}
			o.value = val;
			if (!ex) { o.result = "new"; return o; }
			var diff = [];
			if (ex.en !== val.en || ex.ar !== val.ar) { diff.push("name"); }
			if (!same(ex.parents, val.parents) || (ex.up || "") !== (val.up || "")) { diff.push("parent"); }
			if (!same(ex.systems, val.systems)) { diff.push("systems"); }
			var cs = function (o) { return Object.keys(o || {}).sort().map(function (k) { return k + "=" + o[k]; }).join("|"); };
			if (cs(ex.codes) !== cs(val.codes)) { diff.push("codes"); }
			o.result = diff.length ? "changed" : "unchanged";
			o.diff = diff;
			return o;
		});
		var count = { "new": 0, changed: 0, unchanged: 0, rejected: 0 };
		rows.forEach(function (r) { count[r.result]++; });
		return { rows: rows, count: count };
	}

	/* A sample file for the prototype: the list's template with a few typical edits and mistakes */
	function sample(l, find) {
		var m = templateRows(l), cols = m[0], ix = function (h) { return cols.indexOf(h); }, rows = m.slice(1).filter(function (r) {
			var v = l.values.filter(function (x) { return x.code === r[0]; })[0]; return v && v.status === "approved";
		});
		var edit = rows.filter(function (r) { return !l.levels.length || r[ix("level")] === String(l.levels.length); })[0];
		if (edit) { edit[ix("name_en")] = edit[ix("name_en")] + " (renamed)"; edit[ix("name_ar")] = edit[ix("name_ar")] + " (معدّل)"; }
		var P = l.parent && find(l.parent), pv = P && P.values.filter(function (v) { return v.status === "approved"; }),
			blank = function () { return cols.map(function () { return ""; }); }, add = function (o) { var r = blank(); Object.keys(o).forEach(function (k) { if (ix(k) > -1) { r[ix(k)] = o[k]; } }); rows.push(r); };
		if (l.levels.length) {
			add({ code: "NEWCAT", name_ar: "فئة جديدة", name_en: "New category", level: "1", parent_code: "" });
			add({ code: "NEWGRP", name_ar: "مجموعة جديدة", name_en: "New group", level: "2", parent_code: "NEWCAT" });
			add({ code: "BADGRP", name_ar: "مجموعة يتيمة", name_en: "Orphan group", level: "2", parent_code: "XX" });
		} else {
			add({ code: "NEW1", name_ar: "قيمة جديدة", name_en: "New value", parent_code: pv ? pv[0].code : "" });
			if (P) { add({ code: "NEW2", name_ar: "قيمة بأم غير معروفة", name_en: "Unknown parent", parent_code: "99" }); }
		}
		add({ code: rows[0] ? rows[0][0] : "X", name_ar: "مكرر", name_en: "Duplicate" });
		add({ code: "NONAME", name_ar: "", name_en: "No Arabic name" });
		return [cols].concat(rows);
	}

	return { columns: columns, templateRows: templateRows, check: check, sample: sample };
});
