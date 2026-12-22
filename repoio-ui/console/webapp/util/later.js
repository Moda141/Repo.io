sap.ui.define([], function () {
	"use strict";

	/* A button whose backend is not built must never answer as if it worked (feature-coverage). model/pages.json lists the
	   handlers per route: on a live page the button is left out, on a page that waits for its milestone it is shown disabled
	   with the milestone as its tooltip. A handler leaves the list in the change that builds it. */
	function handles(c, fns) {
		return ["press", "defaultAction", "post"].some(function (ev) {
			return ((c.mEventRegistry || {})[ev] || []).some(function (h) { return fns.indexOf(h.fFunction) > -1; });
		});
	}
	function set(c, prop, value) {
		if (c.isBound(prop)) { c.unbindProperty(prop, true); }
		c.setProperty(prop, value);
	}
	return {
		apply: function (oView, names, tip) {
			var ctl = oView && oView.getController && oView.getController();
			if (!ctl || !names || !names.length) { return; }
			var fns = names.map(function (n) { return ctl[n]; }).filter(Boolean);
			oView.findAggregatedObjects(true, function (c) { return handles(c, fns); }).forEach(function (c) {
				if (!tip) { set(c, "visible", false); return; }
				if (c.getMetadata().hasProperty("enabled")) { set(c, "enabled", false); }
				if (c.isBound("tooltip")) { c.unbindProperty("tooltip", true); }
				c.setTooltip(tip);
			});
		}
	};
});
