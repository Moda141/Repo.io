#!/usr/bin/env python3
"""Generate model/templates.json — sample data for Template authoring and the template studio (ADR-0015).

Sample content for the prototype. In the product:
- the field catalog is the repoio-spec entity schema (served by the templates API);
- reference lists come from Reference data management, filtered by (domain, target system) on the server;
- request types, widgets per schema type and the starter layouts are template-registry configuration;
- templates and their versions live in the control plane (template, template_version, template_approval).
The browser renders these and never owns a rule; util/templates.js stands in for the registry's validation.
"""
import json
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "webapp", "model")


def f(path, en, ar, typ, req=False, lst=None, parent=None, cols=None, min_items=None, help_en="", help_ar=""):
    o = {"path": path, "en": en, "ar": ar, "type": typ, "required": req}
    if lst: o["list"] = lst
    if parent: o["parent"] = parent
    if cols: o["columns"] = cols
    if min_items is not None: o["minItems"] = min_items
    if help_en: o["help"] = {"en": help_en, "ar": help_ar}
    return o


def grp(key, en, ar, fields):
    return {"key": key, "en": en, "ar": ar, "fields": fields}


# The entity schema per domain: groups of fields with their schema type, whether the schema requires them and,
# for reference lists, the list and its parent list (cascade). Arrays carry their columns.
SCHEMA = {
    "customers": [
        grp("identity", "Identity", "الهوية", [
            f("name", "Name (Arabic)", "الاسم (عربي)", "text", True),
            f("nameEn", "Name (English)", "الاسم (إنجليزي)", "text"),
            f("accountType", "Account type", "نوع الحساب", "ref", True, "ACCOUNT_TYPE"),
            f("accountGroup", "Account group", "مجموعة الحسابات", "ref", True, "ACCOUNT_GROUP"),
            f("segment", "Segment", "الشريحة", "ref", False, "SEGMENT"),
            f("nationalId", "National ID", "الرقم القومي", "nid"),
            f("taxNumber", "Tax registration number", "رقم التسجيل الضريبي", "text"),
            f("commercialRegister", "Commercial register", "السجل التجاري", "text"),
            f("parentAccount", "Parent account", "الحساب الرئيسي", "record"),
            f("taxExempt", "Tax exempt", "معفى من الضريبة", "bool"),
        ]),
        grp("contact", "Contact", "الاتصال", [
            f("mobile", "Mobile", "الهاتف المحمول", "phone", True),
            f("phone2", "Landline", "الهاتف الأرضي", "phone"),
            f("email", "Email", "البريد الإلكتروني", "email"),
            f("contacts", "Contact persons", "جهات الاتصال", "array", cols=[
                f("contactName", "Name", "الاسم", "text", True),
                f("contactRole", "Role", "الدور", "ref", False, "CONTACT_ROLE"),
                f("contactMobile", "Mobile", "المحمول", "phone"),
                f("contactEmail", "Email", "البريد", "email"),
            ]),
        ]),
        grp("address", "Address", "العنوان", [
            f("state", "Governorate", "المحافظة", "ref", True, "GOVERNORATE"),
            f("territory", "Territory", "المنطقة البيعية", "ref", False, "TERRITORY", parent="state"),
            f("city", "City", "المدينة", "text"),
            f("street", "Street and building", "الشارع والمبنى", "text"),
            f("postalCode", "Postal code", "الرمز البريدي", "text"),
        ]),
        grp("sales", "Sales", "المبيعات", [
            f("salesAreas", "Sales areas", "مناطق المبيعات", "array", True, min_items=1,
              help_en="One row per sales organisation, distribution channel and division. Each row is written back to its own sales area.",
              help_ar="صف لكل مؤسسة مبيعات وقناة توزيع وقسم. يُكتب كل صف عكسياً إلى منطقة المبيعات الخاصة به.",
              cols=[
                  f("salesOrg", "Sales organisation", "مؤسسة المبيعات", "ref", True, "SALES_ORG"),
                  f("distChannel", "Distribution channel", "قناة التوزيع", "ref", True, "DIST_CHANNEL", parent="salesOrg"),
                  f("division", "Division", "القسم", "ref", True, "DIVISION", parent="salesOrg"),
                  f("customerGroup", "Customer group", "مجموعة العملاء", "ref", False, "CUSTOMER_GROUP"),
                  f("paymentTerms", "Payment terms", "شروط الدفع", "ref", False, "PAYMENT_TERMS"),
                  f("priceList", "Price list", "قائمة الأسعار", "ref", False, "PRICE_LIST"),
              ]),
            f("creditLimit", "Credit limit (EGP)", "حد الائتمان (ج.م)", "number"),
            f("salesChannels", "Preferred channels", "القنوات المفضلة", "refMulti", False, "CHANNEL"),
        ]),
        grp("status", "Status", "الحالة", [
            f("blockStatus", "Status", "الحالة", "ref", False, "BLOCK_STATUS"),
            f("blockReason", "Reason", "السبب", "ref", False, "BLOCK_REASON"),
            f("effectiveDate", "Effective date", "تاريخ السريان", "date"),
            f("comment", "Comment", "ملاحظات", "longtext"),
        ]),
        grp("relation", "Relationship", "العلاقة", [
            f("relType", "Relationship type", "نوع العلاقة", "ref", False, "REL_TYPE"),
            f("relTarget", "Related record", "السجل المرتبط", "record"),
            f("relFrom", "Valid from", "ساري من", "date"),
        ]),
        grp("docs", "Documents", "المستندات", [
            f("attachments", "Attachments", "المرفقات", "attachment"),
        ]),
    ],
    "vendors": [
        grp("identity", "Identity", "الهوية", [
            f("name", "Name (Arabic)", "الاسم (عربي)", "text", True),
            f("nameEn", "Name (English)", "الاسم (إنجليزي)", "text"),
            f("vendorGroup", "Account group", "مجموعة الحسابات", "ref", True, "VENDOR_GROUP"),
            f("taxNumber", "Tax registration number", "رقم التسجيل الضريبي", "text", True),
            f("commercialRegister", "Commercial register", "السجل التجاري", "text"),
        ]),
        grp("contact", "Contact", "الاتصال", [
            f("mobile", "Mobile", "الهاتف المحمول", "phone", True),
            f("email", "Email", "البريد الإلكتروني", "email"),
        ]),
        grp("address", "Address", "العنوان", [
            f("state", "Governorate", "المحافظة", "ref", True, "GOVERNORATE"),
            f("city", "City", "المدينة", "text"),
            f("street", "Street and building", "الشارع والمبنى", "text"),
        ]),
        grp("payment", "Payment", "الدفع", [
            f("bankAccounts", "Bank accounts", "الحسابات البنكية", "array", cols=[
                f("bank", "Bank", "البنك", "ref", True, "BANK"),
                f("iban", "IBAN", "رقم الحساب الدولي (IBAN)", "iban", True),
                f("holder", "Account holder", "صاحب الحساب", "text", True),
                f("currency", "Currency", "العملة", "ref", False, "CURRENCY"),
            ]),
            f("paymentTerms", "Payment terms", "شروط الدفع", "ref", False, "PAYMENT_TERMS"),
            f("purchasingOrg", "Purchasing organisation", "مؤسسة المشتريات", "ref", False, "PURCH_ORG"),
        ]),
        grp("status", "Status", "الحالة", [
            f("blockStatus", "Status", "الحالة", "ref", False, "BLOCK_STATUS"),
            f("blockReason", "Reason", "السبب", "ref", False, "BLOCK_REASON"),
            f("effectiveDate", "Effective date", "تاريخ السريان", "date"),
            f("comment", "Comment", "ملاحظات", "longtext"),
        ]),
        grp("docs", "Documents", "المستندات", [
            f("attachments", "Attachments", "المرفقات", "attachment"),
        ]),
    ],
}


# Where each attribute lives in each source system (ADR-0015 §1b): the repository's field → model-attribute mapping,
# read the other way. "table.column" for a field, the table for an array (its columns under "cols"). "request" marks a
# field that belongs to the request only, never to a source table. No entry = no column in that system.
REQ = "request"
SRC = {
    "customers": {
        "name": {"c4c": "sales.customer.CustomerName", "erp": "sd.kna1.NAME1"},
        "nameEn": {"c4c": "sales.customer.CustomerNameEN", "erp": "sd.kna1.NAME2"},
        "accountType": {"c4c": "sales.customer.AccountType"},
        "accountGroup": {"erp": "sd.kna1.KTOKD"},
        "segment": {"c4c": "sales.customer.Industry", "erp": "sd.kna1.BRSCH"},
        "nationalId": {"c4c": "sales.customer.NationalID"},
        "taxNumber": {"c4c": "sales.customer.TaxID", "erp": "sd.kna1.STCD1"},
        "commercialRegister": {"c4c": "sales.customer.CommercialRegister", "erp": "sd.kna1.STCD2"},
        "parentAccount": {"c4c": "sales.customer.ParentAccountID", "erp": "sd.kna1.KONZS"},
        "taxExempt": {"c4c": "sales.customer.TaxExempt", "erp": "sd.kna1.STKZU"},
        "mobile": {"c4c": "sales.customer.Phone", "erp": "sd.kna1.TELF1"},
        "phone2": {"c4c": "sales.customer.Landline", "erp": "sd.kna1.TELF2"},
        "email": {"c4c": "sales.customer.Email", "erp": "sd.adr6.SMTP_ADDR"},
        "contacts": {"c4c": "sales.contact_person", "erp": "sd.knvk",
                     "cols": {"contactName": {"c4c": "FirstName", "erp": "NAME1"}, "contactRole": {"c4c": "Role", "erp": "PAFKT"},
                              "contactMobile": {"c4c": "Mobile", "erp": "TELF1"}, "contactEmail": {"c4c": "Email", "erp": "SMTP_ADDR"}}},
        "state": {"c4c": "sales.customer_address.Governorate", "erp": "sd.kna1.REGIO"},
        "territory": {"c4c": "sales.customer_address.Territory"},
        "city": {"c4c": "sales.customer_address.City", "erp": "sd.kna1.ORT01"},
        "street": {"c4c": "sales.customer_address.Street", "erp": "sd.kna1.STRAS"},
        "postalCode": {"c4c": "sales.customer_address.PostalCode", "erp": "sd.kna1.PSTLZ"},
        "salesAreas": {"c4c": "sales.customer_sales_area", "erp": "sd.knvv",
                       "cols": {"salesOrg": {"c4c": "SalesOrg", "erp": "VKORG"}, "distChannel": {"c4c": "DistributionChannel", "erp": "VTWEG"},
                                "division": {"c4c": "Division", "erp": "SPART"}, "customerGroup": {"c4c": "CustomerGroup", "erp": "KDGRP"},
                                "paymentTerms": {"c4c": "PaymentTerms", "erp": "ZTERM"}, "priceList": {"c4c": "PriceList", "erp": "PLTYP"}}},
        "creditLimit": {"erp": "fi.ukmbp_cms_sgm.CREDIT_LIMIT"},
        "salesChannels": {"c4c": "sales.customer.PreferredChannels"},
        "blockStatus": {"c4c": "sales.customer.Status", "erp": "sd.kna1.SPERR"},
        "blockReason": {"c4c": REQ, "erp": REQ}, "effectiveDate": {"c4c": REQ, "erp": REQ}, "comment": {"c4c": REQ, "erp": REQ},
        "relType": {"c4c": "sales.relationship.RelationshipType", "erp": "sd.knvp.PARVW"},
        "relTarget": {"c4c": "sales.relationship.RelatedCustomerID", "erp": "sd.knvp.KUNN2"},
        "relFrom": {"c4c": "sales.relationship.ValidFrom"},
        "attachments": {"c4c": REQ, "erp": REQ},
    },
    "vendors": {
        "name": {"erp": "mm.lfa1.NAME1"}, "nameEn": {"erp": "mm.lfa1.NAME2"}, "vendorGroup": {"erp": "mm.lfa1.KTOKK"},
        "taxNumber": {"erp": "mm.lfa1.STCD1"}, "commercialRegister": {"erp": "mm.lfa1.STCD2"}, "mobile": {"erp": "mm.lfa1.TELF1"},
        "email": {"erp": "mm.adr6.SMTP_ADDR"}, "state": {"erp": "mm.lfa1.REGIO"}, "city": {"erp": "mm.lfa1.ORT01"}, "street": {"erp": "mm.lfa1.STRAS"},
        "bankAccounts": {"erp": "mm.lfbk", "cols": {"bank": {"erp": "BANKL"}, "iban": {"erp": "IBAN"}, "holder": {"erp": "KOINH"}, "currency": {"erp": "WAERS"}}},
        "paymentTerms": {"erp": "mm.lfb1.ZTERM"}, "purchasingOrg": {"erp": "mm.lfm1.EKORG"}, "blockStatus": {"erp": "mm.lfa1.SPERR"},
        "blockReason": {"erp": REQ}, "effectiveDate": {"erp": REQ}, "comment": {"erp": REQ}, "attachments": {"erp": REQ},
    },
}
# Distinct values profiled in a coded column that a steward did not approve into the reference list (shown as a count)
UNAPPROVED = {("ACCOUNT_TYPE", "c4c"): 2, ("ACCOUNT_GROUP", "erp"): 1, ("GOVERNORATE", "erp"): 3, ("PAYMENT_TERMS", "erp"): 4}


