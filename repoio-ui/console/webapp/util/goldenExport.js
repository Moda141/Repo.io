sap.ui.define(["repoio/console/util/live", "sap/m/MessageToast", "sap/m/MessageBox"], function (Live, MessageToast, MessageBox) {
	"use strict";

	var PAGE = 500, MAX = 10000;

	/* A cell a spreadsheet reads as text: quoted, and never started as a formula */
	function cell(v) {
		var s = v === null || v === undefined ? "" : String(v);
		if (/^[=+@\-\t\r]/.test(s) && !/^[+-]?[0-9.]+$/.test(s)) { s = "'" + s; }
		return '"' + s.replace(/"/g, '""') + '"';
	}

	/* The golden records the list shows (its filters and tab), as a CSV file Excel opens: every attribute of the repository,
	   read page by page from the same API as the list, so what is masked there is masked here. */
	return {
		run: function (ctl, domain, params, cols, count) {
			if (!params || !count) { MessageToast.show(ctl.text("gr.t.exportNone")); return Promise.resolve(); }
			var vm = ctl.viewModel(), take = Math.min(count, MAX), rows = [];
			vm.setProperty("/gr/exporting", true);
			function next() {
				if (rows.length >= take) { return Promise.resolve(); }
				return Live.goldenPage(domain, Object.assign({}, params, { offset: rows.length, limit: Math.min(PAGE, take - rows.length) })).then(function (r) {
					rows = rows.concat(r.rows);
					return r.rows.length ? next() : null;
				});
			}
			return next().then(function () {
				var head = [ctl.text("gr.f.id"), ctl.text("gr.f.name")].concat(cols.map(function (a) { return a.label || a.name; })),
					body = rows.map(function (r) { return [r.id, r.name].concat(cols.map(function (a) { return ctl._val(r, a.name); })).map(cell).join(","); }),
					a = document.createElement("a"), url = URL.createObjectURL(new Blob(["\ufeff" + [head.map(cell).join(",")].concat(body).join("\r\n")], { type: "text/csv" }));
				a.href = url; a.download = domain + "-golden-records.csv"; a.click();
				setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
				if (count > MAX) { MessageBox.information(ctl.text("gr.t.exportPart", [ctl.fmt.num(rows.length), ctl.fmt.num(count)])); }
				else { MessageToast.show(ctl.text("gr.t.export", [ctl.fmt.num(rows.length)])); }
			}).catch(function (e) { MessageBox.error((e && e.detail) || ctl.text("p.rf.failed")); })
				.then(function () { vm.setProperty("/gr/exporting", false); });
		}
	};
});
