/* "@" in a FeedInput offers the people of the platform (openspec/changes/feed-mentions). The focus stays in the text: typing
   narrows the list, the arrows move, Enter or Tab takes the marked name, Escape closes. attach(root, opts) serves every
   .repoioFdFeedInput under a control, also those drawn later. The name is written as the page shows it; two people of one
   name are written by user name, so the text always says whom it means. */
sap.ui.define(["sap/ui/core/Element", "sap/m/Popover", "sap/m/List", "sap/m/StandardListItem", "repoio/console/util/directory"], function (Element, Popover, List, Item, Directory) {
	"use strict";
	var AT = /(^|[\s(،,:])@([^\s@]*(?: [^\s@]*){0,3})$/, MAX = 8;

	return {
		attach: function (oRoot, opts) {
			var pop = null, list = null, now = null, turn = 0,
				close = function () { turn++; now = null; if (pop && pop.isOpen()) { pop.close(); } },
				area = function (e) { return e.target && e.target.matches && e.target.matches(".repoioFdFeedInput textarea") ? e.target : null; },
				mark = function (i) {
					var all = list.getItems(), n = all.length, k = (i + n) % n;
					now.i = k;
					all.forEach(function (x, j) { x.toggleStyleClass("repoioMentionOn", j === k); });
					if (all[k].getDomRef()) { all[k].getDomRef().scrollIntoView({ block: "nearest" }); }
				},
				take = function (i) {
					var p = now.people[i], el = now.el, ta = Element.closestTo(el), at = now.start, v = el.value, put = "@" + (p.shared ? p.key : p.text) + " ", next = v.slice(0, at) + put + v.slice(now.end).replace(/^ /, "");
					close();
					ta.setValue(next);
					ta.fireLiveChange({ value: next, newValue: next });  // the FeedInput takes its value from here
					el.focus();
					el.setSelectionRange(at + put.length, at + put.length);
				},
				build = function () {
					list = new List({ showSeparators: "None", noDataText: "", itemPress: function (e) { take(list.indexOfItem(e.getParameter("listItem"))); } }).addStyleClass("repoioMention");
					pop = new Popover({ showHeader: false, placement: "VerticalPreferredBottom", contentWidth: "20rem", showArrow: false, content: [list], ariaLabelledBy: [] });
					oRoot.addDependent(pop);
				},
				look = function (el) {
					var m = AT.exec(el.value.slice(0, el.selectionStart)), t = ++turn;
					if (!m || el.selectionStart !== el.selectionEnd) { close(); return; }
					Directory.search(m[2], opts.ar(), MAX).then(function (people) {
						if (t !== turn || document.activeElement !== el) { return; }
						if (!people.length) { close(); return; }
						if (!pop) { build(); }
						now = { el: el, people: people, start: el.selectionStart - m[2].length - 1, end: el.selectionStart, i: 0 };
						list.destroyItems();
						people.forEach(function (p) { list.addItem(new Item({ title: p.text, description: p.sub, type: "Active" })); });
						mark(0);
						if (!pop.isOpen() || pop._mentionFor !== el) { pop._mentionFor = el; pop.setInitialFocus(Element.closestTo(el)); pop.openBy(Element.closestTo(el)); }
					});
				};
			oRoot.attachBrowserEvent("input", function (e) { var el = area(e); if (el) { look(el); } });
			oRoot.attachBrowserEvent("click", function (e) { var el = area(e); if (el) { look(el); } });
			// before the text field sees the key: Enter takes the name instead of a new line
			oRoot.addEventDelegate({ onAfterRendering: function () {
				var d = oRoot.getDomRef();
				if (!d || d._mention) { return; }
				d._mention = true;
				d.addEventListener("keydown", function (e) {
					if (!now || !pop || !pop.isOpen() || area(e) !== now.el) { return; }
					if (e.key === "ArrowDown") { mark(now.i + 1); } else if (e.key === "ArrowUp") { mark(now.i - 1); }
					else if (e.key === "Enter" || e.key === "Tab") { take(now.i); } else if (e.key === "Escape") { close(); } else { return; }
					e.preventDefault(); e.stopPropagation();
				}, true);
			} });
		}
	};
});
