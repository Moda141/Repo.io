sap.ui.define(["repoio/console/util/live", "sap/m/MessageToast", "sap/m/MessageBox"], function (Live, MessageToast, MessageBox) {
	"use strict";

	/* A page's Refresh: the named models read from the platform again, then the page drawn; a failed read says so. */
	return function (ctl, names, draw, toastKey) {
		return Promise.all(names.map(function (n) { return Live.reload(n); })).then(function () {
			draw.call(ctl);
			MessageToast.show(ctl.text(toastKey));
		}).catch(function (e) { MessageBox.error((e && e.detail) || ctl.text("p.rf.failed")); });
	};
});