def apply_src():
    """Put each field's source columns on it, and record on each reference list which column seeded it, per system."""
    for dom, groups in SCHEMA.items():
        for g in groups:
            for fld in g["fields"]:
                m = SRC[dom].get(fld["path"], {})
                fld["src"] = {k: v for k, v in m.items() if k != "cols"}
                for col in fld.get("columns", []):
                    col["src"] = {k: v for k, v in m.get("cols", {}).get(col["path"], {}).items()}
                for x in [fld] + fld.get("columns", []):
                    if not x.get("list"):
                        continue
                    L = REF[x["list"]]
                    for sysk, loc in (fld["src"].items() if x is fld else ((k, fld["src"][k] + "." + c) for k, c in x["src"].items())):
                        if loc == REQ:
                            continue
                        n = len([val for val in L["values"] if sysk in val["systems"]])
                        bad = UNAPPROVED.get((x["list"], sysk), 0)
                        L.setdefault("seed", {})[sysk] = {"column": loc, "distinct": n + bad, "approved": n}


def v(code, en, ar, systems=("c4c", "erp"), parents=None):
    o = {"code": code, "en": en, "ar": ar, "systems": list(systems)}
    if parents: o["parents"] = parents
    return o


GOVS = [("01", "Cairo", "القاهرة"), ("02", "Giza", "الجيزة"), ("03", "Alexandria", "الإسكندرية"), ("04", "Dakahlia", "الدقهلية"),
        ("05", "Sharqia", "الشرقية"), ("06", "Qalyubia", "القليوبية"), ("07", "Gharbia", "الغربية"), ("08", "Assiut", "أسيوط"),
        ("09", "Sohag", "سوهاج"), ("10", "Aswan", "أسوان")]

# Reference lists, as Reference data management serves them: each value lists the systems it is valid in and, for a
# cascade, the parent values it belongs to.
REF = {
    "ACCOUNT_TYPE": {"en": "Account type", "ar": "نوع الحساب", "values": [
        v("01", "Retailer (bookshop)", "تاجر تجزئة (مكتبة)", ("c4c",)), v("02", "School", "مدرسة", ("c4c",)), v("03", "Distributor", "موزّع", ("c4c",)),
        v("04", "Consumer", "مستهلك", ("c4c",)), v("05", "Teacher", "معلّم", ("c4c",))]},
    "ACCOUNT_GROUP": {"en": "Account group", "ar": "مجموعة الحسابات", "values": [
        v("Z001", "Domestic customers", "عملاء محليون", ("erp",)), v("Z002", "Schools", "المدارس", ("erp",)), v("Z003", "Distributors", "الموزعون", ("erp",)),
        v("Z004", "Export customers", "عملاء التصدير", ("erp",)), v("CPD", "One-time customers", "عملاء لمرة واحدة", ("erp",))]},
    "SEGMENT": {"en": "Segment", "ar": "الشريحة", "values": [
        v("RET", "Retail", "التجزئة"), v("EDU", "Education", "التعليم"), v("GOV", "Government", "الجهات الحكومية"),
        v("COR", "Corporate", "الشركات")]},
    "GOVERNORATE": {"en": "Governorate", "ar": "المحافظة", "values": [v(c, e, a) for c, e, a in GOVS]},
    "TERRITORY": {"en": "Territory", "ar": "المنطقة البيعية", "values": [
        v("CAI-N", "Cairo North", "شمال القاهرة", parents=["01"]), v("CAI-E", "Cairo East", "شرق القاهرة", parents=["01"]),
        v("CAI-W", "Cairo West", "غرب القاهرة", parents=["01"]), v("GIZ-1", "Giza – Dokki", "الجيزة – الدقي", parents=["02"]),
        v("GIZ-2", "Giza – October", "الجيزة – أكتوبر", parents=["02"]), v("ALX-E", "Alexandria East", "شرق الإسكندرية", parents=["03"]),
        v("ALX-W", "Alexandria West", "غرب الإسكندرية", parents=["03"]), v("DEL-1", "Delta – Mansoura", "الدلتا – المنصورة", parents=["04"]),
        v("DEL-2", "Delta – Zagazig", "الدلتا – الزقازيق", parents=["05"]), v("DEL-3", "Delta – Banha", "الدلتا – بنها", parents=["06"]),
        v("DEL-4", "Delta – Tanta", "الدلتا – طنطا", parents=["07"]), v("UPE-1", "Upper Egypt – Assiut", "الصعيد – أسيوط", parents=["08"]),
        v("UPE-2", "Upper Egypt – Sohag", "الصعيد – سوهاج", parents=["09"]), v("UPE-3", "Upper Egypt – Aswan", "الصعيد – أسوان", parents=["10"])]},
    "SALES_ORG": {"en": "Sales organisation", "ar": "مؤسسة المبيعات", "values": [
        v("1000", "Nahdet Misr Publishing", "نهضة مصر للنشر"), v("2000", "Education services", "الخدمات التعليمية"),
        v("3000", "Retail stores", "منافذ البيع"), v("4000", "Export", "التصدير", ("erp",))]},
    "DIST_CHANNEL": {"en": "Distribution channel", "ar": "قناة التوزيع", "values": [
        v("10", "Direct", "مباشر", parents=["1000", "2000", "3000", "4000"]), v("20", "Wholesale", "جملة", parents=["1000", "4000"]),
        v("30", "Schools", "المدارس", parents=["1000", "2000"]), v("40", "E-commerce", "التجارة الإلكترونية", parents=["1000", "3000"])]},
    "DIVISION": {"en": "Division", "ar": "القسم", "values": [
        v("01", "Books", "الكتب", parents=["1000", "3000", "4000"]), v("02", "Educational materials", "الوسائل التعليمية", parents=["1000", "2000"]),
        v("03", "Stationery", "الأدوات المكتبية", parents=["3000"]), v("04", "Digital learning", "التعلّم الرقمي", parents=["2000"]),
        v("05", "Children's books", "كتب الأطفال", parents=["1000", "3000"])]},
    "CUSTOMER_GROUP": {"en": "Customer group", "ar": "مجموعة العملاء", "values": [
        v("A", "Key account", "عميل رئيسي"), v("B", "Standard", "عادي"), v("C", "Occasional", "غير منتظم")]},
    "PAYMENT_TERMS": {"en": "Payment terms", "ar": "شروط الدفع", "values": [
        v("0001", "Cash on delivery", "نقداً عند التسليم"), v("NT30", "Net 30 days", "صافي 30 يوماً"),
        v("NT60", "Net 60 days", "صافي 60 يوماً"), v("NT90", "Net 90 days", "صافي 90 يوماً", ("erp",)),
        v("SCH", "School term instalments", "أقساط الفصل الدراسي", ("c4c",))]},
    "PRICE_LIST": {"en": "Price list", "ar": "قائمة الأسعار", "values": [
        v("PL01", "Retail price", "سعر التجزئة"), v("PL02", "Wholesale price", "سعر الجملة"), v("PL03", "Schools price", "سعر المدارس")]},
    "CHANNEL": {"en": "Channel", "ar": "القناة", "values": [
        v("PHONE", "Phone", "الهاتف"), v("VISIT", "Field visit", "زيارة ميدانية"), v("WEB", "Web shop", "المتجر الإلكتروني"),
        v("MAIL", "Email", "البريد الإلكتروني")]},
    "CONTACT_ROLE": {"en": "Contact role", "ar": "دور جهة الاتصال", "values": [
        v("OWN", "Owner", "المالك"), v("PUR", "Purchasing", "المشتريات"), v("FIN", "Finance", "المالية"), v("PRN", "Principal", "مدير المدرسة")]},
    "BLOCK_STATUS": {"en": "Status", "ar": "الحالة", "values": [
        v("ACT", "Active", "نشط"), v("BLK", "Blocked", "محظور"), v("OBS", "Marked for deletion", "معلَّم للحذف", ("erp",))]},
    "BLOCK_REASON": {"en": "Reason", "ar": "السبب", "values": [
        v("CRD", "Credit risk", "مخاطر ائتمانية"), v("DUP", "Duplicate record", "سجل مكرر"), v("CLS", "Business closed", "توقف النشاط"),
        v("LEG", "Legal hold", "إيقاف قانوني"), v("OTH", "Other", "أخرى")]},
    "REL_TYPE": {"en": "Relationship type", "ar": "نوع العلاقة", "values": [
        v("served_by", "Served by distributor", "يخدمه موزّع"), v("branch_of", "Branch of", "فرع من"),
        v("same_group", "Same business group", "ضمن مجموعة الأعمال نفسها")]},
    "VENDOR_GROUP": {"en": "Vendor account group", "ar": "مجموعة حسابات الموردين", "values": [
        v("PRN", "Printing house", "مطبعة"), v("PAP", "Paper supplier", "مورد ورق"), v("LOG", "Logistics", "خدمات لوجستية"),
        v("SRV", "Services", "خدمات عامة")]},
    "BANK": {"en": "Bank", "ar": "البنك", "values": [
        v("NBE", "National Bank of Egypt", "البنك الأهلي المصري"), v("BMI", "Banque Misr", "بنك مصر"),
        v("CIB", "Commercial International Bank", "البنك التجاري الدولي"), v("QNB", "QNB Egypt", "بنك QNB مصر"),
        v("AAI", "Arab African International Bank", "البنك العربي الأفريقي الدولي"), v("HSB", "HSBC Egypt", "بنك HSBC مصر"),
        v("ALX", "Bank of Alexandria", "بنك الإسكندرية"), v("FAB", "First Abu Dhabi Bank Egypt", "بنك أبوظبي الأول مصر")]},
    "CURRENCY": {"en": "Currency", "ar": "العملة", "values": [
        v("EGP", "Egyptian pound", "الجنيه المصري"), v("USD", "US dollar", "الدولار الأمريكي"), v("EUR", "Euro", "اليورو")]},
    "PURCH_ORG": {"en": "Purchasing organisation", "ar": "مؤسسة المشتريات", "values": [
        v("P100", "Central purchasing", "المشتريات المركزية", ("erp",)), v("P200", "Printing purchasing", "مشتريات الطباعة", ("erp",))]},
}

# How each schema type may be presented (ADR-0015 §3). The first widget is the default.
WIDGETS = {
    "text": ["input", "textarea"],
    "longtext": ["textarea", "input"],
    "phone": ["phone"],
    "email": ["email"],
    "nid": ["nid"],
    "iban": ["iban"],
    "ref": ["select", "combo", "radio", "valueHelp"],
    "refMulti": ["multiCombo", "valueHelpMulti"],
    "number": ["number", "step"],
    "date": ["date"],
    "bool": ["switch", "checkbox"],
    "array": ["table", "cards"],
    "record": ["recordPicker"],
    "attachment": ["upload"],
}

# Request types and their starter layouts per domain: sections of field paths. The checks in util/templates.js use
# "needs" (fields the type must carry) and the flags.
TYPES = [
    {"key": "create", "icon": "sap-icon://add-document", "needs": [], "allRequired": True, "matchDefault": True},
    {"key": "change", "icon": "sap-icon://edit", "needs": [], "target": True, "matchDefault": False},
    {"key": "status", "icon": "sap-icon://locked", "needs": ["blockStatus", "blockReason"], "target": True, "matchDefault": False},
    {"key": "sensitive", "icon": "sap-icon://shield", "needs": ["attachments"], "target": True, "secondApproval": True, "matchDefault": False},
    {"key": "link", "icon": "sap-icon://chain-link", "needs": ["relType", "relTarget"], "target": True, "matchDefault": False},
]


