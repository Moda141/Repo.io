/* Source table page: the columns its links bring from the other source tables (openspec/changes/source-table-model-view
   §6), in the Columns list, the data preview and the data model window. Read after the page shows, only when a link
   brings some; the table's own columns never wait for them. Mixed into Table.controller.js. */
sap.ui.define(["repoio/console/util/api"], function (api) {
	"use strict";

	return {
		_lcBrings: function (t) {
			return this._mv.links.filter(function (l) { return l.from.domain === t.domain && l.from.source === t.source && (l.bring || []).length; });
		},
		/* The linked columns of a table with its latest records completed by them; null when no link brings any */
		_lcRead: function (t) {
			return this._lcBrings(t).length ? api.get("api/v1/source-associations/columns", { domain: t.domain, source: t.source }) : Promise.resolve(null);
		},
		_lcSource: function (t) { var s = this.data().getProperty("/sources/" + t.source); return (s && s.name) || t.source; },
		/* A table's entry with the linked columns added after its own */
		_lcWith: function (X, r) {
			if (!r || !r.columns.length) { return X; }
			var that = this, cols = r.columns.map(function (c) {
				return { key: false, en: c.field, ar: c.field, name: c.key, tech: c.field, from: that._lcSource(c.table) + " \u00b7 raw." + c.table.domain, type: "Text", notNull: false,
					pii: c.sensitivity !== "none", semantic: "none", nullPct: c.filled === null ? 0 : 100 - c.filled, usedIn: [] };
			}), all = X.columns.concat(cols);
			return Object.assign({}, X, { columns: all, sample: r.rows.map(function (row) {
				var o = {};
				all.forEach(function (c) { o[c.name] = row[c.name] === undefined || row[c.name] === null ? "" : row[c.name]; });
				return o;
			}) });
		},
		/* The page's own table: read again when it opens and when a link is saved or removed */
		_lcLoad: function () {
			var that = this, mv = this._mv, vm = this.viewModel(), T = this.text.bind(this), base = this._Xown;
			if (!base) { return; }
			vm.setProperty("/tb/lcNote", "");
			vm.setProperty("/tb/lcBusy", this._lcBrings(mv.me).length > 0);
			this._lcRead(mv.me).then(function (r) {
				if (that._mv !== mv || that._Xown !== base) { return; }
				vm.setProperty("/tb/lcBusy", false);
				that._lcShow(that._lcWith(base, r));
				vm.setProperty("/tb/lcNote", ((r || {}).links || []).map(function (l) {
					var name = that._lcSource(l.table);
					return l.state !== "ok" ? T("lc." + l.state, [name]) : l.several ? T("lc.several", [l.several, r.sampled, name]) : !l.linked ? T("lc.none", [name, r.sampled]) : "";
				}).filter(Boolean).join("\n"));
			}, function (e) {
				if (that._mv !== mv) { return; }
				vm.setProperty("/tb/lcBusy", false);
				vm.setProperty("/tb/lcNote", api.message(e, that.lang() === "ar"));
			});
		},
		_lcShow: function (X) {
			if (X.columns.length === this._X.columns.length && X === this._X) { return; }
			this._X = X;
			this._cols = this._colRows(X);
			this.viewModel().setProperty("/tb/cq", "");
			this.viewModel().setProperty("/tb/columns", this._cols);
			this.viewModel().setProperty("/tb/colsTab", this.text("tb.tab.columns", [this._cols.length]));
			this._grids();
		}
	};
});
