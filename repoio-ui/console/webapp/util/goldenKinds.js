/* Golden records per entity (J2). Each repository has one model version (ADR-0001), so the list and the record page take
   their columns, filters, KPIs and field groups from the repository's model. In the product this layout is derived from the
   model in repoio-spec (attributes, their lists and groups); the prototype keeps one entry per sample model here.
   record.required: the attributes the model marks required (in the product, "required" on the attribute in repoio-spec);
   an empty required value shows as missing on the record page, an empty optional one moves under "Show more".
   a, b, c, d are the four model-specific columns of the list: a and c filter by value, b by text. */
sap.ui.define([], function () {
	"use strict";

	var KIND_OF_REPO = { "customer-master": "customer", schools: "customer", distribution: "partner", "vendor-master": "vendor", catalog: "book", digital: "book",
		"product-master": "product", "employee-master": "employee" };

	/* ctx: { T: text function, ar: bool, mask(col, value): the value as the reader may see it (ADR-0022), list(listCode, code): label, gov(code): name, seg(key): segment label, n(number): text } */
	var KINDS = {
		customer: {
			icon: "sap-icon://customer", color: "Accent6",
			a: { field: "segment", cell: function (r, c) { return { v: c.seg(r.segment), sub: c.T("gr.acct", [r.accountType]) }; }, key: function (r) { return r.segment; } },
			b: { col: "mobile_1", cell: function (r) { return { v: r.mobile }; }, text: function (r) { return r.mobile; }, ltr: true },
			c: { field: "stateId", cell: function (r, c) { return { v: c.gov(r.state), sub: r.territory, subLtr: true }; }, key: function (r) { return r.state; }, label: function (k, c) { return c.gov(k); } },
			variants: { teachers: { a: ["teacher"] } },
			record: {
				required: ["name", "account_type", "sales_areas"],
				groups: { basic: ["name", "name_en", "account_type", "segment", "promotion_group", "classification_group"], basicMore: ["final_subject", "final_stages", "sales_areas"],
					contact: ["mobile1", "mobile2", "mobile3", "phone", "whatsapp", "contact_mobile", "email"], address: ["state_id", "city", "street", "postal_code", "main_territory_id", "territory1_id", "territory2_id", "sales_district"],
					type: ["parent_name", "commercial_register", "tax_number", "national_id", "linked_account_id"] },
				ltr: ["mobile1", "mobile2", "mobile3", "phone", "whatsapp", "contact_mobile", "email", "main_territory_id", "territory1_id", "territory2_id", "sales_district", "national_id", "linked_account_id", "account_type", "tax_number", "commercial_register", "postal_code"]
			}
		},
		partner: {
			icon: "sap-icon://shipping-status", color: "Accent8",
			a: { field: "partnerType", cell: function (r, c) { return { v: c.T("gr.pt." + r.partnerType), sub: c.mask ? c.mask("mobile_1", r.mobile) : r.mobile, subLtr: true }; }, key: function (r) { return r.partnerType; }, label: function (k, c) { return c.T("gr.pt." + k); } },
			b: { col: "tax_number", cell: function (r, c) { return r.taxNumber ? { v: r.taxNumber } : { v: c.T("gr.missing"), state: "Warning" }; }, text: function (r) { return r.taxNumber; }, ltr: true },
			c: { field: "stateId", cell: function (r, c) { return { v: c.list("GOVERNORATE", r.state), sub: c.ar ? r.city : (r.cityEn || r.city) }; }, key: function (r) { return r.state; }, label: function (k, c) { return c.list("GOVERNORATE", k); } },
			variants: { noTax: { flag: true } }, flag: function (r) { return !r.taxNumber; },
			record: { required: ["name", "partner_type", "mobile_1", "state_id", "tax_number"], groups: { basic: ["partner_id", "name", "partner_type"], contact: ["mobile_1", "phone"], address: ["state_id", "city"], type: ["tax_number"] }, ltr: ["partner_id", "mobile_1", "phone", "tax_number"] }
		},
		vendor: {
			icon: "sap-icon://supplier", color: "Accent1",
			a: { field: "vendorGroup", cell: function (r, c) { return { v: c.list("VENDOR_GROUP", r.vendorGroup), sub: c.list("PAYMENT_TERMS", r.paymentTerms) }; }, key: function (r) { return r.vendorGroup; }, label: function (k, c) { return c.list("VENDOR_GROUP", k); } },
			b: { col: "tax_number", cell: function (r) { return { v: r.taxNumber }; }, text: function (r) { return r.taxNumber; }, ltr: true },
			c: { field: "stateId", cell: function (r, c) { return { v: c.list("GOVERNORATE", r.state), sub: c.ar ? r.city : (r.cityEn || r.city) }; }, key: function (r) { return r.state; }, label: function (k, c) { return c.list("GOVERNORATE", k); } },
			d: { cell: function (r, c) {
				var blocked = r.blocked === true || /^(x|true|yes|1)$/i.test(String(r.blocked || ""));
				if (blocked) { return { v: c.T("gr.blocked"), state: "Error", icon: "sap-icon://locked" }; }
				// Bank verification is not recorded by the platform yet: the count only, never a guessed state
				return r.bankVerified === null || r.bankVerified === undefined ? { v: c.T(r.banks === 1 ? "gr.bank1" : "gr.banks", [r.banks]) }
					: { v: c.T(r.banks === 1 ? "gr.bank1" : "gr.banks", [r.banks]), sub: c.T(r.bankVerified ? "gr.bankOk" : "gr.bankNot"), state: r.bankVerified ? "Success" : "Warning", icon: r.bankVerified ? "sap-icon://shield" : "sap-icon://alert" };
			} },
			variants: { unverified: { flag: true } }, flag: function (r) { return r.bankVerified === false; },
			record: { required: ["name"], groups: { basic: ["name", "name_en", "vendor_group", "tax_number", "commercial_register"], contact: ["phone", "mobile", "email"],
				address: ["state_id", "city", "street", "postal_code"], type: ["payment_terms", "currency", "blocked", "banks"] },
				ltr: ["tax_number", "commercial_register", "phone", "mobile", "email", "postal_code", "banks"] }
		},
		book: {
			icon: "sap-icon://course-book", color: "Accent4",
			a: { field: "grade", cell: function (r, c) { return { v: c.list("GRADE", r.grade), sub: c.T("gr.subj." + r.subject) }; }, key: function (r) { return r.grade; }, label: function (k, c) { return c.list("GRADE", k); } },
			b: { cell: function (r, c) { return r.isbn ? { v: r.isbn } : { v: c.T("gr.missing"), state: "Warning" }; }, text: function (r) { return r.isbn; }, ltr: true },
			c: { field: "seriesCode", cell: function (r, c) { return { v: c.T("gr.series." + r.series), sub: c.T("gr.lang." + r.language) }; }, key: function (r) { return r.series; }, label: function (k, c) { return c.T("gr.series." + k); } },
			d: { cell: function (r, c) { return { v: c.T("gr.price", [c.n(r.price)]), sub: c.list("SALES_STATUS", r.salesStatus), state: r.salesStatus === "AV" ? "None" : "Warning" }; } },
			variants: { noIsbn: { flag: true } }, flag: function (r) { return !r.isbn; },
			record: { required: ["title", "isbn", "series_code", "grade"], groups: { basic: ["product_id", "title", "isbn", "author_id"], contact: [], address: [], type: ["series_code", "grade", "subject", "language"] }, ltr: ["product_id", "isbn", "series_code"] }
		}
	};

	/* The platform's other Phase 1 domains (repoio-spec): columns from their schema fields, values shown as stored */
	var plain = function (k) { return function (r) { return r[k]; }; },
		val = function (k) { return function (r) { return { v: r[k] || "—" }; }; };
	KINDS.product = {
		icon: "sap-icon://product", color: "Accent4",
		a: { field: "productType", cell: function (r) { return { v: r.productType || "—", sub: r.grade || "" }; }, key: plain("productType"), label: function (k) { return k; } },
		b: { cell: function (r, c) { return r.isbn ? { v: r.isbn } : r.ean ? { v: r.ean } : { v: c.T("gr.missing"), state: "Warning" }; }, text: function (r) { return r.isbn || r.ean; }, ltr: true },
		c: { field: "seriesCode", cell: function (r) { return { v: r.seriesCode || "—", sub: r.language || "" }; }, key: plain("seriesCode"), label: function (k) { return k; } },
		d: { cell: function (r) { return { v: r.price ? r.price + (r.currency ? " " + r.currency : "") : "—", sub: r.salesStatus || "" }; } },
		variants: { noIsbn: { flag: true } }, flag: function (r) { return !r.isbn && !r.ean; },
		record: { required: ["title"], groups: { basic: ["title", "title_en", "product_type", "isbn", "ean", "author_ids"], contact: [], address: [],
			type: ["series_code", "grade", "subject", "language", "publisher", "edition", "pages", "price", "currency", "sales_status"] }, ltr: ["isbn", "ean", "series_code", "author_ids", "price"] }
	};
	KINDS.author = {
		icon: "sap-icon://employee-pane", color: "Accent2",
		a: { field: "contractStatus", cell: function (r) { return { v: r.penName || "—", sub: r.contractStatus || "" }; }, key: plain("contractStatus"), label: function (k) { return k; } },
		b: { col: "mobile", cell: function (r) { return { v: r.mobile }; }, text: plain("mobile"), ltr: true },
		c: { field: "nationality", cell: function (r) { return { v: r.nationality || "—", sub: r.birthYear || "" }; }, key: plain("nationality"), label: function (k) { return k; } },
		record: { required: ["name"], groups: { basic: ["name", "name_en", "pen_name", "nationality", "birth_year"], contact: ["mobile", "email"], address: [],
			type: ["contract_status", "national_id", "tax_number", "iban"] }, ltr: ["mobile", "email", "national_id", "tax_number", "iban", "birth_year"] }
	};
	KINDS.employee = {
		icon: "sap-icon://employee", color: "Accent3",
		a: { field: "department", cell: function (r) { return { v: r.department || "—", sub: r.team || "" }; }, key: plain("department"), label: function (k) { return k; } },
		b: { col: "email", cell: function (r) { return { v: r.email }; }, text: plain("email"), ltr: true },
		c: { field: "jobTitle", cell: function (r) { return { v: r.jobTitle || "—", sub: r.employeeId || "", subLtr: true }; }, key: plain("jobTitle"), label: function (k) { return k; } },
		d: { cell: val("employmentStatus") },
		record: { required: ["name"], groups: { basic: ["employee_id", "name", "name_en", "job_title", "department", "team", "manager_employee_id"], contact: ["email", "mobile"],
			address: [], type: ["hire_date", "employment_status", "national_id"] }, ltr: ["employee_id", "email", "mobile", "manager_employee_id", "hire_date", "national_id"] }
	};
	KINDS.store = {
		icon: "sap-icon://retail-store", color: "Accent7",
		a: { field: "storeType", cell: function (r) { return { v: r.storeType || "—", sub: r.posSystem || "" }; }, key: plain("storeType"), label: function (k) { return k; } },
		b: { col: "phone", cell: function (r) { return { v: r.phone }; }, text: plain("phone"), ltr: true },
		c: { field: "region", cell: function (r) { return { v: r.region || "—", sub: r.city || "" }; }, key: plain("region"), label: function (k) { return k; } },
		d: { cell: val("storeStatus") },
		record: { required: ["name"], groups: { basic: ["store_code", "name", "name_en", "store_type", "store_status"], contact: ["phone", "email", "manager_employee_id"],
			address: ["region", "state_id", "city", "street", "postal_code"], type: ["pos_system"] }, ltr: ["store_code", "phone", "email", "manager_employee_id", "postal_code"] }
	};

	return {
		kindOf: function (repo) { return KIND_OF_REPO[repo] || "customer"; },
		get: function (repo) { var k = KIND_OF_REPO[repo] || "customer"; return Object.assign({ key: k }, KINDS[k]); }
	};
});