def sec(sid, en, ar, fields, cond=None):
    o = {"id": sid, "en": en, "ar": ar, "fields": fields}
    if cond:
        o["cond"] = cond
    return o


def fl(path, **kw):
    o = {"path": path}
    if "def_" in kw:
        kw["def"] = kw.pop("def_")
    o.update(kw)
    return o


STARTERS = {
    "customers": {
        "create": [sec("s1", "Identity", "الهوية", [fl("name"), fl("nameEn"), fl("segment")]),
                   sec("s2", "Contact", "الاتصال", [fl("mobile"), fl("email")]),
                   sec("s3", "Address", "العنوان", [fl("state"), fl("territory", cascade=True), fl("city"), fl("street")]),
                   sec("s4", "Sales areas", "مناطق المبيعات", [fl("salesAreas", minRows=1, unique=["salesOrg", "distChannel", "division"])])],
        "change": [sec("s1", "What changes", "ما الذي سيتغير", [fl("mobile", prefill=True), fl("email", prefill=True)]),
                   sec("s2", "Why", "السبب", [fl("comment", required=True)])],
        "status": [sec("s1", "Status", "الحالة", [fl("blockStatus", required=True, prefill=True), fl("blockReason", required=True),
                                                    fl("effectiveDate", required=True), fl("comment")])],
        "sensitive": [sec("s1", "Tax and registration", "الضريبة والسجل", [fl("taxNumber", required=True, prefill=True), fl("commercialRegister", prefill=True)]),
                      sec("s2", "Evidence", "المستندات المؤيدة", [fl("attachments", required=True)])],
        "link": [sec("s1", "Relationship", "العلاقة", [fl("relType", required=True), fl("relTarget", required=True), fl("relFrom")])],
    },
    "vendors": {
        "create": [sec("s1", "Identity", "الهوية", [fl("name"), fl("nameEn"), fl("taxNumber"), fl("commercialRegister")]),
                   sec("s2", "Contact and address", "الاتصال والعنوان", [fl("mobile"), fl("email"), fl("state"), fl("city")]),
                   sec("s3", "Payment", "الدفع", [fl("paymentTerms"), fl("bankAccounts", minRows=1, maxRows=3, unique=["iban"])])],
        "change": [sec("s1", "What changes", "ما الذي سيتغير", [fl("mobile", prefill=True), fl("email", prefill=True), fl("street", prefill=True)]),
                   sec("s2", "Why", "السبب", [fl("comment", required=True)])],
        "status": [sec("s1", "Status", "الحالة", [fl("blockStatus", required=True, prefill=True), fl("blockReason", required=True),
                                                    fl("effectiveDate", required=True), fl("comment")])],
        "sensitive": [sec("s1", "Bank accounts", "الحسابات البنكية", [fl("bankAccounts", prefill=True, minRows=1, maxRows=3, unique=["iban"])]),
                      sec("s2", "Evidence", "المستندات المؤيدة", [fl("attachments", required=True)])],
        "link": [],
    },
}

# Workflows a template can offer (published workflows of the domain, from the Workflows registry).
WORKFLOWS = [
    {"id": "WF_CUSTOMER_CREATE", "domain": "customers", "en": "Customer creation with C4C write-back", "ar": "إنشاء عميل مع الكتابة العكسية إلى C4C", "secondApproval": False, "writeback": "c4c"},
    {"id": "WF_CUSTOMER_CREATE_ERP", "domain": "customers", "en": "Customer creation with ERP write-back", "ar": "إنشاء عميل مع الكتابة العكسية إلى ERP", "secondApproval": False, "writeback": "erp"},
    {"id": "WF_CUSTOMER_ADDRESS", "domain": "customers", "en": "Customer address and contact change", "ar": "تعديل عنوان العميل وبيانات الاتصال", "secondApproval": False, "writeback": "c4c"},
    {"id": "WF_CUSTOMER_BLOCK", "domain": "customers", "en": "Customer block / unblock", "ar": "حظر العميل أو رفع الحظر", "secondApproval": True, "writeback": "erp"},
    {"id": "WF_CUSTOMER_MERGE", "domain": "customers", "en": "Customer relationship review", "ar": "مراجعة علاقات العملاء", "secondApproval": True, "writeback": ""},
    {"id": "WF_VENDOR_CREATE", "domain": "vendors", "en": "Vendor creation", "ar": "إنشاء مورد", "secondApproval": False, "writeback": "erp"},
    {"id": "WF_VENDOR_BANK", "domain": "vendors", "en": "Vendor bank account change (two approvals)", "ar": "تعديل الحساب البنكي للمورد (موافقتان)", "secondApproval": True, "writeback": "erp"},
]

ATTACH_KINDS = [
    {"key": "cr", "en": "Commercial register extract", "ar": "مستخرج السجل التجاري"},
    {"key": "tax", "en": "Tax card", "ar": "البطاقة الضريبية"},
    {"key": "bank", "en": "Bank letter confirming the account", "ar": "خطاب من البنك يؤكد الحساب"},
    {"key": "id", "en": "ID of the authorised signatory", "ar": "إثبات هوية المفوّض بالتوقيع"},
    {"key": "school", "en": "School licence", "ar": "ترخيص المدرسة"},
]

# Roles that hold a grant on each domain (from Roles & access), shown read-only in the visibility preview.
VISIBILITY = {
    "customers": [{"en": "Customer requesters – Sales", "ar": "مقدمو طلبات العملاء – المبيعات", "users": 46},
                  {"en": "Customer data stewards", "ar": "مسؤولو بيانات العملاء", "users": 5},
                  {"en": "Credit control", "ar": "مراقبة الائتمان", "users": 8}],
    "vendors": [{"en": "Vendor requesters – Procurement", "ar": "مقدمو طلبات الموردين – المشتريات", "users": 14},
                {"en": "Vendor data stewards", "ar": "مسؤولو بيانات الموردين", "users": 3},
                {"en": "Accounts payable", "ar": "الحسابات الدائنة", "users": 6}],
}


def tpl(tid, domain, typ, target, scope, en, ar, status, version, owner, updated, sections, settings, usage=None, approver="", history=None, desc_en="", desc_ar=""):
    """target: the system the author set (c4c | erp); scope: the account type (customers) or vendor group the template is
    for, "" = all (not allowed for create)."""
    return {"id": tid, "domain": domain, "type": typ, "target": target, "accountType": scope, "en": en, "ar": ar, "descEn": desc_en, "descAr": desc_ar,
            "status": status, "version": version, "owner": owner, "approver": approver, "updated": updated,
            "sections": sections, "settings": settings, "usage": usage or {"requests": 0, "rejected": 0, "corrected": []},
            "history": history or []}


def st(match, mfields, attach, wfs):
    return {"matchCheck": match, "matchFields": mfields, "attachments": attach, "workflows": wfs}


SALES_COLS = [{"path": "salesOrg"}, {"path": "distChannel", "cascade": True}, {"path": "division", "cascade": True},
              {"path": "customerGroup"}, {"path": "paymentTerms", "required": True}, {"path": "priceList"}]

