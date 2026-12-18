sap.ui.define([], function () {
	"use strict";
	/* The console data layer's formatting and shapes that need no state: names, dates, payload paths, audit rows
	   (split from util/live.js, CLAUDE.md rule 18). */

	var PLURAL = function (d) { return d + "s"; },
		ICON = { customer: "sap-icon://customer", vendor: "sap-icon://supplier", product: "sap-icon://product", author: "sap-icon://employee-pane",
			employee: "sap-icon://employee", store: "sap-icon://retail-store" },
		COLOR = { customer: "#0070F2", vendor: "#C35500", product: "#7858FF", author: "#188918", employee: "#D20A0A", store: "#0F828F" },
		NAME = { customer: ["العملاء", "Customer"], vendor: ["الموردون", "Vendor"], product: ["المنتجات", "Product"],
			employee: ["الموظفون", "Employee"] },
		NAME_FIELD = { product: "title" },
		SOURCE_NAMES = { c4c: "SAP C4C", excel: "Excel", steward: "Change request", erp: "SAP ERP", s4: "SAP S/4HANA" },
		SOURCE_TYPES = { c4c: "OData v2 (pull)", excel: "CSV / Excel upload", steward: "Change request", erp: "SAP ERP", s4: "OData (pull)" };

	function pad(n) { return (n < 10 ? "0" : "") + n; }
	function nowText() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
	function day(iso) { return iso ? String(iso).slice(0, 10) : ""; }
	function minute(iso) { return iso ? String(iso).replace("T", " ").slice(0, 16) : ""; }
	function snake(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(); }
	function sourceOf(key) { return key ? String(key).split(":")[0] : ""; }

	// quality scores are percentages (0–100) from the stream; one decimal
	function pct(x) { return x === null || x === undefined ? null : Math.round(x * 10) / 10; }
	function qState(q) { return q === null ? "None" : q >= 90 ? "Success" : q >= 75 ? "Warning" : "Error"; }

	/* The domain schema as the template studio's field definitions: scalar fields, the address, and tables for arrays */
	function schemaGroups(sc, label, B) {
		var req = sc.required || [], main = [], address = [], tables = [];
		var type = function (p) {
			if (p.type === "array") { return p.items && p.items.type === "object" ? "array" : "text"; }
			if (p.format === "email") { return "email"; }
			if (/\+\[1-9\]|01|\^0/.test(p.pattern || "") && /phone|mobile|whatsapp/i.test(p.description || p.title || "phone")) { return "phone"; }
			return (p.maxLength || 0) > 200 ? "longtext" : "text";
		};
		Object.keys(sc.properties || {}).forEach(function (k) {
			var p = sc.properties[k];
			if (p.readOnly) { return; }
			if (p.type === "object" && p.properties) {
				Object.keys(p.properties).forEach(function (c) { address.push({ path: k + "." + c, en: label(c), ar: label(c), type: type(p.properties[c]), required: (p.required || []).indexOf(c) > -1, src: {} }); });
				return;
			}
			var f = { path: k, en: label(k), ar: label(k), type: type(p), required: req.indexOf(k) > -1, src: {}, cls: p["x-repoio-classification"] || "" };
			if (f.type === "array") {
				var ip = (p.items || {}).properties || {}, ir = (p.items || {}).required || [];
				f.columns = Object.keys(ip).map(function (c) { return { path: c, en: label(c), ar: label(c), type: "text", required: ir.indexOf(c) > -1, src: {} }; });
				f.unique = p["x-repoio-unique"] || [];
				tables.push(f);
			} else { main.push(f); }
		});
		return [{ key: "identity", en: B.getText("p.group.main"), ar: B.getText("p.group.main"), fields: main }]
			.concat(address.length ? [{ key: "address", en: label("address"), ar: label("address"), fields: address }] : [])
			.concat(tables.length ? [{ key: "tables", en: B.getText("p.group.tables"), ar: B.getText("p.group.tables"), fields: tables }] : []);
	}

	function initials(s) { return String(s).split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join(""); }

	/* The payload as template paths: address children as "address.city" */
	function flat(p) {
		var out = {};
		Object.keys(p || {}).forEach(function (k) {
			if (k === "address" && p[k] && typeof p[k] === "object") { Object.keys(p[k]).forEach(function (c) { out["address." + c] = p[k][c]; }); } else { out[k] = p[k]; }
		});
		return out;
	}
	function nest(v) {
		var out = {};
		Object.keys(v || {}).forEach(function (k) {
			var x = v[k];
			if (x === "" || x === null || x === undefined || (Array.isArray(x) && !x.length)) { return; }
			if (Array.isArray(x)) { x = x.filter(function (r) { return r !== null && r !== ""; }).map(function (r) { if (r && typeof r === "object") { var o = {}; Object.keys(r).forEach(function (c) { if (c[0] !== "_" && r[c] !== "" && r[c] !== null) { o[c] = r[c]; } }); return o; } return r; }); }
			if (k.indexOf("address.") === 0) { out.address = out.address || {}; out.address[k.slice(8)] = x; } else if (k.indexOf("c:") !== 0) { out[k] = x; }
		});
		return out;
	}
	function tplId(d, type) { return "MODEL_" + String(d).toUpperCase() + "_" + String(type || "create").toUpperCase(); }

	/* A control-plane timestamp (UTC with offset) in the browser's time, as the pages show dates */
	function local(iso) {
		var t = new Date(iso);
		if (isNaN(t)) { return String(iso || "").replace("T", " ").slice(0, 19); }
		var z = function (n) { return ("0" + n).slice(-2); };
		return t.getFullYear() + "-" + z(t.getMonth() + 1) + "-" + z(t.getDate()) + " " + z(t.getHours()) + ":" + z(t.getMinutes()) + ":" + z(t.getSeconds());
	}
	function dur(a, b) {
		var s = Math.max(0, Math.round((Date.parse(b.replace(" ", "T") + "Z") - Date.parse(a.replace(" ", "T") + "Z")) / 1000));
		return s < 60 ? s + " s" : Math.floor(s / 60) + " min " + (s % 60) + " s";
	}

	/* A short stable id for an Airflow run id (the run page's address) */
	function hash8(t) {
		var h = 2166136261;
		for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
		return ("0000000" + h.toString(16)).slice(-8).toUpperCase();
	}

	function audit(e) {
		var area = e.area === "access" ? "auth" : e.area === "request" ? "data" : "data";
		return { at: String(e.at || "").replace(" ", "T").slice(0, 19), actor: e.actor, area: area, action: e.area === "access" ? e.action : "update",
			type: e.area === "access" ? "session" : e.area === "request" ? "request" : "record", object: e.object, en: (e.action || "") + (e.detail ? " · " + e.detail : ""),
			ar: (e.action || "") + (e.detail ? " · " + e.detail : ""), ip: "", result: e.success === false ? "failed" : "ok" };
	}

	/* A record or source row as snake_case columns (address flattened), the way the record page names attributes */
	function flatten(o) {
		var out = {}, skip = { masterId: 1, sourceKeys: 1, qualityScore: 1, status: 1, ruleVersion: 1, modelVersion: 1, version: 1, createdAt: 1, changedAt: 1, masked: 1,
			sourceKey: 1, sourceSystem: 1, sourceId: 1, receivedAt: 1, dqFailures: 1, method: 1, linkedAt: 1, mergedInto: 1 };
		Object.keys(o || {}).forEach(function (k) {
			if (skip[k]) { return; }
			var v = o[k];
			if (k === "address" && v && typeof v === "object") { Object.keys(v).forEach(function (c) { out[snake(c)] = v[c] === null ? "" : v[c]; }); return; }
			if (Array.isArray(v)) { out[snake(k)] = v.map(function (e) { return e && typeof e === "object" ? Object.values(e).filter(Boolean).join(" / ") : e; }).join(", "); return; }
			out[snake(k)] = v === null || v === undefined ? "" : v;
		});
		return out;
	}

	return { PLURAL: PLURAL, ICON: ICON, COLOR: COLOR, NAME: NAME, NAME_FIELD: NAME_FIELD, SOURCE_NAMES: SOURCE_NAMES, SOURCE_TYPES: SOURCE_TYPES, pad: pad, nowText: nowText, day: day, minute: minute, snake: snake, sourceOf: sourceOf, pct: pct, qState: qState, schemaGroups: schemaGroups, initials: initials, flat: flat, nest: nest, tplId: tplId, local: local, dur: dur, hash8: hash8, audit: audit, flatten: flatten };
});
