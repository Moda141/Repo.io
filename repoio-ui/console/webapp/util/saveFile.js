sap.ui.define([], function () {
	"use strict";
	/* Hands a Blob to the browser as a download */
	return function (blob, name) {
		var a = document.createElement("a"), url = URL.createObjectURL(blob);
		a.href = url; a.download = name;
		document.body.appendChild(a); a.click(); a.remove();
		setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
	};
});