TEMPLATES = [
    tpl("TPL_CUSTOMER_CREATE", "customers", "create", "c4c", "01", "Customer – create bookshop", "إنشاء عميل: مكتبة", "published", 3, "سارة عادل", "2026-11-08 10:12",
        [sec("s1", "Identity", "الهوية", [fl("accountType"), fl("name"), fl("nameEn"), fl("segment", def_="RET"), fl("commercialRegister", required=True),
                                           fl("taxNumber", help={"en": "Printed on tax invoices.", "ar": "يُطبع على الفواتير الضريبية."})]),
         sec("s2", "Contact", "الاتصال", [fl("mobile"), fl("phone2"), fl("email")]),
         sec("s3", "Address", "العنوان", [fl("state", widget="combo"), fl("territory", widget="combo", cascade=True), fl("city"), fl("street", widget="textarea")]),
         sec("s4", "Sales areas", "مناطق المبيعات", [fl("salesAreas", minRows=1, maxRows=6, unique=["salesOrg", "distChannel", "division"], columns=SALES_COLS)])],
        st(True, ["name", "mobile", "phone2", "taxNumber"], ["cr"], ["WF_CUSTOMER_CREATE"]),
        {"requests": 412, "rejected": 28, "corrected": [{"path": "territory", "n": 17}, {"path": "mobile", "n": 11}, {"path": "salesAreas", "n": 9}]},
        approver="محمد",
        history=[{"v": 3, "date": "2026-11-08", "by": "سارة عادل", "en": "Sales areas as a table", "ar": "مناطق المبيعات كجدول"},
                 {"v": 2, "date": "2026-07-14", "by": "سارة عادل", "en": "Territory follows the governorate", "ar": "المنطقة البيعية تتبع المحافظة"},
                 {"v": 1, "date": "2026-03-02", "by": "محمد", "en": "First version", "ar": "الإصدار الأول"}],
        desc_en="A new bookshop, with its sales areas.", desc_ar="مكتبة جديدة مع مناطق المبيعات الخاصة بها."),
    tpl("TPL_CUSTOMER_CREATE_SCHOOL", "customers", "create", "c4c", "02", "Customer – create school", "إنشاء عميل: مدرسة", "published", 2, "سارة عادل", "2026-10-19 12:30",
        [sec("s1", "School", "المدرسة", [fl("accountType"), fl("name"), fl("nameEn"), fl("segment", def_="EDU", readonly=True)]),
         sec("s2", "Contact", "الاتصال", [fl("mobile"), fl("email", required=True),
                                           fl("contacts", minRows=1, maxRows=4, columns=[{"path": "contactName"}, {"path": "contactRole", "required": True}, {"path": "contactMobile"}])]),
         sec("s3", "Address", "العنوان", [fl("state", widget="combo"), fl("territory", widget="combo", cascade=True), fl("street")]),
         sec("s4", "Sales areas", "مناطق المبيعات", [fl("salesAreas", minRows=1, maxRows=2, unique=["salesOrg", "distChannel", "division"], columns=SALES_COLS)]),
         sec("s5", "Documents", "المستندات", [fl("attachments", required=True)])],
        st(True, ["name", "mobile"], ["school"], ["WF_CUSTOMER_CREATE"]),
        {"requests": 188, "rejected": 11, "corrected": [{"path": "contacts", "n": 6}]}, approver="محمد",
        desc_en="A new school account, with the principal and the school licence.", desc_ar="حساب مدرسة جديد، مع مدير المدرسة وترخيصها."),
    tpl("TPL_CUSTOMER_CREATE_TEACHER", "customers", "create", "c4c", "05", "Customer – create teacher", "إنشاء عميل: معلّم", "published", 1, "محمد", "2026-11-12 15:20",
        [sec("s1", "Teacher", "المعلّم", [fl("accountType"), fl("name"), fl("nationalId", required=True), fl("mobile"), fl("email"),
                                           fl("parentAccount", help={"en": "The school the teacher works at, if it is a customer.", "ar": "المدرسة التي يعمل بها المعلّم إن كانت عميلاً."})]),
         sec("s2", "Address", "العنوان", [fl("state", widget="combo"), fl("territory", widget="combo", cascade=True)]),
         sec("s3", "Sales area", "منطقة المبيعات", [fl("salesAreas", minRows=1, maxRows=1, widget="cards",
                                                         columns=[{"path": "salesOrg"}, {"path": "distChannel", "cascade": True}, {"path": "division", "cascade": True}])])],
        st(True, ["name", "mobile", "nationalId"], [], ["WF_CUSTOMER_CREATE"]),
        {"requests": 64, "rejected": 2, "corrected": []}, approver="سارة عادل",
        desc_en="A teacher buying directly: no tax, commercial register or price list fields.", desc_ar="معلّم يشتري مباشرة: دون حقول الضريبة أو السجل التجاري أو قائمة الأسعار."),
    tpl("TPL_CUSTOMER_CREATE_DIST", "customers", "create", "erp", "", "Customer – create in ERP", "إنشاء عميل في ERP", "published", 2, "سارة عادل", "2026-09-30 10:05",
        [sec("s1", "Identity", "الهوية", [fl("name"), fl("nameEn"), fl("accountGroup", def_="Z003"), fl("taxNumber", required=True), fl("commercialRegister", required=True)]),
         sec("s2", "Contact and address", "الاتصال والعنوان", [fl("mobile"), fl("email"), fl("state"), fl("city"), fl("street")]),
         sec("s3", "Sales areas", "مناطق المبيعات", [fl("salesAreas", minRows=1, unique=["salesOrg", "distChannel", "division"], columns=SALES_COLS), fl("creditLimit", widget="step", required=True)]),
         sec("s4", "Documents", "المستندات", [fl("attachments", required=True)])],
        st(True, ["name", "mobile", "taxNumber"], ["cr", "tax"], ["WF_CUSTOMER_CREATE_ERP"]),
        {"requests": 41, "rejected": 5, "corrected": [{"path": "creditLimit", "n": 4}]}, approver="محمد",
        desc_en="A new ERP customer (distributors, one-time customers), with tax data and a credit limit. ERP validates the account type.", desc_ar="عميل جديد في ERP (موزعون وعملاء لمرة واحدة) مع البيانات الضريبية وحد الائتمان. يتحقق ERP من نوع الحساب."),
    tpl("TPL_CUSTOMER_CHANGE", "customers", "change", "c4c", "", "Customer – change address and contact", "تعديل عنوان العميل وبيانات الاتصال", "published", 2, "محمد", "2026-09-21 13:40",
        [sec("s1", "Contact", "الاتصال", [fl("mobile", prefill=True), fl("phone2", prefill=True), fl("email", prefill=True)]),
         sec("s2", "Address", "العنوان", [fl("state", prefill=True, widget="combo"), fl("territory", prefill=True, cascade=True), fl("city", prefill=True), fl("street", prefill=True)]),
         sec("s3", "Why", "السبب", [fl("comment", required=True)])],
        st(True, ["mobile", "phone2"], [], ["WF_CUSTOMER_ADDRESS"]),
        {"requests": 268, "rejected": 9, "corrected": [{"path": "territory", "n": 6}]}, approver="سارة عادل",
        history=[{"v": 2, "date": "2026-09-21", "by": "محمد", "en": "Landline added", "ar": "إضافة الهاتف الأرضي"},
                 {"v": 1, "date": "2026-04-11", "by": "محمد", "en": "First version", "ar": "الإصدار الأول"}],
        desc_en="Change the phones, email or address of an existing customer.", desc_ar="تعديل الهواتف أو البريد أو العنوان لعميل قائم."),
    tpl("TPL_CUSTOMER_SALESAREA", "customers", "change", "erp", "", "Customer – extend to sales areas", "توسيع العميل إلى مناطق مبيعات", "draft", 1, "محمد", "2026-11-22 16:05",
        [sec("s1", "Sales areas", "مناطق المبيعات", [fl("salesAreas", prefill=True, minRows=1, unique=["salesOrg", "distChannel", "division"],
                                                          columns=[{"path": "salesOrg"}, {"path": "distChannel", "cascade": True}, {"path": "division", "cascade": True},
                                                                   {"path": "customerGroup"}, {"path": "paymentTerms"}, {"path": "priceList"}])]),
         sec("s2", "Why", "السبب", [fl("comment")])],
        st(False, [], [], []),
        desc_en="Add divisions or channels to an existing customer, one row per sales area.", desc_ar="إضافة أقسام أو قنوات لعميل قائم، صف لكل منطقة مبيعات."),
    tpl("TPL_CUSTOMER_BLOCK", "customers", "status", "erp", "", "Customer – block or unblock", "حظر العميل أو رفع الحظر", "inReview", 1, "سارة عادل", "2026-11-20 09:30",
        [sec("s1", "Status", "الحالة", [fl("blockStatus", required=True, prefill=True, widget="radio"), fl("blockReason", required=True),
                                         fl("effectiveDate", required=True),
                                         fl("comment", cond={"field": "blockReason", "op": "eq", "value": "OTH", "effect": "require"})])],
        st(False, [], [], ["WF_CUSTOMER_BLOCK"]),
        desc_en="Block a customer for credit, legal or duplicate reasons, or lift the block.", desc_ar="حظر عميل لأسباب ائتمانية أو قانونية أو للتكرار، أو رفع الحظر."),
    tpl("TPL_CUSTOMER_LINK", "customers", "link", "c4c", "02", "School – link to a distributor", "ربط مدرسة بموزّع", "published", 1, "محمد", "2026-10-02 11:15",
        [sec("s1", "Relationship", "العلاقة", [fl("accountType"), fl("relType", required=True, widget="radio", def_="served_by"), fl("relTarget", required=True), fl("relFrom")])],
        st(False, [], [], ["WF_CUSTOMER_MERGE"]),
        {"requests": 57, "rejected": 4, "corrected": []}, approver="سارة عادل",
        desc_en="Say which distributor serves a school.", desc_ar="تحديد الموزّع الذي يخدم مدرسة."),
    tpl("TPL_VENDOR_CREATE", "vendors", "create", "erp", "", "Vendor – create", "إنشاء مورد", "published", 4, "هالة سمير", "2026-10-28 14:22",
        [sec("s1", "Identity", "الهوية", [fl("name"), fl("nameEn"), fl("vendorGroup"), fl("taxNumber"), fl("commercialRegister", required=True)]),
         sec("s2", "Contact and address", "الاتصال والعنوان", [fl("mobile"), fl("email"), fl("state", widget="combo"), fl("city")]),
         sec("s3", "Payment", "الدفع", [fl("paymentTerms"), fl("purchasingOrg", def_="P200"), fl("bankAccounts", minRows=1, maxRows=3, unique=["iban"])]),
         sec("s4", "Documents", "المستندات", [fl("attachments", required=True)])],
        st(True, ["name", "taxNumber", "mobile"], ["cr", "tax"], ["WF_VENDOR_CREATE"]),
        {"requests": 96, "rejected": 7, "corrected": [{"path": "bankAccounts", "n": 5}]}, approver="محمد",
        desc_en="A new printing house, paper supplier or service vendor.", desc_ar="مطبعة أو مورد ورق أو مورد خدمات جديد."),
    tpl("TPL_VENDOR_BANK", "vendors", "sensitive", "erp", "", "Vendor – change bank account", "تعديل الحساب البنكي للمورد", "published", 2, "هالة سمير", "2026-08-30 10:00",
        [sec("s1", "Bank accounts", "الحسابات البنكية", [fl("bankAccounts", prefill=True, minRows=1, maxRows=3, unique=["iban"])]),
         sec("s2", "Evidence", "المستندات المؤيدة", [fl("attachments", required=True)])],
        st(False, [], ["bank", "id"], ["WF_VENDOR_BANK"]),
        {"requests": 38, "rejected": 5, "corrected": [{"path": "bankAccounts", "n": 4}]}, approver="محمد",
        desc_en="Replace or add a vendor bank account, with the bank's letter and two approvals.", desc_ar="استبدال حساب بنكي للمورد أو إضافة حساب، مع خطاب البنك وموافقتين."),
    tpl("TPL_CUSTOMER_CREATE_V0", "customers", "create", "c4c", "01", "Customer – create (one form for all types)", "إنشاء عميل (نموذج واحد لكل الأنواع)", "archived", 2, "محمد", "2026-06-01 08:00",
        [sec("s1", "Identity", "الهوية", [fl("accountType"), fl("name"), fl("mobile"), fl("state")])],
        st(True, ["name", "mobile"], [], ["WF_CUSTOMER_CREATE"]),
        {"requests": 1904, "rejected": 233, "corrected": [{"path": "state", "n": 140}]}, approver="سارة عادل",
        desc_en="Replaced by one create template per account type.", desc_ar="استُبدل بقالب إنشاء لكل نوع حساب."),
]

# A sample of existing records the preview uses for the "record to change" picker, pre-fill and the duplicate check.
RECORDS = {
    "customers": [
        {"id": "GR-C-000184", "accountGroup": "Z001", "name": "مكتبة الشروق", "nameEn": "Al Shorouk Bookshop", "accountType": "01", "segment": "RET", "mobile": "01001234567", "phone2": "0223334444",
         "email": "info@shorouk-books.example", "state": "01", "territory": "CAI-N", "city": "القاهرة", "street": "12 شارع طلعت حرب", "blockStatus": "ACT", "taxNumber": "312-456-789",
         "salesAreas": [{"salesOrg": "1000", "distChannel": "10", "division": "01", "customerGroup": "A", "paymentTerms": "NT30", "priceList": "PL01"},
                        {"salesOrg": "3000", "distChannel": "40", "division": "05", "customerGroup": "B", "paymentTerms": "0001", "priceList": "PL01"}]},
        {"id": "GR-C-000231", "accountGroup": "Z002", "name": "مدرسة النور الدولية", "nameEn": "Al Nour International School", "accountType": "02", "segment": "EDU", "mobile": "01112223344",
         "email": "procurement@alnour.example", "state": "02", "territory": "GIZ-2", "city": "6 أكتوبر", "street": "المحور المركزي", "blockStatus": "ACT",
         "salesAreas": [{"salesOrg": "2000", "distChannel": "30", "division": "02", "customerGroup": "A", "paymentTerms": "NT60", "priceList": "PL03"}]},
        {"id": "GR-C-000377", "accountGroup": "Z003", "name": "دار المعرفة للتوزيع", "nameEn": "Dar Al Maarefa Distribution", "accountType": "03", "segment": "RET", "mobile": "01223456789",
         "email": "sales@maarefa.example", "state": "03", "territory": "ALX-E", "city": "الإسكندرية", "street": "طريق الحرية", "blockStatus": "ACT", "taxNumber": "455-120-008",
         "salesAreas": [{"salesOrg": "1000", "distChannel": "20", "division": "01", "customerGroup": "A", "paymentTerms": "NT60", "priceList": "PL02"}]},
        {"id": "GR-C-000518", "accountGroup": "Z001", "name": "أحمد محمود السيد", "nameEn": "Ahmed Mahmoud El Sayed", "accountType": "05", "segment": "EDU", "mobile": "01098765432",
         "nationalId": "28503120101234", "state": "01", "territory": "CAI-E", "parentAccount": "GR-C-000231", "blockStatus": "ACT",
         "salesAreas": [{"salesOrg": "2000", "distChannel": "10", "division": "04"}]},
        {"id": "GR-C-000533", "accountGroup": "Z001", "name": "منى عبد الرحمن", "nameEn": "Mona Abdel Rahman", "accountType": "05", "segment": "EDU", "mobile": "01001234567",
         "state": "01", "territory": "CAI-N", "blockStatus": "ACT", "salesAreas": [{"salesOrg": "2000", "distChannel": "10", "division": "04"}]},
        {"id": "GR-C-000412", "accountGroup": "Z001", "name": "مكتبة الأسرة", "nameEn": "Family Bookshop", "accountType": "01", "segment": "RET", "mobile": "01009876543",
         "state": "04", "territory": "DEL-1", "city": "المنصورة", "street": "شارع الجمهورية", "blockStatus": "BLK"},
    ],
    "vendors": [
        {"id": "GR-V-000045", "name": "مطابع الأهرام التجارية", "nameEn": "Al Ahram Commercial Press", "vendorGroup": "PRN", "taxNumber": "200-300-400", "mobile": "01005556677",
         "email": "ap@ahrampress.example", "state": "06", "city": "قليوب", "street": "المنطقة الصناعية", "blockStatus": "ACT", "paymentTerms": "NT60",
         "bankAccounts": [{"bank": "NBE", "iban": "EG380019000500000000263180002", "holder": "مطابع الأهرام التجارية", "currency": "EGP"}]},
        {"id": "GR-V-000088", "name": "الشركة المصرية لتجارة الورق", "nameEn": "Egyptian Paper Trading Co.", "vendorGroup": "PAP", "taxNumber": "210-450-610", "mobile": "01227778899",
         "state": "03", "city": "الإسكندرية", "street": "الميناء الغربي", "blockStatus": "ACT", "paymentTerms": "NT30",
         "bankAccounts": [{"bank": "CIB", "iban": "EG800002001156789012345180002", "holder": "الشركة المصرية لتجارة الورق", "currency": "EGP"},
                          {"bank": "QNB", "iban": "EG270037000108110012345678901", "holder": "الشركة المصرية لتجارة الورق", "currency": "USD"}]},
    ],
}

