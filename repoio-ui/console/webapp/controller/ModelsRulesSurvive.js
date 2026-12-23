/* Models & rules → Survivorship (openspec/changes/survivorship-per-attribute): the general order of sources, a rule for an
   attribute that needs its own, and groups of attributes that survive as one block. Mixed into ModelsRules.controller.js
   (CLAUDE.md rule 18), so `this` is the page's controller. */
sap.ui.define([
	"sap/ui/model/json/JSONModel", "sap/ui/core/Item", "sap/m/Dialog", "sap/m/Button", "sap/m/Label", "sap/m/Input", "sap/m/Select",
	"sap/m/MultiComboBox", "sap/m/Text", "sap/m/MessageBox", "sap/ui/layout/form/SimpleForm", "repoio/console/util/survivorship"
], function (JSONModel, Item, Dialog, Button, Label, Input, Select, MultiComboBox, Text, MessageBox, SimpleForm, Surv) {
	"use strict";

	var ctx = function (e) { return e.getSource().getBindingContext("view"); };

	return {
		_showSurvivorship: function (m) {
			var that = this, s = m.survivorship, p = s.priority, T = this.text.bind(this), order = function (rule) { return that._svOrder(m, rule); };
			m.prioRows = p.map(function (id, i) { return { key: id, rank: String(i + 1), text: that._srcName(id), canUp: i > 0, canDown: i < p.length - 1 }; });
			m.svRules = this._svChoices(m);
			m.svRows = (m.attributes || []).map(function (a) {
				var g = Surv.groupOf(m, a.name);
				return { name: a.name, label: that._attrLabel(a), rule: that._svKey(s.attributes[a.name]), grouped: !!g, groupText: g ? T("mr.sv.inGroup", [g.name]) : "", order: order(Surv.ruleOf(m, a.name)) };
			});
			m.svGroups = s.groups.map(function (g, i) {
				return { idx: i, name: g.name, attrs: g.attributes.map(function (n) { return that._attrLabel((m.attributes || []).filter(function (a) { return a.name === n; })[0] || { name: n }); }).join(that._and()), order: order(g) };
			});
			m.svFieldsTitle = T("mr.sv.fields", [m.svRows.length]);
			m.svGroupsTitle = T("mr.sv.groupsN", [m.svGroups.length]);
			m.svMany = p.length > 1;
		},
		/* What a rule can be: the general order, the newest value, or one source first */
		_svChoices: function (m) {
			var that = this;
			return [{ key: "general", text: this.text("mr.sv.general") }, { key: "recent", text: this.text("mr.rule.recent") }]
				.concat(m.survivorship.priority.map(function (id) { return { key: "first:" + id, text: that.text("mr.sv.first", [that._srcName(id)]) }; }));
		},
		_svKey: function (rule) { return !rule ? "general" : rule.rule === "recent" ? "recent" : (rule.sources || []).length ? "first:" + rule.sources[0] : "general"; },
		_svRule: function (key) {
			return key === "recent" ? { rule: "recent" } : { rule: "priority", sources: key.indexOf("first:") === 0 ? [key.slice(6)] : [] };
		},
		_svOrder: function (m, rule) {
			return Surv.key(rule) === "recent" ? this.text("mr.rule.recent.d") : Surv.orderText(m, rule, this._srcName.bind(this), this.isRtl());
		},
		onPrioUp: function (e) { this._movePrio(e, -1); },
		onPrioDown: function (e) { this._movePrio(e, 1); },
		_movePrio: function (e, d) {
			var p = this._model().survivorship.priority, i = p.indexOf(ctx(e).getProperty("key")), j = i + d;
			if (j < 0 || j >= p.length) { return; }
			p.splice(j, 0, p.splice(i, 1)[0]);
			this.onEdit();
		},
		onSvRule: function (e) {
			var own = this._model().survivorship.attributes, name = ctx(e).getProperty("name"), key = e.getParameter("selectedItem").getKey();
			if (key === "general") { delete own[name]; } else { own[name] = this._svRule(key); }
			this.onEdit();
		},
		onSvAddGroup: function () { this._svGroupDialog(null); },
		onSvEditGroup: function (e) { this._svGroupDialog(this._model().survivorship.groups[ctx(e).getProperty("idx")]); },
		onSvDelGroup: function (e) {
			var that = this, s = this._model().survivorship, g = s.groups[ctx(e).getProperty("idx")];
			MessageBox.confirm(this.text("mr.sv.delGroup", [g.name]), { onClose: function (a) {
				if (a === MessageBox.Action.OK) { s.groups.splice(s.groups.indexOf(g), 1); that.onEdit(); }
			} });
		},
		/* Attributes of another group are not offered: an attribute survives in one block at most */
		_svGroupDialog: function (group) {
			var that = this, T = this.text.bind(this), m = this._model(), s = m.survivorship, item = function (x) { return new Item({ key: x.key, text: x.text }); },
				free = (m.attributes || []).filter(function (a) { var g = Surv.groupOf(m, a.name); return !g || g === group; }),
				st = new JSONModel({ name: group ? group.name : "", attrs: group ? group.attributes.slice() : [], rule: this._svKey(group), error: "" }),
				check = function () {
					var d = st.getData(), name = d.name.trim();
					return !name ? T("mr.sv.g.noName") : s.groups.some(function (g) { return g !== group && g.name === name; }) ? T("mr.sv.g.taken") : d.attrs.length < 2 ? T("mr.sv.g.two") : "";
				},
				dlg = new Dialog({ title: T(group ? "mr.sv.editGroup" : "mr.sv.addGroup"), contentWidth: "32rem",
					content: [new SimpleForm({ editable: true, layout: "ResponsiveGridLayout", labelSpanM: 12, labelSpanL: 12, columnsL: 1, columnsM: 1, content: [
						new Label({ text: T("mr.sv.group"), required: true }), new Input({ value: "{g>/name}", maxLength: 60, valueLiveUpdate: true }),
						new Label({ text: T("mr.sv.groupCols"), required: true }), new MultiComboBox({ width: "100%", selectedKeys: "{g>/attrs}", items: free.map(function (a) { return item({ key: a.name, text: that._attrLabel(a) }); }) }),
						new Label({ text: T("mr.sv.rule") }), new Select({ width: "100%", selectedKey: "{g>/rule}", items: this._svChoices(m).map(item) }),
						new Text({ text: T("mr.sv.groupHint") }).addStyleClass("repoioUmMuted")] })],
					beginButton: new Button({ text: T("common.save"), type: "Emphasized", press: function () {
						var bad = check(), d = st.getData();
						if (bad) { MessageBox.error(bad); return; }
						var next = Object.assign({ name: d.name.trim(), attributes: d.attrs.slice() }, that._svRule(d.rule));
						if (group) { s.groups.splice(s.groups.indexOf(group), 1, next); } else { s.groups.push(next); }
						// the group's rule replaces the attributes' own
						next.attributes.forEach(function (n) { delete s.attributes[n]; });
						dlg.close();
						that.onEdit();
					} }),
					endButton: new Button({ text: T("common.cancel"), press: function () { dlg.close(); } }),
					afterClose: function () { dlg.destroy(); } });
			dlg.setModel(st, "g");
			this.getView().addDependent(dlg);
			dlg.open();
		}
	};
});
