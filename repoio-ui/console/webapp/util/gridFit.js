/*
 * A list page's grid fills the page's height: as many rows as fit between the table's top and the bottom of the window
 * (a table further down the page, under charts, fills one screen of the page's scroll), never more rows than the data
 * has; an empty table keeps room for its "no data" message. Follows the window's size and the data.
 * Used by rc:Grid and by the list grids declared directly (golden records, quarantine, match review).
 */
sap.ui.define([], function () {
	"use strict";

	var tables = [], timer = null;
	window.addEventListener("resize", function () {
		clearTimeout(timer);
		timer = setTimeout(function () { tables.forEach(function (t) { if (!t.bIsDestroyed) { fit(t); } }); }, 120);
	});

	var scroller = function (el) {
		for (var e = el && el.parentElement; e && e !== document.body; e = e.parentElement) {
			var oy = getComputedStyle(e).overflowY;
			if ((oy === "auto" || oy === "scroll") && e.clientHeight > 0) { return e; }
		}
		return null;
	};

	/* rows that fit; null when the table is not on screen yet */
	var room = function (t, mode) {
		var d = t.getDomRef();
		if (!d || !d.offsetHeight) { return null; }
		var tr = d.querySelector(".sapUiTableCtrlScroll tr.sapUiTableTr, .sapUiTableCtrl tr.sapUiTableTr"),
			rowH = (tr && tr.offsetHeight) || (mode.getRowContentHeight && mode.getRowContentHeight() ? mode.getRowContentHeight() + 1 : 33),
			hsb = d.querySelector(".sapUiTableHSb"), hsbH = hsb && hsb.offsetHeight ? 0 : 16,
			// the horizontal scroll bar's room is always kept: rows that come or go must not make it come or go, and with it
			// the room (that would recount for ever)
			chrome = Math.max(0, d.offsetHeight - mode.getRowCount() * rowH) + hsbH,
			sc = scroller(d), top = d.getBoundingClientRect().top + (sc ? sc.scrollTop : 0),
			// what the page shows under the table (its pager) keeps its room on a page that fills its column and does not
			// scroll (the split screens), which would otherwise push the pager out of sight; a page that scrolls is as before
			below = 0;
		if (!sc) { for (var e = d.nextElementSibling; e; e = e.nextElementSibling) { below += e.offsetHeight || 0; } }
		var space = window.innerHeight - top - chrome - below - 16;
		if (space < 6 * rowH) { space = (sc ? sc.clientHeight : window.innerHeight) - chrome - below - 24; }
		return Math.max(5, Math.floor(space / rowH));
	};

	var fit = function (t) {
		var mode = t.getRowMode && t.getRowMode();
		if (!mode || !mode.setRowCount) { return; }
		var b = t.getBinding("rows"), n = b ? b.getLength() : 0, r = room(t, mode),
			// no rows yet: a short empty table (drawing a full page of empty rows cost 300 ms on Golden records' first open);
			// a page opened for the first time stays hidden until its rows are in, so this never shows as a jump
			max = r === null ? (t.__fitMax || 15) : r, want = n ? Math.min(n, max) : (t.__fitEmpty || 7);
		if (r !== null) { t.__fitMax = r; }
		var cur = mode.getRowCount();
		if (cur === want) { return; }
		// never back to the count it just left for the same data: a page whose room depends on the rows would swing for ever
		if (t.__fitFrom === want && t.__fitN === n) { return; }
		t.__fitFrom = cur;
		t.__fitN = n;
		mode.setRowCount(want);
	};

	return {
		/* the table follows its data and the window from now on */
		attach: function (t, empty) {
			if (!t || t.__fit) { return; }
			t.__fit = true;
			t.__fitEmpty = empty || 7;
			// before the first measure, a guess from the window (most list tables start about a third down the page), so
			// the first drawing usually has the right number of rows and is not drawn twice
			var m = t.getRowMode && t.getRowMode(), rh = (m && m.getRowContentHeight && m.getRowContentHeight()) || 32;
			t.__fitMax = Math.max(5, Math.floor((window.innerHeight - 330) / (rh + 1)));
			tables.push(t);
			t.attachRowsUpdated(function () { fit(t); });
			// the page above the table settles after it (strips, headers, cards loading): measure again then
			t.addEventDelegate({ onAfterRendering: function () {
				[0, 300, 1200].forEach(function (ms) { setTimeout(function () { if (!t.bIsDestroyed) { fit(t); } }, ms); });
				// and whenever the page's scroll area changes size (its header opening or closing, the window)
				var sc = scroller(t.getDomRef());
				if (sc && window.ResizeObserver && t.__fitSc !== sc) {
					if (t.__fitRo) { t.__fitRo.disconnect(); }
					var due = null;
					t.__fitSc = sc;
					t.__fitRo = new ResizeObserver(function (es) {
						var r = es[es.length - 1].contentRect, was = t.__fitSize, now = Math.round(r.width) + "x" + Math.round(r.height);
						t.__fitSize = r.height ? now : was;
						// a page shown again (hidden while another page was open) has the size it had: nothing to recount
						if (!r.height || !was || was === now) { return; }
						clearTimeout(due);
						due = setTimeout(function () { if (!t.bIsDestroyed) { fit(t); } }, 60);
					});
					t.__fitRo.observe(sc);  // its own size only: the table's rows change its content, never its size
					// and whenever something above the table comes or goes (a strip, a header loading): its top moves, so the room
					// it has does too. Rows below the table never move its top, so this cannot swing.
					if (sc.firstElementChild) {
						var topDue = null, topOf = function () { var d = t.getDomRef(); return d ? Math.round(d.getBoundingClientRect().top + sc.scrollTop) : null; };
						t.__fitTop = topOf();
						t.__fitTopRo = new ResizeObserver(function () {
							clearTimeout(topDue);
							topDue = setTimeout(function () {
								var top = topOf();
								if (t.bIsDestroyed || top === null || top === t.__fitTop) { return; }
								t.__fitTop = top;
								t.__fitFrom = null;  // a new room, not a swing back
								fit(t);
							}, 60);
						});
						t.__fitTopRo.observe(sc.firstElementChild);
					}
				}
			} });

		},
		fit: fit,
		/* Every grid on screen measured again now, in the same task as a layout change (the side navigation opening or
		   closing): the rows follow the new room in the frame the layout changes, not in one drawn after it */
		refitAll: function () {
			tables.forEach(function (t) {
				var d = !t.bIsDestroyed && t.getDomRef();
				if (!d || !d.offsetHeight) { return; }
				var sc = t.__fitSc;
				t.__fitTop = Math.round(d.getBoundingClientRect().top + (sc ? sc.scrollTop : 0));
				t.__fitFrom = null;  // a new room, not a swing back
				fit(t);
			});
		}
	};
});