# ---------------------------------------------------------------------------------------------------------------------
# Products (every sold item: books, e-books, educational kits, stationery…; ERP material master) and Employees (Orgarise HR)
SCHEMA["products"] = [
    grp("identity", "Product", "المنتج", [
        f("name", "Product name (Arabic)", "اسم المنتج (عربي)", "text", True),
        f("nameEn", "Product name (English)", "اسم المنتج (إنجليزي)", "text"),
        f("materialType", "Material type", "نوع المادة", "ref", True, "MATERIAL_TYPE"),
        f("materialGroup", "Product group", "مجموعة المنتجات", "ref", True, "MATERIAL_GROUP"),
        f("baseUnit", "Base unit", "وحدة القياس الأساسية", "ref", True, "UNIT"),
        f("ean", "Barcode (EAN)", "الباركود (EAN)", "text"),
    ]),
    grp("book", "Book details", "بيانات الكتاب", [
        f("isbn", "ISBN", "الرقم الدولي (ISBN)", "isbn"),
        f("authorName", "Author (as printed)", "المؤلف (كما في الكتاب)", "text"),
        f("edition", "Edition", "الطبعة", "number"),
        f("pages", "Pages", "عدد الصفحات", "number"),
        f("weight", "Weight (kg)", "الوزن (كجم)", "number"),
        f("gradeLevels", "Grade levels", "المراحل الدراسية", "refMulti", False, "GRADE"),
    ]),
    grp("sales", "Sales", "المبيعات", [
        f("price", "Price (EGP)", "السعر (ج.م)", "number", True),
        f("plants", "Plants", "المصانع والمخازن", "array", cols=[
            f("plant", "Plant", "المصنع / المخزن", "ref", True, "PLANT"),
            f("plantStatus", "Plant status", "حالة المادة في المصنع", "ref", False, "PLANT_STATUS"),
            f("reorderPoint", "Reorder point", "حد إعادة الطلب", "number"),
        ]),
    ]),
    grp("status", "Status", "الحالة", [
        f("blockStatus", "Sales status", "حالة البيع", "ref", False, "SALES_STATUS"),
        f("blockReason", "Reason", "السبب", "ref", False, "PRODUCT_REASON"),
        f("effectiveDate", "Effective date", "تاريخ السريان", "date"),
        f("comment", "Comment", "ملاحظات", "longtext"),
    ]),
    grp("docs", "Documents", "المستندات", [f("attachments", "Attachments", "المرفقات", "attachment")]),
]
SCHEMA["employees"] = [
    grp("identity", "Person", "الشخص", [
        f("name", "Full name (Arabic)", "الاسم الكامل (عربي)", "text", True),
        f("nameEn", "Full name (English)", "الاسم الكامل (إنجليزي)", "text", True),
        f("nationalId", "National ID", "الرقم القومي", "nid", True),
        f("birthDate", "Date of birth", "تاريخ الميلاد", "date"),
        f("mobile", "Mobile", "الهاتف المحمول", "phone", True),
        f("email", "Work email", "البريد الإلكتروني للعمل", "email"),
        f("state", "Governorate", "المحافظة", "ref", False, "GOVERNORATE"),
    ]),
    grp("job", "Job", "الوظيفة", [
        f("employeeClass", "Employee class", "فئة الموظف", "ref", True, "EMP_CLASS"),
        f("department", "Department", "الإدارة", "ref", True, "DEPARTMENT"),
        f("jobTitle", "Job title", "المسمى الوظيفي", "ref", True, "JOB_TITLE", parent="department"),
        f("location", "Location", "مقر العمل", "ref", True, "LOCATION"),
        f("manager", "Manager", "المدير المباشر", "record"),
        f("hireDate", "Hire date", "تاريخ التعيين", "date", True),
    ]),
    grp("payroll", "Payroll", "الرواتب", [
        f("bankAccounts", "Payroll bank account", "الحساب البنكي للراتب", "array", cols=[
            f("bank", "Bank", "البنك", "ref", True, "BANK"),
            f("iban", "IBAN", "رقم الحساب الدولي (IBAN)", "iban", True),
            f("holder", "Account holder", "صاحب الحساب", "text", True),
        ]),
    ]),
    grp("status", "Leaving", "انتهاء الخدمة", [
        f("blockStatus", "Employment status", "حالة التوظيف", "ref", False, "EMP_STATUS"),
        f("blockReason", "Reason for leaving", "سبب انتهاء الخدمة", "ref", False, "EXIT_REASON"),
        f("effectiveDate", "Last working day", "آخر يوم عمل", "date"),
        f("comment", "Comment", "ملاحظات", "longtext"),
    ]),
    grp("docs", "Documents", "المستندات", [f("attachments", "Attachments", "المرفقات", "attachment")]),
]
SRC["products"] = {
    "name": {"erp": "mm.makt.MAKTX"}, "nameEn": {"erp": "mm.makt.MAKTX_EN"}, "materialType": {"erp": "mm.mara.MTART"}, "materialGroup": {"erp": "mm.mara.MATKL"},
    "isbn": {"erp": "mm.mara.ZZISBN"}, "ean": {"erp": "mm.mara.EAN11"}, "baseUnit": {"erp": "mm.mara.MEINS"}, "authorName": {"erp": "mm.mara.ZZAUTHOR"}, "edition": {"erp": "mm.mara.ZZEDITION"}, "pages": {"erp": "mm.mara.ZZPAGES"},
    "weight": {"erp": "mm.mara.BRGEW"}, "gradeLevels": {"erp": "mm.mara.ZZGRADES"}, "price": {"erp": "sd.a004.KBETR"},
    "plants": {"erp": "mm.marc", "cols": {"plant": {"erp": "WERKS"}, "plantStatus": {"erp": "MMSTA"}, "reorderPoint": {"erp": "MINBE"}}},
    "blockStatus": {"erp": "mm.mvke.VMSTA"}, "blockReason": {"erp": REQ}, "effectiveDate": {"erp": REQ}, "comment": {"erp": REQ}, "attachments": {"erp": REQ},
}
SRC["employees"] = {
    # Orgarise (HR/payroll) by default; SAP SuccessFactors Employee Central for a company that runs it (ADR-0018).
    # Orgarise: Its API or export is not known yet: the tables below are placeholders to replace with the real ones.
    "name": {"org": "employee.name_ar", "sf": "PerPersonal.displayName_ar"}, "nameEn": {"org": "employee.name_en", "sf": "PerPersonal.displayName"}, "nationalId": {"org": "employee.national_id", "sf": "PerNationalId.nationalId"},
    "birthDate": {"org": "employee.birth_date", "sf": "PerPerson.dateOfBirth"}, "mobile": {"org": "employee.mobile", "sf": "PerPhone.phoneNumber"}, "email": {"org": "employee.email", "sf": "PerEmail.emailAddress"},
    "state": {"org": "employee.governorate", "sf": "PerAddressDEFLT.province"}, "employeeClass": {"org": "employee_job.contract_type", "sf": "EmpJob.employeeClass"}, "department": {"org": "employee_job.department", "sf": "EmpJob.department"},
    "jobTitle": {"org": "employee_job.job_title", "sf": "EmpJob.jobCode"}, "location": {"org": "employee_job.location", "sf": "EmpJob.location"}, "manager": {"org": "employee_job.manager_id", "sf": "EmpJob.managerId"},
    "hireDate": {"org": "employee.hire_date", "sf": "EmpEmployment.startDate"},
    "bankAccounts": {"org": "employee_bank", "sf": "PaymentInformationDetailV3", "cols": {"bank": {"org": "bank", "sf": "bank"}, "iban": {"org": "iban", "sf": "iban"}, "holder": {"org": "account_holder", "sf": "accountOwner"}}},
    "blockStatus": {"org": "employee.status", "sf": "EmpJob.emplStatus"}, "blockReason": {"org": "employee.status_reason", "sf": "EmpJob.eventReason"}, "effectiveDate": {"org": "employee.end_date", "sf": "EmpEmploymentTermination.endDate"},
    "comment": {"org": REQ, "sf": REQ}, "attachments": {"org": REQ, "sf": REQ},
}
REF.update({
    "MATERIAL_TYPE": {"en": "Material type", "ar": "نوع المادة", "values": [
        v("ZBOK", "Printed book", "كتاب مطبوع", ("erp",)), v("ZEBK", "E-book", "كتاب إلكتروني", ("erp",)),
        v("ZEDU", "Educational kit", "حقيبة تعليمية", ("erp",)), v("ZSTA", "Stationery", "أدوات مكتبية", ("erp",)),
        v("ZDIG", "Digital subscription", "اشتراك رقمي", ("erp",)), v("ZMER", "Merchandise", "منتجات ترويجية", ("erp",))]},
    # A tree inside the list (ADR-0017 §2): Category → Group, chosen at the group level (leaves only)
    "MATERIAL_GROUP": {"en": "Product group", "ar": "مجموعة المنتجات", "levels": [{"en": "Category", "ar": "الفئة"}, {"en": "Group", "ar": "المجموعة"}], "leafOnly": True, "values": [
        dict(v("BOOK", "Books", "الكتب", ("erp",)), node=True), dict(v("SUPP", "Supplies and tools", "المستلزمات والأدوات", ("erp",)), node=True),
        dict(v("DIGI", "Digital", "الرقمي", ("erp",)), node=True),
        dict(v("SCHL", "School books", "الكتب المدرسية", ("erp",)), up="BOOK"), dict(v("CHLD", "Children's books", "كتب الأطفال", ("erp",)), up="BOOK"),
        dict(v("NOVL", "Fiction and general", "الروايات والكتب العامة", ("erp",)), up="BOOK"),
        dict(v("LRNG", "Learning tools", "الوسائل التعليمية", ("erp",)), up="SUPP"), dict(v("OFFC", "Office and school supplies", "الأدوات المكتبية والمدرسية", ("erp",)), up="SUPP"),
        dict(v("PLTF", "Digital platforms", "المنصات الرقمية", ("erp",)), up="DIGI")]},
    "UNIT": {"en": "Unit", "ar": "الوحدة", "values": [
        v("EA", "Each", "قطعة", ("erp",)), v("PAK", "Pack", "عبوة", ("erp",)), v("SET", "Set", "طقم", ("erp",)), v("LIC", "Licence", "ترخيص", ("erp",))]},
    "GRADE": {"en": "Grade level", "ar": "المرحلة الدراسية", "values": [
        v("KG", "Kindergarten", "رياض الأطفال", ("erp",)), v("PRI", "Primary", "الابتدائية", ("erp",)), v("PREP", "Preparatory", "الإعدادية", ("erp",)),
        v("SEC", "Secondary", "الثانوية", ("erp",))]},
    "PLANT": {"en": "Plant", "ar": "المصنع / المخزن", "values": [
        v("1100", "6th of October printing plant", "مطبعة السادس من أكتوبر", ("erp",)), v("1200", "Cairo central warehouse", "المخزن المركزي بالقاهرة", ("erp",)),
        v("1300", "Alexandria warehouse", "مخزن الإسكندرية", ("erp",))]},
    "PLANT_STATUS": {"en": "Plant status", "ar": "حالة المادة في المصنع", "values": [
        v("00", "Active", "نشط", ("erp",)), v("01", "Blocked for purchasing", "محظور للشراء", ("erp",)), v("02", "Phase out", "إيقاف تدريجي", ("erp",))]},
    "SALES_STATUS": {"en": "Sales status", "ar": "حالة البيع", "values": [
        v("AV", "Available", "متاح للبيع", ("erp",)), v("BL", "Blocked for sale", "محظور البيع", ("erp",)), v("OP", "Out of print", "نفدت الطبعة", ("erp",))]},
    "PRODUCT_REASON": {"en": "Reason", "ar": "السبب", "values": [
        v("CUR", "Curriculum changed", "تغيّر المنهج", ("erp",)), v("ERR", "Defect or printing error", "عيب أو خطأ طباعة", ("erp",)), v("RIG", "Rights expired", "انتهاء حقوق النشر", ("erp",)),
        v("OTH", "Other", "أخرى", ("erp",))]},
    "EMP_CLASS": {"en": "Employee class", "ar": "فئة الموظف", "values": [
        v("P", "Permanent", "دائم", ("org", "sf")), v("C", "Fixed-term contract", "عقد محدد المدة", ("org", "sf")), v("I", "Intern", "متدرب", ("org", "sf")),
        v("S", "Seasonal (book fair)", "موسمي (معرض الكتاب)", ("org", "sf"))]},
    "DEPARTMENT": {"en": "Department", "ar": "الإدارة", "values": [
        v("PUB", "Publishing", "النشر", ("org", "sf")), v("SAL", "Sales", "المبيعات", ("org", "sf")), v("EDU", "Education services", "الخدمات التعليمية", ("org", "sf")),
        v("FIN", "Finance", "المالية", ("org", "sf")), v("IT", "IT and data", "تقنية المعلومات والبيانات", ("org", "sf"))]},
    "JOB_TITLE": {"en": "Job title", "ar": "المسمى الوظيفي", "values": [
        v("EDT", "Editor", "محرر", ("org", "sf"), ["PUB"]), v("DSG", "Designer", "مصمم", ("org", "sf"), ["PUB"]), v("REP", "Sales representative", "مندوب مبيعات", ("org", "sf"), ["SAL"]),
        v("KAM", "Key account manager", "مدير حسابات رئيسية", ("org", "sf"), ["SAL"]), v("TRN", "Trainer", "مدرب", ("org", "sf"), ["EDU"]),
        v("ACC", "Accountant", "محاسب", ("org", "sf"), ["FIN"]), v("DST", "Data steward", "مسؤول بيانات", ("org", "sf"), ["IT"]), v("DEV", "Developer", "مطوّر", ("org", "sf"), ["IT"])]},
    "LOCATION": {"en": "Location", "ar": "مقر العمل", "values": [
        v("HQ", "Head office – 6th of October", "المقر الرئيسي – السادس من أكتوبر", ("org", "sf")), v("CAI", "Cairo branch", "فرع القاهرة", ("org", "sf")),
        v("ALX", "Alexandria branch", "فرع الإسكندرية", ("org", "sf")), v("PLT", "Printing plant", "المطبعة", ("org", "sf"))]},
    "EMP_STATUS": {"en": "Employment status", "ar": "حالة التوظيف", "values": [
        v("A", "Active", "على رأس العمل", ("org", "sf")), v("T", "Terminated", "انتهت الخدمة", ("org", "sf")), v("U", "Unpaid leave", "إجازة بدون أجر", ("org", "sf"))]},
    "EXIT_REASON": {"en": "Reason for leaving", "ar": "سبب انتهاء الخدمة", "values": [
        v("RES", "Resignation", "استقالة", ("org", "sf")), v("END", "End of contract", "انتهاء العقد", ("org", "sf")), v("RET", "Retirement", "تقاعد", ("org", "sf")),
        v("DIS", "Dismissal", "فصل", ("org", "sf"))]},
})
REF["BANK"]["values"] = [dict(x, systems=x["systems"] + ["org", "sf"]) for x in REF["BANK"]["values"]]
REF["GOVERNORATE"]["values"] = [dict(x, systems=x["systems"] + ["org", "sf"]) for x in REF["GOVERNORATE"]["values"]]
UNAPPROVED.update({("MATERIAL_GROUP", "erp"): 3, ("DEPARTMENT", "org"): 1})
WIDGETS["isbn"] = ["isbn"]

