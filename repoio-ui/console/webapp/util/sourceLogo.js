/* The logo of a data source, by its source system: the product's own mark where the console has it (img/logos, as in
   Connections), else none and the caller shows an icon. What Repo.io itself keeps carries the Repo.io mark. */
sap.ui.define([], function () {
	"use strict";
	var SAP = "img/logos/sap.png", FILE = "img/logos/csv-xls.png", MSSQL = "img/logos/sqlserver.png", REST = "img/logos/rest-api.png",
		LOGO = { c4c: SAP, sap_c4c: SAP, erp: SAP, sap_erp: SAP, s4: SAP, hana: SAP, successfactors: SAP, excel: FILE, csv: FILE, file: FILE, sqlserver: MSSQL, mssql: MSSQL, rest: REST, api: REST };
	var uploads = {};
	return {
		of: function (source) { var k = String(source || "").toLowerCase(); return LOGO[k] || (uploads[k] ? FILE : ""); },
		/* A source named by the user when he uploaded its file (its ingest runs came by upload): the file's mark */
		uploaded: function (source) { uploads[String(source || "").toLowerCase()] = true; },
		REPOIO: "img/favicon.svg"
	};
});
