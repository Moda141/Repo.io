/* User management: users and role assignments from an Excel or CSV file (ADR-0026, openspec/changes/user-lifecycle). Mixed into
   UserManagement.controller.js (CLAUDE.md rule 18), so `this` is the page's controller; the service checks every row again. */
sap.ui.define([
	"sap/m/MessageToast", "sap/m/MessageBox", "sap/m/Dialog", "sap/m/Button", "sap/m/Text", "sap/ui/core/BusyIndicator",
	"repoio/console/util/access", "repoio/console/util/live", "repoio/console/util/tabular", "repoio/console/util/xlsxTemplate"
], function (MessageToast, MessageBox, Dialog, Button, Text, Busy, A, Live, tabular, xlsxTemplate) {
	"use strict";

	var CSV_COLS = ["employee_id", "name_ar", "name_en", "email", "mobile", "job_title_en", "job_title_ar", "team_id", "manager_email"],
		/* what each template column needs (the service checks the same) */
		COL_RULE = { employee_id: "req", name_ar: "oneName", name_en: "oneName", email: "req", mobile: "opt", job_title_en: "opt", job_title_ar: "opt", team_id: "opt", manager_email: "opt" },
		ASG_COLS = ["user_email", "role_id"];

	var splitCsv = function (l) { var out = [], cur = "", q = false; for (var i = 0; i < l.length; i++) { var c = l[i]; if (c === "\"") { q = !q; } else if (c === "," && !q) { out.push(cur.trim()); cur = ""; } else { cur += c; } } out.push(cur.trim()); return out; };

	return {
		/* Uploads take Excel (.xlsx, the first sheet) or CSV. Excel is read off the page's thread (util/tabular, a Web Worker),
		   the same reader as the source upload — ExcelJS on the page froze it on big sheets (p1 test feedback, 2026-12-07) —
		   and turned into the same rows as a CSV, so both go through one validation. The users API validates every row
		   again (ADR-0026). */
		_chooseCsv: function (fnText) {
			var that = this, inp = document.createElement("input");
			inp.type = "file"; inp.accept = ".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv";
			inp.onchange = function () {
				var f = inp.files && inp.files[0]; if (!f) { return; }
				Busy.show(0);
				var fail = function () { Busy.hide(); MessageBox.error(that.text("um.imp.badFile")); };
				if (/\.csv$/i.test(f.name)) {
					f.text().then(function (t) { Busy.hide(); fnText(f.name, t); }, fail);
					return;
				}
				f.arrayBuffer().then(function (buf) { return tabular.openXlsx(buf); })
						.then(function (x) { return x.read(x.sheets[0]); })
						.then(function (rows) {
							var width = rows.reduce(function (n, r) { return Math.max(n, r.length); }, 0),
								q = function (v) { v = String(v == null ? "" : v).trim(); return /[",\n]/.test(v) ? "\"" + v.replace(/"/g, "\"\"") + "\"" : v; };
							Busy.hide();
							fnText(f.name, rows.map(function (r) { var o = []; for (var i = 0; i < width; i++) { o.push(q(r[i])); } return o.join(","); }).join("\n"));
						}, fail);
			};
			inp.click();
		},
		/* An Excel template in the console's one look (util/xlsxTemplate): needs = what each column needs, example = a filled row */
		_template: function (sFile, sSheet, aCols, oNeeds, aExample, oChoices) {
			var that = this, T = this.text.bind(this);
			xlsxTemplate.download({ file: sFile, sheet: sSheet, rtl: this._ar(),
				columns: aCols.map(function (c, i) { return { name: c, need: oNeeds[c], needText: T("um.tpl." + oNeeds[c]), example: aExample[i], arabic: /_ar$/.test(c), choices: (oChoices || {})[c] }; }),
				guide: { sheet: T("um.tpl.sheet"), column: T("um.tpl.col"), need: T("um.tpl.need"), example: T("um.tpl.example") }
			}).then(function () { MessageToast.show(that.text("um.t.template")); }, function () { MessageToast.show(that.text("um.t.downloadFail")); });
		},
		onTemplate: function () {
			this._template("repoio-users-template.xlsx", "Users", CSV_COLS, COL_RULE,
				["M-0100", "اسم الموظف", "Employee Name", "employee.name@example.com", "+20 100 000 0000", "Job title", "المسمى الوظيفي", "t-mdm", "manager@example.com"]);
		},
		_import: function () {
			this.viewModel().setProperty("/um/imp", { rows: [], fileName: this.text("um.imp.noFile"), valid: 0, btnText: this.text("um.imp.btn", [0]) });
			this._dlg("umImportDlg").then(function (o) { o.open(); });
		},
		onImportChoose: function () { this._chooseCsv(this._parseCsv.bind(this)); },
		/* The file is checked by the users import API row by row (POST /api/v1/users/import, nothing created yet) */
		_parseCsv: function (sName, sText) {
			var that = this, vm = this.viewModel(), ar = this._ar();
			this._impText = sText;
			vm.setProperty("/um/imp", { rows: [], fileName: sName, valid: 0, btnText: this.text("um.imp.btn", [0]) });
			Busy.show(0);
			Live.importUsers(sText, false).then(function (rep) {
				Busy.hide();
				var rows = (rep.rows || []).map(function (r) {
					var e = r.errors || [];
					return { line: r.line, id: "", name: r.email, email: r.email, ok: !e.length, msg: e.length ? e.map(function (x) { return ar && x.messageAr ? x.messageAr : x.message; }).join(" · ") : that.text("um.imp.ok") };
				});
				vm.setProperty("/um/imp", { rows: rows, fileName: sName, valid: rep.valid, btnText: that.text("um.imp.btn", [rep.valid]),
					summary: that.text("um.imp.summary", [rep.total, rep.valid, rep.invalid]), state: rep.invalid ? "Warning" : "Success" });
			}).catch(function (e) { Busy.hide(); MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		/* Create the valid rows; each new account gets a temporary password, shown once here and never stored by the console */
		onImportSave: function (oEvent) {
			var that = this;
			this.onCloseDlg(oEvent);
			Busy.show(0);  // every new account gets an Argon2id hash on the server: a few hundred take a while
			Live.importUsers(this._impText || "", true).then(function (rep) {
				Busy.hide();
				that._d = that.getOwnerComponent().getModel("users").getData();
				that._idx = A.index(that._d.org);
				that._refresh();
				that._importResult(rep);
			}).catch(function (e) { Busy.hide(); MessageBox.error((e && e.detail) || that.text("p.rf.failed")); });
		},
		/* The import result as a table (p1 test feedback): each row with its outcome and, for a new account, its temporary
		   password, shown once. Download saves the same table to Excel for handing the passwords out; the console
		   keeps nothing, so the file is the only copy outside the dialog. */
		_importResult: function (rep) {
			var that = this, ar = this._ar(), rows = (rep.rows || []).map(function (r) {
				var e = r.errors || [];
				return { line: r.line, email: r.email || "", password: r.temporaryPassword || "",
					outcome: r.temporaryPassword ? that.text("um.res.created") : e.length ? e.map(function (x) { return ar && x.messageAr ? x.messageAr : x.message; }).join(" · ") : that.text("um.res.skipped"),
					state: r.temporaryPassword ? "Success" : e.length ? "Error" : "None" };
			}), created = rows.filter(function (r) { return r.password; }).length;
			sap.ui.require(["sap/m/Table", "sap/m/Column", "sap/m/ColumnListItem", "sap/m/ObjectStatus", "sap/m/MessageStrip",
				"sap/ui/model/json/JSONModel"], function (Table, Column, ColumnListItem, ObjectStatus, MessageStrip, JSONModel) {
				var oTable = new Table({ sticky: ["ColumnHeaders"], growing: true, growingThreshold: 100,
					columns: [
						new Column({ width: "4rem", header: new Text({ text: that.text("um.res.line") }) }),
						new Column({ header: new Text({ text: that.text("um.res.email") }) }),
						new Column({ width: "14rem", header: new Text({ text: that.text("um.res.password") }) }),
						new Column({ header: new Text({ text: that.text("um.res.outcome") }) })],
					items: { path: "res>/rows", template: new ColumnListItem({ cells: [
						new Text({ text: "{res>line}" }),
						new Text({ text: "{res>email}", textDirection: "LTR" }),
						new Text({ text: "{res>password}", textDirection: "LTR" }).addStyleClass("repoioMono"),
						new ObjectStatus({ text: "{res>outcome}", state: "{res>state}" })] }) } });
				var oDlg = new Dialog({
					title: that.text("um.res.title", [rep.total, created, rep.invalid]), contentWidth: "56rem", contentHeight: "60%", resizable: true,
					content: [new MessageStrip({ type: "Warning", showIcon: true, text: that.text("um.res.once") }).addStyleClass("sapUiSmallMargin"), oTable],
					buttons: [
						new Button({ text: that.text("um.res.download"), icon: "sap-icon://excel-attachment", type: "Emphasized",
							press: function () {
								var blob = tabular.writeXlsx([{ name: that.text("um.res.sheet"), rtl: ar, widths: [8, 36, 22, 50],
									rows: [[that.text("um.res.line"), that.text("um.res.email"), that.text("um.res.password"), that.text("um.res.outcome")]]
										.concat(rows.map(function (r) { return [r.line, r.email, r.password, r.outcome]; })) }]);
								var a = document.createElement("a"), url = URL.createObjectURL(blob), d = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
								a.href = url; a.download = "repoio-users-imported-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".xlsx";
								document.body.appendChild(a); a.click(); a.remove();
								setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
							} }),
						new Button({ text: that.text("common.close"), press: function () { oDlg.close(); } })],
					afterClose: function () { oDlg.destroy(); }
				});
				oDlg.setModel(new JSONModel({ rows: rows }), "res");
				that.getView().addDependent(oDlg);
				oDlg.open();
			});
		},
		onUploadAsg: function () {
			this.viewModel().setProperty("/um/asg", { rows: [], fileName: this.text("um.imp.noFile"), valid: 0, btnText: this.text("um.asg.btn", [0]) });
			this._dlg("umAsgDlg").then(function (o) { o.open(); });
		},
		onAsgTemplate: function () {
			this._template("repoio-role-assignments-template.xlsx", "Roles", ASG_COLS, { user_email: "req", role_id: "req" },
				["user@example.com", "REQUESTER"], { role_id: this._d.roles.map(function (r) { return r.id; }) });
		},
		onAsgChoose: function () {
			var that = this, d = this._d;
			this._chooseCsv(function (sName, sText) {
				var lines = sText.replace(/^﻿/, "").split(/\r?\n/).filter(function (l) { return l.trim(); }),
					head = lines.length ? splitCsv(lines[0]).map(function (h) { return h.toLowerCase(); }) : [], rows = [], seen = {};
				var missing = ASG_COLS.filter(function (c) { return head.indexOf(c) < 0; });
				if (missing.length) { MessageBox.error(that.text("um.imp.badHeader", [missing.join(", ")])); return; }
				lines.slice(1).forEach(function (l, i) {
					var v = splitCsv(l), g = function (c) { return v[head.indexOf(c)] || ""; }, mail = g("user_email").toLowerCase(), rid = g("role_id").toUpperCase(),
						u = d.users.filter(function (x) { return x.upn.toLowerCase() === mail; })[0], e = u ? that._emp(u.employee) : null, r = A.role(d, rid), err = "";
					if (!u) { err = that.text("um.asg.noUser"); } else if (A.status(d, u, e) === "left") { err = that.text("um.asg.left"); }
					else if (!r) { err = that.text("um.asg.noRole"); } else if (u.direct.indexOf(rid) > -1) { err = that.text("um.asg.has"); }
					else if (seen[mail + rid]) { err = that.text("um.asg.dupFile"); }
					seen[mail + rid] = 1;
					rows.push({ line: i + 2, user: e ? that._ename(e) : mail, role: r ? that._t(r) : rid, ok: !err, msg: err || that.text("um.imp.ok"), data: { id: u && u.employee, role: rid } });
				});
				var valid = rows.filter(function (x) { return x.ok; }).length;
				that.viewModel().setProperty("/um/asg", { rows: rows, fileName: sName, valid: valid, btnText: that.text("um.asg.btn", [valid]),
					summary: that.text("um.imp.summary", [rows.length, valid, rows.length - valid]), state: valid === rows.length ? "Success" : "Warning" });
			});
		},
		onAsgSave: function (oEvent) {
			var add = {};
			this.viewModel().getProperty("/um/asg/rows").filter(function (r) { return r.ok; }).forEach(function (r) { (add[r.data.id] = add[r.data.id] || []).push(r.data.role); });
			this.onCloseDlg(oEvent);
			this._grant(add);
		}
	};
});