STARTERS["products"] = {
    "create": [sec("s1", "Product", "المنتج", [fl("materialType"), fl("name"), fl("nameEn"), fl("materialGroup"), fl("baseUnit")]),
               sec("s2", "Sales", "المبيعات", [fl("price"), fl("plants", minRows=1, unique=["plant"])])],
    "change": [sec("s1", "What changes", "ما الذي سيتغير", [fl("price", prefill=True)]), sec("s2", "Why", "السبب", [fl("comment", required=True)])],
    "status": [sec("s1", "Status", "الحالة", [fl("blockStatus", required=True, prefill=True), fl("blockReason", required=True), fl("effectiveDate", required=True), fl("comment")])],
    "sensitive": [], "link": [],
}
STARTERS["employees"] = {
    "create": [sec("s1", "Person", "الشخص", [fl("name"), fl("nameEn"), fl("nationalId"), fl("mobile"), fl("email")]),
               sec("s2", "Job", "الوظيفة", [fl("employeeClass"), fl("department"), fl("jobTitle", cascade=True), fl("location"), fl("manager"), fl("hireDate")])],
    "change": [sec("s1", "Job", "الوظيفة", [fl("department", prefill=True), fl("jobTitle", prefill=True, cascade=True), fl("location", prefill=True), fl("manager", prefill=True)]),
               sec("s2", "When", "متى", [fl("effectiveDate", required=True), fl("comment")])],
    "status": [sec("s1", "Leaving", "انتهاء الخدمة", [fl("blockStatus", required=True, prefill=True), fl("blockReason", required=True), fl("effectiveDate", required=True), fl("comment")])],
    "sensitive": [sec("s1", "Payroll bank account", "الحساب البنكي للراتب", [fl("bankAccounts", prefill=True, minRows=1, maxRows=1)]),
                  sec("s2", "Evidence", "المستندات المؤيدة", [fl("attachments", required=True)])],
    "link": [],
}
WORKFLOWS.extend([
    {"id": "WF_BOOK_CREATE", "domain": "products", "en": "New product with ERP material creation", "ar": "منتج جديد مع إنشاء المادة في ERP", "secondApproval": False, "writeback": "erp"},
    {"id": "WF_BOOK_PRICE", "domain": "products", "en": "Price change (finance approval)", "ar": "تعديل السعر (موافقة المالية)", "secondApproval": True, "writeback": "erp"},
    {"id": "WF_BOOK_ISBN", "domain": "products", "en": "ISBN and catalogue review", "ar": "مراجعة الرقم الدولي والكتالوج", "secondApproval": False, "writeback": ""},
    {"id": "WF_EMPLOYEE_HIRE", "domain": "employees", "en": "New hire in Orgarise", "ar": "تعيين جديد في Orgarise", "secondApproval": False, "writeback": "org"},
    {"id": "WF_EMPLOYEE_JOB", "domain": "employees", "en": "Job change with HR approval", "ar": "تغيير الوظيفة بموافقة الموارد البشرية", "secondApproval": False, "writeback": "org"},
    {"id": "WF_EMPLOYEE_BANK", "domain": "employees", "en": "Payroll bank account change (two approvals)", "ar": "تعديل حساب الراتب (موافقتان)", "secondApproval": True, "writeback": "org"},
    {"id": "WF_EMPLOYEE_EXIT", "domain": "employees", "en": "Employee exit", "ar": "انتهاء خدمة موظف", "secondApproval": True, "writeback": "org"},
])
ATTACH_KINDS.extend([
    {"key": "rights", "en": "Publishing rights contract", "ar": "عقد حقوق النشر"},
    {"key": "offer", "en": "Signed offer letter", "ar": "خطاب العرض الموقّع"},
    {"key": "resign", "en": "Resignation letter", "ar": "خطاب الاستقالة"},
])
VISIBILITY["products"] = [{"en": "Editorial and product managers", "ar": "مديرو التحرير والمنتجات", "users": 12},
                          {"en": "Product data stewards", "ar": "مسؤولو بيانات المنتجات", "users": 3}, {"en": "Pricing – Finance", "ar": "التسعير – المالية", "users": 4}]
VISIBILITY["employees"] = [{"en": "HR business partners", "ar": "شركاء الموارد البشرية", "users": 7},
                           {"en": "Employee data stewards", "ar": "مسؤولو بيانات الموظفين", "users": 2}, {"en": "Payroll", "ar": "الرواتب", "users": 3}]

TEMPLATES.extend([
    tpl("TPL_PRODUCT_CREATE", "products", "create", "erp", "", "Product – create", "إنشاء منتج", "published", 3, "كريم فوزي", "2026-10-14 11:40",
        [sec("s1", "Product", "المنتج", [fl("materialType", def_="ZBOK"), fl("name"), fl("nameEn"), fl("materialGroup", widget="combo"), fl("baseUnit", def_="EA"), fl("ean")]),
         sec("s1b", "Book details", "بيانات الكتاب", [fl("isbn"), fl("authorName"), fl("edition", widget="step", def_=1), fl("pages"), fl("gradeLevels")],
             cond={"field": "materialType", "op": "in", "value": ["ZBOK", "ZEBK"], "effect": "show"}),
         sec("s2", "Sales", "المبيعات", [fl("price"), fl("weight"), fl("plants", minRows=1, unique=["plant"])]),
         sec("s3", "Documents", "المستندات", [fl("attachments")])],
        st(True, ["name", "isbn"], ["rights"], ["WF_BOOK_CREATE"]),
        {"requests": 236, "rejected": 19, "corrected": [{"path": "materialGroup", "n": 12}, {"path": "isbn", "n": 7}]}, approver="محمد",
        desc_en="Any new sold item — book, e-book, educational kit, stationery, subscription — with its plants and price. Book details show for books only.", desc_ar="أي منتج جديد للبيع — كتاب أو كتاب إلكتروني أو حقيبة تعليمية أو أدوات مكتبية أو اشتراك — مع المصانع والسعر. تظهر بيانات الكتاب للكتب فقط."),
    tpl("TPL_PRODUCT_PRICE", "products", "sensitive", "erp", "", "Product – change price", "تعديل سعر المنتج", "published", 2, "كريم فوزي", "2026-09-02 09:10",
        [sec("s1", "Price", "السعر", [fl("price", prefill=True), fl("effectiveDate", required=True)]),
         sec("s2", "Evidence", "المستندات المؤيدة", [fl("comment", required=True), fl("attachments", required=True)])],
        st(False, [], ["rights"], ["WF_BOOK_PRICE"]),
        {"requests": 154, "rejected": 6, "corrected": []}, approver="محمد",
        desc_en="Change a product's price, approved by finance before it reaches ERP pricing.", desc_ar="تعديل سعر منتج بموافقة المالية قبل وصوله إلى تسعير ERP."),
    tpl("TPL_PRODUCT_STATUS", "products", "status", "erp", "", "Product – stop or resume sales", "إيقاف بيع المنتج أو استئنافه", "draft", 1, "محمد", "2026-11-21 14:05",
        [sec("s1", "Status", "الحالة", [fl("blockStatus", required=True, prefill=True, widget="radio"), fl("blockReason", required=True),
                                         fl("effectiveDate", required=True), fl("comment", cond={"field": "blockReason", "op": "eq", "value": "OTH", "effect": "require"})])],
        st(False, [], [], []),
        desc_en="Block a product for sale (curriculum change, defect, rights) or make it available again.", desc_ar="حظر بيع منتج (تغيّر المنهج أو عيب أو الحقوق) أو إتاحته من جديد."),
    tpl("TPL_EMPLOYEE_HIRE", "employees", "create", "org", "", "Employee – hire", "تعيين موظف", "published", 2, "هالة سمير", "2026-10-05 10:30",
        [sec("s1", "Person", "الشخص", [fl("name"), fl("nameEn"), fl("nationalId"), fl("birthDate"), fl("mobile"), fl("email"), fl("state")]),
         sec("s2", "Job", "الوظيفة", [fl("employeeClass", widget="radio"), fl("department"), fl("jobTitle", cascade=True), fl("location"), fl("manager"), fl("hireDate")]),
         sec("s3", "Payroll", "الرواتب", [fl("bankAccounts", minRows=1, maxRows=1, widget="cards")]),
         sec("s4", "Documents", "المستندات", [fl("attachments", required=True)])],
        st(True, ["name", "nationalId", "mobile"], ["offer"], ["WF_EMPLOYEE_HIRE"]),
        {"requests": 87, "rejected": 4, "corrected": [{"path": "jobTitle", "n": 5}]}, approver="محمد",
        desc_en="A new employee in Orgarise, with job, manager and payroll account.", desc_ar="موظف جديد في Orgarise مع الوظيفة والمدير وحساب الراتب."),
    tpl("TPL_EMPLOYEE_JOB", "employees", "change", "org", "", "Employee – change job", "تغيير وظيفة موظف", "published", 1, "هالة سمير", "2026-10-20 15:00",
        [sec("s1", "Job", "الوظيفة", [fl("department", prefill=True), fl("jobTitle", prefill=True, cascade=True), fl("location", prefill=True), fl("manager", prefill=True)]),
         sec("s2", "When", "متى", [fl("effectiveDate", required=True), fl("comment")])],
        st(False, [], [], ["WF_EMPLOYEE_JOB"]),
        {"requests": 63, "rejected": 2, "corrected": []}, approver="محمد",
        desc_en="Move an employee to another department, job, location or manager.", desc_ar="نقل موظف إلى إدارة أو وظيفة أو مقر أو مدير آخر."),
    tpl("TPL_EMPLOYEE_BANK", "employees", "sensitive", "org", "", "Employee – change payroll bank account", "تعديل الحساب البنكي لراتب الموظف", "inReview", 1, "هالة سمير", "2026-11-19 12:20",
        [sec("s1", "Payroll bank account", "الحساب البنكي للراتب", [fl("bankAccounts", prefill=True, minRows=1, maxRows=1)]),
         sec("s2", "Evidence", "المستندات المؤيدة", [fl("attachments", required=True)])],
        st(False, [], ["bank"], ["WF_EMPLOYEE_BANK"]),
        desc_en="Replace the payroll account, with the bank letter and two approvals.", desc_ar="استبدال حساب الراتب مع خطاب البنك وموافقتين."),
    tpl("TPL_EMPLOYEE_EXIT", "employees", "status", "org", "", "Employee – leave the company", "انتهاء خدمة موظف", "published", 1, "هالة سمير", "2026-08-12 13:45",
        [sec("s1", "Leaving", "انتهاء الخدمة", [fl("blockStatus", required=True, prefill=True), fl("blockReason", required=True), fl("effectiveDate", required=True),
                                                fl("attachments", cond={"field": "blockReason", "op": "eq", "value": "RES", "effect": "require"}), fl("comment")])],
        st(False, [], ["resign"], ["WF_EMPLOYEE_EXIT"]),
        {"requests": 29, "rejected": 1, "corrected": []}, approver="محمد",
        desc_en="Resignation, end of contract, retirement or dismissal.", desc_ar="استقالة أو انتهاء عقد أو تقاعد أو فصل."),
])
RECORDS["products"] = [
    {"id": "GR-P-001204", "name": "سلاح التلميذ – الرياضيات للصف الرابع", "nameEn": "Selah El Telmeez – Maths Grade 4", "materialType": "ZBOK", "materialGroup": "SCHL", "baseUnit": "EA",
     "isbn": "9789771456789", "price": 165, "blockStatus": "AV", "plants": [{"plant": "1100", "plantStatus": "00", "reorderPoint": 2000}, {"plant": "1200", "plantStatus": "00", "reorderPoint": 5000}]},
    {"id": "GR-P-001377", "name": "حكايات جدتي", "nameEn": "My Grandmother's Tales", "materialType": "ZBOK", "materialGroup": "CHLD", "baseUnit": "EA", "isbn": "9789771498765", "price": 85,
     "blockStatus": "AV", "plants": [{"plant": "1200", "plantStatus": "00", "reorderPoint": 800}]},
    {"id": "GR-P-002051", "name": "سلاح التلميذ – العلوم للصف السادس (إلكتروني)", "nameEn": "Selah El Telmeez – Science Grade 6 (e-book)", "materialType": "ZEBK",
     "materialGroup": "SCHL", "baseUnit": "LIC", "isbn": "9789771400012", "price": 120, "blockStatus": "AV"},
]
RECORDS["products"].append({"id": "GR-P-003118", "name": "حقيبة الهندسة للمرحلة الابتدائية", "nameEn": "Primary geometry set", "materialType": "ZSTA",
                            "materialGroup": "OFFC", "baseUnit": "SET", "ean": "6221234567890", "price": 95, "blockStatus": "AV"})
