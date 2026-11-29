/* Golden records per entity (J2). Each repository has one model version (ADR-0001), so the list and the record page take
   their columns, filters, KPIs and field groups from the repository's model. In the product this layout is derived from the
   model in repoio-spec (attributes, their lists and groups); the prototype keeps one entry per sample model here.
   record.required: the attributes the model marks required (in the product, "required" on the attribute in repoio-spec);
   an empty required value shows as missing on the record page, an empty optional one moves under "Show more".
   a, b, c, d are the four model-specific columns of the list: a and c filter by value, b by text. */
sap.ui.define([], function () {
	"use strict";

	var KIND_OF_REPO = { "customer-master": "customer", schools: "customer", distribution: "partner", "vendor-master": "vendor", catalog: "book", digital: "book" };

	/* ctx: { T: text function, ar: bool, mask(col, value): the value as the reader may see it (ADR-0022), list(listCode, code): label, gov(code): name, seg(key): segment label, n(number): text } */
	var KINDS = {
		customer: {
			icon: "sap-icon://customer", color: "Accent6",
			a: { cell: function (r, c) { return { v: c.seg(r.segment), sub: c.T("gr.acct", [r.accountType]) }; }, key: function (r) { return r.segment; } },
			b: { col: "mobile_1", cell: function (r) { return { v: r.mobile }; }, text: function (r) { return r.mobile; }, ltr: true },
			c: { cell: function (r, c) { return { v: c.gov(r.state), sub: r.territory, subLtr: true }; }, key: function (r) { return r.state; }, label: function (k, c) { return c.gov(k); } },
			variants: { teachers: { a: ["teacher"] } },
			record: {
				required: ["name", "account_type", "mobile_1", "state_id", "main_territory_id"],
				groups: { basic: ["name", "account_type", "promotion_group", "classification_group"], basicMore: ["final_subject", "final_stages", "wholesaler_id", "distributor_id"],
					contact: ["mobile_1", "mobile_2", "mobile_3", "phone", "whatsapp", "contact_mobile", "email"], address: ["state_id", "main_territory_id", "territory_1_id", "territory_2_id", "sales_district"],
					type: ["parent_name", "national_id", "linked_account_id"] },
				ltr: ["mobile_1", "mobile_2", "mobile_3", "phone", "whatsapp", "contact_mobile", "email", "main_territory_id", "territory_1_id", "territory_2_id", "sales_district", "national_id", "linked_account_id", "wholesaler_id", "distributor_id", "account_type"]
			}
		},
		partner: {
			icon: "sap-icon://shipping-status", color: "Accent8",
			a: { cell: function (r, c) { return { v: c.T("gr.pt." + r.partnerType), sub: c.mask ? c.mask("mobile_1", r.mobile) : r.mobile, subLtr: true }; }, key: function (r) { return r.partnerType; }, label: function (k, c) { return c.T("gr.pt." + k); } },
			b: { col: "tax_number", cell: function (r, c) { return r.taxNumber ? { v: r.taxNumber } : { v: c.T("gr.missing"), state: "Warning" }; }, text: function (r) { return r.taxNumber; }, ltr: true },
			c: { cell: function (r, c) { return { v: c.list("GOVERNORATE", r.state), sub: c.ar ? r.city : (r.cityEn || r.city) }; }, key: function (r) { return r.state; }, label: function (k, c) { return c.list("GOVERNORATE", k); } },
			variants: { noTax: { flag: true } }, flag: function (r) { return !r.taxNumber; },
			record: { required: ["name", "partner_type", "mobile_1", "state_id", "tax_number"], groups: { basic: ["partner_id", "name", "partner_type"], contact: ["mobile_1", "phone"], address: ["state_id", "city"], type: ["tax_number"] }, ltr: ["partner_id", "mobile_1", "phone", "tax_number"] }
		},
		vendor: {
			icon: "sap-icon://supplier", color: "Accent1",
			a: { cell: function (r, c) { return { v: c.list("VENDOR_GROUP", r.vendorGroup), sub: c.list("PAYMENT_TERMS", r.paymentTerms) }; }, key: function (r) { return r.vendorGroup; }, label: function (k, c) { return c.list("VENDOR_GROUP", k); } },
			b: { col: "tax_number", cell: function (r) { return { v: r.taxNumber }; }, text: function (r) { return r.taxNumber; }, ltr: true },
			c: { cell: function (r, c) { return { v: c.list("GOVERNORATE", r.state), sub: c.ar ? r.city : (r.cityEn || r.city) }; }, key: function (r) { return r.state; }, label: function (k, c) { return c.list("GOVERNORATE", k); } },
			d: { cell: function (r, c) {
				return r.blocked ? { v: c.T("gr.blocked"), state: "Error", icon: "sap-icon://locked" }
					: { v: c.T(r.banks === 1 ? "gr.bank1" : "gr.banks", [r.banks]), sub: c.T(r.bankVerified ? "gr.bankOk" : "gr.bankNot"), state: r.bankVerified ? "Success" : "Warning", icon: r.bankVerified ? "sap-icon://shield" : "sap-icon://alert" };
			} },
			variants: { unverified: { flag: true } }, flag: function (r) { return !r.bankVerified; },
			record: { required: ["name", "tax_number", "phone", "city"], groups: { basic: ["vendor_id", "name", "tax_number"], contact: ["phone", "email"], address: ["city", "country"], type: [] }, ltr: ["vendor_id", "tax_number", "phone", "email"] }
		},
		book: {
			icon: "sap-icon://course-book", color: "Accent4",
			a: { cell: function (r, c) { return { v: c.list("GRADE", r.grade), sub: c.T("gr.subj." + r.subject) }; }, key: function (r) { return r.grade; }, label: function (k, c) { return c.list("GRADE", k); } },
			b: { cell: function (r, c) { return r.isbn ? { v: r.isbn } : { v: c.T("gr.missing"), state: "Warning" }; }, text: function (r) { return r.isbn; }, ltr: true },
			c: { cell: function (r, c) { return { v: c.T("gr.series." + r.series), sub: c.T("gr.lang." + r.language) }; }, key: function (r) { return r.series; }, label: function (k, c) { return c.T("gr.series." + k); } },
			d: { cell: function (r, c) { return { v: c.T("gr.price", [c.n(r.price)]), sub: c.list("SALES_STATUS", r.salesStatus), state: r.salesStatus === "AV" ? "None" : "Warning" }; } },
			variants: { noIsbn: { flag: true } }, flag: function (r) { return !r.isbn; },
			record: { required: ["title", "isbn", "series_code", "grade"], groups: { basic: ["product_id", "title", "isbn", "author_id"], contact: [], address: [], type: ["series_code", "grade", "subject", "language"] }, ltr: ["product_id", "isbn", "series_code"] }
		}
	};

	return {
		kindOf: function (repo) { return KIND_OF_REPO[repo] || "customer"; },
		get: function (repo) { var k = KIND_OF_REPO[repo] || "customer"; return Object.assign({ key: k }, KINDS[k]); }
	};
});