RECORDS["employees"] = [
    {"id": "GR-E-000310", "name": "سارة عادل", "nameEn": "Sara Adel", "nationalId": "29001010101234", "mobile": "01001112223", "employeeClass": "P", "department": "IT",
     "jobTitle": "DST", "location": "HQ", "blockStatus": "A", "bankAccounts": [{"bank": "CIB", "iban": "EG800002001156789012345180099", "holder": "سارة عادل"}]},
    {"id": "GR-E-000452", "name": "كريم فوزي", "nameEn": "Karim Fawzy", "nationalId": "28805050105678", "mobile": "01112224445", "employeeClass": "P", "department": "PUB",
     "jobTitle": "EDT", "location": "HQ", "manager": "GR-E-000310", "blockStatus": "A"},
    {"id": "GR-E-000519", "name": "هالة سمير", "nameEn": "Hala Samir", "nationalId": "29203030109876", "mobile": "01223334446", "employeeClass": "C", "department": "SAL",
     "jobTitle": "REP", "location": "ALX", "blockStatus": "A"},
]


# ---------------------------------------------------------------------------------------------------------------------
# Custom fields (ADR-0015 §1c): defined on the template, kept with the request, never written back. List fields are bound to
# an existing reference list. Fields marked "match" take part in the duplicate check against earlier requests' values.
REF.update({
    "EDU_ADMIN": {"en": "Education administration", "ar": "الإدارة التعليمية", "values": [
        v("NC", "Nasr City", "مدينة نصر", parents=["01"]), v("HEL", "Heliopolis", "مصر الجديدة", parents=["01"]), v("DOK", "Dokki", "الدقي", parents=["02"]),
        v("OCT", "6th of October", "السادس من أكتوبر", parents=["02"]), v("MON", "Montaza – Alexandria", "المنتزه – الإسكندرية", parents=["03"]),
        v("MNS", "Mansoura", "المنصورة", parents=["04"])]},
    "ISSUE_CATEGORY": {"en": "Issue category", "ar": "فئة المشكلة", "values": [
        v("DUP", "Looks like a duplicate", "يبدو مكرراً"), v("WRN", "Wrong value", "قيمة خاطئة"), v("OLD", "Out of date", "بيانات قديمة"),
        v("MIS", "Missing data", "بيانات ناقصة"), v("LNK", "Wrong relationship", "علاقة خاطئة")]},
    "TENDER_TYPE": {"en": "Tender type", "ar": "نوع المناقصة", "values": [
        v("PUB", "Public tender", "مناقصة عامة"), v("LTD", "Limited tender", "مناقصة محدودة"), v("DIR", "Direct order", "أمر مباشر")]},
})


def cf(key, en, ar, typ, lst=None, match=False, help_en="", help_ar=""):
    o = {"key": key, "en": en, "ar": ar, "type": typ, "match": match}
    if lst: o["list"] = lst
    if help_en: o["help"] = {"en": help_en, "ar": help_ar}
    return o


WORKFLOWS.append({"id": "WF_DATA_ISSUE", "domain": "customers", "en": "Data issue triage (no write-back)", "ar": "فرز بلاغات البيانات (دون كتابة عكسية)", "secondApproval": False, "writeback": ""})
TEMPLATES.extend([
    tpl("TPL_SCHOOL_TENDER", "customers", "create", "c4c", "02", "School – register a tender", "تسجيل مناقصة مدرسة", "published", 1, "سارة عادل", "2026-11-03 10:20",
        [sec("s1", "School", "المدرسة", [fl("accountType"), fl("name"), fl("mobile"), fl("state", widget="combo"), fl("territory", cascade=True)]),
         sec("s2", "Tender", "المناقصة", [fl("c:tenderNo", required=True), fl("c:tenderType", widget="radio", required=True), fl("c:eduAdmin", required=True),
                                         fl("c:students"), fl("c:deadline", required=True)]),
         sec("s3", "Sales areas", "مناطق المبيعات", [fl("salesAreas", minRows=1, maxRows=2, unique=["salesOrg", "distChannel", "division"], columns=SALES_COLS)]),
         sec("s4", "Documents", "المستندات", [fl("attachments", required=True)])],
        st(True, ["name", "mobile", "c:tenderNo"], ["school"], ["WF_CUSTOMER_CREATE"]),
        {"requests": 42, "rejected": 3, "corrected": []}, approver="محمد",
        desc_en="A school account opened from a tender: the tender data stays with the request.", desc_ar="حساب مدرسة يُفتح من مناقصة: تبقى بيانات المناقصة مع الطلب."),
    tpl("TPL_CUSTOMER_ISSUE", "customers", "change", "c4c", "", "Customer – report a data issue", "الإبلاغ عن مشكلة في بيانات عميل", "published", 1, "محمد", "2026-11-10 09:00",
        [sec("s1", "Issue", "المشكلة", [fl("c:issueCategory", required=True), fl("c:issueField", required=True), fl("c:issueText", required=True, widget="textarea"),
                                         fl("attachments")])],
        st(True, ["c:issueCategory", "c:issueField"], [], ["WF_DATA_ISSUE"]),
        {"requests": 118, "rejected": 21, "corrected": []}, approver="سارة عادل",
        desc_en="Any user reports something wrong on a customer record; a steward fixes it through a change request.", desc_ar="يبلغ أي مستخدم عن خطأ في سجل عميل، ويصلحه مسؤول البيانات عبر طلب تعديل."),
])
for t in TEMPLATES:
    t["origin"] = "custom" if t["id"] == "TPL_CUSTOMER_ISSUE" else "source"
    t["customFields"] = []
CUSTOM = {
    "TPL_SCHOOL_TENDER": [
        cf("tenderNo", "Tender number", "رقم المناقصة", "text", match=True, help_en="As printed on the tender documents.", help_ar="كما هو مكتوب في مستندات المناقصة."),
        cf("tenderType", "Tender type", "نوع المناقصة", "ref", "TENDER_TYPE"),
        cf("eduAdmin", "Education administration", "الإدارة التعليمية", "ref", "EDU_ADMIN"),
        cf("students", "Expected students", "عدد الطلاب المتوقع", "number"),
        cf("deadline", "Delivery deadline", "موعد التسليم", "date")],
    "TPL_CUSTOMER_ISSUE": [
        cf("issueCategory", "Issue category", "فئة المشكلة", "ref", "ISSUE_CATEGORY", match=True),
        cf("issueField", "Field with the issue", "الحقل الذي فيه المشكلة", "text", match=True),
        cf("issueText", "What is wrong", "ما المشكلة", "longtext")],
}
for t in TEMPLATES:
    t["customFields"] = CUSTOM.get(t["id"], [])

# Values captured on earlier requests for custom fields marked "match" (the request store in the control plane)
REQUEST_VALUES = {
    "customers": [
        {"request": "CR-2026-10418", "template": "TPL_SCHOOL_TENDER", "date": "2026-11-12", "values": {"tenderNo": "T-2026-0142", "name": "مدرسة النور الدولية"}},
        {"request": "CR-2026-10533", "template": "TPL_SCHOOL_TENDER", "date": "2026-11-17", "values": {"tenderNo": "T-2026-0187", "name": "مدرسة المستقبل للغات"}},
        {"request": "CR-2026-10601", "template": "TPL_CUSTOMER_ISSUE", "date": "2026-11-20", "values": {"issueCategory": "WRN", "issueField": "Territory"}},
    ],
}


# ---------------------------------------------------------------------------------------------------------------------
# Reference data management (ADR-0017): list metadata, hierarchies, codes per system, proposals, usage.
OWNERS = {"customers": "سارة عادل", "vendors": "هالة سمير", "products": "كريم فوزي", "employees": "هالة سمير"}
# Every list has one owner who approves its values, and a backup who approves what the owner proposed (ADR-0017 §4)
BACKUP = {"سارة عادل": "محمد", "هالة سمير": "كريم فوزي", "كريم فوزي": "هالة سمير", "محمد": "سارة عادل"}
# Explicit parent lists where no schema cascade says it (EDU_ADMIN is a custom-field list)
PARENT_LIST = {"EDU_ADMIN": "GOVERNORATE"}
# Codes that differ in a system (crosswalk): list → system → master code → system code
SYS_CODES = {
    "GOVERNORATE": {"erp": {"01": "C", "02": "GZ", "03": "ALX", "04": "DK", "05": "SHR", "06": "KB", "07": "GH", "08": "AST", "09": "SHG", "10": "ASN"},},
    "PAYMENT_TERMS": {"c4c": {"NT30": "Z030", "NT60": "Z060"}},
    "BLOCK_STATUS": {"erp": {"ACT": "", "BLK": "01", "OBS": "X"}},
    "CURRENCY": {},
}
# Proposed values (status "proposed"): from seeding a source column, from a steward or from a request
PROPOSED = {
    "ACCOUNT_TYPE": [{"code": "01b", "en": "Retailr", "ar": "Retailr", "systems": ["c4c"], "source": "seed", "found": {"c4c": 37}, "by": "", "note": "Typo of Retailer (bookshop)"},
                     {"code": "06", "en": "Book club", "ar": "نادي كتاب", "systems": ["c4c"], "source": "seed", "found": {"c4c": 112}, "by": "", "note": ""}],
    "ACCOUNT_GROUP": [{"code": "Z099", "en": "Old domestic group", "ar": "مجموعة محلية قديمة", "systems": ["erp"], "source": "seed", "found": {"erp": 9}, "by": "", "note": "Retired in ERP 2024"}],
    "GOVERNORATE": [{"code": "11", "en": "Red Sea", "ar": "البحر الأحمر", "systems": ["c4c", "erp", "org", "sf"], "source": "seed", "found": {"c4c": 212, "erp": 64, "org": 9}, "by": "", "note": ""},
                    {"code": "12", "en": "Luxor", "ar": "الأقصر", "systems": ["c4c", "erp", "org", "sf"], "source": "seed", "found": {"c4c": 87, "erp": 21}, "by": "", "note": ""}],
    "TERRITORY": [{"code": "UPE-4", "en": "Upper Egypt – Luxor", "ar": "الصعيد – الأقصر", "systems": ["c4c", "erp"], "parents": ["12"], "source": "seed", "found": {"c4c": 87}, "by": "",
                   "note": "Waits for its parent governorate"}],
    # Upload lists (ADR-0017 §1a): proposals come from an Excel upload, one batch per file
    "EDU_ADMIN": [{"code": "ZAG", "en": "Zagazig", "ar": "الزقازيق", "systems": ["c4c", "erp"], "parents": ["05"], "source": "upload", "found": {}, "by": "سارة عادل", "file": "edu-admin-2026-11.xlsx", "row": 9, "note": ""},
                  {"code": "TNT", "en": "East Tanta", "ar": "شرق طنطا", "systems": ["c4c", "erp"], "parents": ["07"], "source": "upload", "found": {}, "by": "محمد", "file": "edu-admin-2026-11.xlsx", "row": 10, "note": ""}],
    "DOC_TYPE": [{"code": "LEASE", "en": "Lease contract", "ar": "عقد إيجار", "systems": ["c4c", "erp"], "source": "upload", "found": {}, "by": "سارة عادل", "file": "doc-type-2026-11.xlsx", "row": 10, "note": ""}],
    "MATERIAL_GROUP": [{"code": "MAPS", "en": "Maps and atlases", "ar": "الخرائط والأطالس", "systems": ["erp"], "up": "BOOK", "source": "seed", "found": {"erp": 64}, "by": "", "note": ""},
                       {"code": "SCH", "en": "School bks", "ar": "School bks", "systems": ["erp"], "up": "BOOK", "source": "seed", "found": {"erp": 18}, "by": "", "note": "Same as School books"}],
    "DEPARTMENT": [{"code": "LOG", "en": "Logistics", "ar": "الخدمات اللوجستية", "systems": ["org"], "source": "seed", "found": {"org": 41}, "by": "", "note": ""}],
}


# New codes the next source sync will find (prototype)
SYNC_NEW = {"ACCOUNT_TYPE": [{"code": "07", "en": "Online marketplace", "ar": "متجر إلكتروني", "systems": ["c4c"], "found": {"c4c": 23}}],
            "DEPARTMENT": [{"code": "DIG", "en": "Digital", "ar": "الرقمي", "systems": ["org"], "found": {"org": 12}}]}
# A change waiting for approval, from an upload (name and parents)
PENDING = {"EDU_ADMIN": {"code": "HEL", "by": "سارة عادل", "file": "edu-admin-2026-11.xlsx", "row": 3, "diff": ["name"], "en": "Heliopolis (Masr El Gedida)", "ar": "مصر الجديدة (هليوبوليس)"}}


def build_refdata():
    import random
    rnd = random.Random(11)
    use = {}
    domains = {}
    for dom, groups in SCHEMA.items():
        for g in groups:
            for fld in g["fields"]:
                for x in [fld] + fld.get("columns", []):
                    if x.get("list"):
                        domains.setdefault(x["list"], set()).add(dom)
    parent = dict(PARENT_LIST)
    for dom, groups in SCHEMA.items():
        for g in groups:
            fields = {f["path"]: f for f in g["fields"]}
            for gg in groups:
                fields.update({f["path"]: f for f in gg["fields"]})
            for fld in g["fields"]:
                for x in [fld] + fld.get("columns", []):
                    if x.get("parent"):
                        par = fields.get(x["parent"]) or next((c for c in fld.get("columns", []) if c["path"] == x["parent"]), None)
                        if par and par.get("list"):
                            parent[x["list"]] = par["list"]
    for t in TEMPLATES:
        cf = {c["key"]: c for c in t.get("customFields", [])}
        for sec_ in t["sections"]:
            for f_ in sec_["fields"]:
                if f_["path"].startswith("c:"):
                    c = cf.get(f_["path"][2:])
                    if c and c.get("list"):
                        domains.setdefault(c["list"], set()).add(t["domain"])
                        use.setdefault(c["list"], []).append({"template": t["id"], "en": t["en"], "ar": t["ar"], "field": c["en"], "fieldAr": c["ar"], "custom": True})
                    continue
                d = next((fl_ for g in SCHEMA[t["domain"]] for fl_ in g["fields"] if fl_["path"] == f_["path"]), None)
                if not d:
                    continue
                for x in [d] + d.get("columns", []):
                    if x.get("list"):
                        use.setdefault(x["list"], []).append({"template": t["id"], "en": t["en"], "ar": t["ar"], "field": x["en"], "fieldAr": x["ar"], "custom": False})
    domains.setdefault("DOC_TYPE", set()).update(["customers", "vendors", "products", "employees"])
    lists = []
    for code, L in REF.items():
        doms = sorted(domains.get(code, []))
        systems = sorted({s_ for val in L["values"] for s_ in val["systems"]})
        vals = []
        for val in L["values"]:
            o = {"code": val["code"], "en": val["en"], "ar": val["ar"], "systems": val["systems"], "status": "approved"}
            if val.get("parents"): o["parents"] = val["parents"]
            if val.get("up"): o["up"] = val["up"]
            if val.get("node"): o["node"] = True
            codes = {sy: m[val["code"]] for sy, m in SYS_CODES.get(code, {}).items() if val["code"] in m}
            if codes: o["codes"] = codes
            seed = L.get("seed", {})
            o["found"] = {sy: rnd.randint(40, 90000) for sy in seed if sy in val["systems"]} if not val.get("node") else {}
            vals.append(o)
        for pv in PROPOSED.get(code, []):
            o = dict(pv, status="proposed")
            vals.append(o)
        owner = OWNERS.get(doms[0], "محمد") if len(doms) == 1 else "محمد"
        pend = PENDING.get(code)
        if pend:
            x = next((x for x in vals if x["code"] == pend["code"]), None) or next(x for x in vals if x["status"] == "approved")
            nv = {k: x[k] for k in ("code", "en", "ar", "systems", "parents", "up", "codes") if k in x}
            nv.update(en=pend["en"], ar=pend["ar"])
            x["pending"] = {"value": nv, "diff": pend["diff"], "by": pend["by"], "file": pend["file"], "row": pend["row"]}
        origin = "source" if L.get("seed") else "upload"
        updated = "2026-%02d-%02d %02d:%02d" % (rnd.randint(6, 11), rnd.randint(1, 22), rnd.randint(8, 17), rnd.choice([0, 15, 30, 45]))
        lists.append({
            "code": code, "en": L["en"], "ar": L["ar"], "domains": doms, "systems": systems, "parent": parent.get(code, ""),
            "children": [], "levels": L.get("levels", []), "leafOnly": bool(L.get("leafOnly")), "owner": owner, "backup": BACKUP.get(owner, "محمد"),
            "version": rnd.randint(1, 9), "updated": updated, "origin": origin,
            "lastSync": updated if origin == "source" else "",
            "lastUpload": ({"file": code.lower().replace("_", "-") + "-2026-11.xlsx", "at": updated, "by": owner, "rows": len(vals), "accepted": len(vals), "rejected": 0}
                           if origin == "upload" or L.get("levels") or code in PARENT_LIST else None),
            "syncNew": SYNC_NEW.get(code, []),
            "seed": L.get("seed", {}), "values": vals, "usedBy": use.get(code, []),
            "history": [{"at": "2026-11-20 10:00", "who": owner, "en": "Version published", "ar": "نُشر إصدار"}]})
    by = {l_["code"]: l_ for l_ in lists}
    for l_ in lists:
        if l_["parent"] and l_["parent"] in by:
            by[l_["parent"]]["children"].append(l_["code"])
    with open(os.path.join(ROOT, "refdata.json"), "w", encoding="utf-8") as fh:
        json.dump({"_comment": "Sample for Reference data management (ADR-0017). In the product: the refdata API over ref_list, ref_value, ref_value_code, ref_value_parent and ref_change in the control plane.",
                   "me": "محمد", "systemNames": {"c4c": "SAP C4C", "erp": "SAP ERP", "org": "Orgarise", "sf": "SAP SuccessFactors"}, "lists": lists}, fh, ensure_ascii=False, indent=1)
    print("refdata.json:", len(lists), "lists,", sum(1 for l_ in lists if l_["parent"] or l_["levels"]), "hierarchies,",
          sum(1 for l_ in lists for x in l_["values"] if x["status"] == "proposed"), "proposed values")


def invert_workflows():
    """Each workflow lists the templates its Template step uses; templates keep no workflow choice."""
    for wf in WORKFLOWS:
        wf["templates"] = [t["id"] for t in TEMPLATES if wf["id"] in t["settings"].get("workflows", [])]
    for t in TEMPLATES:
        t["settings"].pop("workflows", None)


def main():
    apply_src()
    invert_workflows()
    # Attachment document types are a reference list too (ADR-0015 §1d)
    REF["DOC_TYPE"] = {"en": "Document type", "ar": "نوع المستند",
                       "values": [v(a["key"], a["en"], a["ar"], ("c4c", "erp", "org", "sf")) for a in ATTACH_KINDS]}
    import random
    rnd = random.Random(7)
    for t in TEMPLATES:
        n = t["usage"]["requests"]
        base = n / 40.0 if t["status"] != "archived" else 0
        t["usage"]["weeks"] = [max(0, int(round(base * (0.6 + rnd.random() * 0.8)))) for _ in range(12)] if n and t["status"] != "archived" else []
        t["usage"]["rejWeeks"] = [round(min(30, max(0, t["usage"]["rejected"] / n * 100 * (0.5 + rnd.random()))), 1) for _ in range(12)] if n else []
    out = {"_comment": " ".join(__doc__.strip().split("\n\n")[1].split()),
           "me": "محمد", "grants": ["customers", "vendors", "products", "employees"],
           "systemNames": {"c4c": "SAP C4C", "erp": "SAP ERP", "org": "Orgarise", "sf": "SAP SuccessFactors"},
           # The field that says what kind of record it is, per domain: a template is made for one value of it (ADR-0015 §1a)
           # Per source system: C4C by account type, ERP by account group
           "scope": {"customers": {"c4c": "accountType", "erp": "accountGroup"}, "vendors": {"erp": "vendorGroup"},
                     "products": {"erp": "materialType"}, "employees": {"org": "employeeClass", "sf": "employeeClass"}},
           "systems": {"customers": ["c4c", "erp"], "vendors": ["erp"], "products": ["erp"], "employees": ["org", "sf"]},
           # Only these target systems fix the account type in the template: C4C validates by account type, ERP in its
           # application layer, so an ERP template keeps the field on the form
           "scopeSystems": ["c4c"],
           # Identifiers compared across the whole domain by the duplicate check; names only within the account type
           "identifiers": ["mobile", "phone2", "taxNumber", "nationalId", "isbn"],
           "schema": SCHEMA, "refLists": REF, "widgets": WIDGETS, "types": TYPES, "starters": STARTERS,
           # A workflow depends on the template (its Template step names it), never the reverse: templates hold no workflows
           "workflows": WORKFLOWS, "attachKinds": ATTACH_KINDS, "attachList": "DOC_TYPE", "visibility": VISIBILITY,
           "templates": TEMPLATES, "records": RECORDS, "requestValues": REQUEST_VALUES,
           # Custom-field types and the widgets each allows (ADR-0015 §1c)
           "customTypes": ["text", "longtext", "number", "date", "bool", "ref", "refMulti", "record"]}
    build_refdata()
    with open(os.path.join(ROOT, "templates.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print("templates.json:", len(TEMPLATES), "templates,", sum(len(g["fields"]) for d in SCHEMA.values() for g in d), "schema fields,", len(REF), "reference lists")


if __name__ == "__main__":
    main()
