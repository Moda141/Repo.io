"""Standardisation: Arabic-aware name normalisation, Egyptian phones to E.164, blocking keys."""
from __future__ import annotations

import re
import unicodedata

ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_DIACRITICS = re.compile(r"[ً-ْٰـ]")  # harakat, superscript alef, tatweel
_SPACES = re.compile(r"\s+")


def digits(s: str | None) -> str:
    return (s or "").translate(ARABIC_DIGITS)


def normalise_name(s: str | None) -> str | None:
    """For matching only (the golden value keeps the source spelling)."""
    if not s:
        return None
    t = unicodedata.normalize("NFKC", digits(s)).lower()
    t = _DIACRITICS.sub("", t)
    t = re.sub("[إأآٱ]", "ا", t).replace("ة", "ه").replace("ى", "ي").replace("ؤ", "و").replace("ئ", "ي")
    t = re.sub(r"[^\w\s]", " ", t)
    t = _SPACES.sub(" ", t).strip()
    return t or None


def phone_e164(s: str | None) -> str | None:
    """Egyptian numbers: 01xxxxxxxxx → +201xxxxxxxxx, 0xxxxxxxx(x) landline → +20…; +… kept; anything else kept as-is
    (the DQ gate flags it)."""
    if not s:
        return None
    raw = digits(str(s)).strip()
    d = re.sub(r"[^\d+]", "", raw)
    if not d:
        return None
    if d.startswith("+"):
        return d
    if d.startswith("0020"):
        return "+" + d[2:]
    if d.startswith("20") and len(d) in (11, 12):
        return "+" + d
    if d.startswith("0") and 9 <= len(d) <= 11:
        return "+20" + d[1:]
    if len(d) == 10 and d.startswith("1"):
        return "+20" + d
    return raw


def email(s: str | None) -> str | None:
    s = (s or "").strip().lower()
    return s or None


FIELD_MAP = {  # Customer JSON field → column
    "name": "name", "nameEn": "name_en", "accountType": "account_type", "segment": "segment",
    "commercialRegister": "commercial_register", "taxNumber": "tax_number", "nationalId": "national_id",
    "parentName": "parent_name", "linkedAccountId": "linked_account_id", "mobile1": "mobile1", "mobile2": "mobile2",
    "mobile3": "mobile3", "phone": "phone", "whatsapp": "whatsapp", "contactMobile": "contact_mobile",
    "email": "email", "mainTerritoryId": "main_territory_id", "territory1Id": "territory1_id",
    "territory2Id": "territory2_id", "finalSubject": "final_subject", "promotionGroup": "promotion_group",
    "classificationGroup": "classification_group",
}
ADDRESS_MAP = {"stateId": "state_id", "city": "city", "street": "street", "postalCode": "postal_code",
               "salesDistrict": "sales_district"}
PHONE_COLS = ["mobile1", "mobile2", "mobile3", "phone", "whatsapp", "contact_mobile"]
SCALAR_COLS = list(FIELD_MAP.values()) + list(ADDRESS_MAP.values())


def standardise(record: dict) -> dict:
    out: dict = {}
    for f, c in FIELD_MAP.items():
        v = record.get(f)
        out[c] = str(v).strip() if v not in (None, "") else None
    addr = record.get("address") or {}
    for f, c in ADDRESS_MAP.items():
        v = addr.get(f)
        out[c] = str(v).strip() if v not in (None, "") else None
    for c in PHONE_COLS:
        out[c] = phone_e164(out[c])
    out["email"] = email(out["email"])
    for c in ("tax_number", "national_id"):
        out[c] = digits(out[c]).replace(" ", "") if out[c] else None
    fs = record.get("finalStages") or []
    out["final_stages"] = sorted({str(x).strip() for x in fs if str(x).strip()})
    areas = []
    for a in record.get("salesAreas") or []:
        area = {k: (str(a.get(k)).strip() if a.get(k) not in (None, "") else None)
                for k in ("salesOrg", "distChannel", "division", "customerGroup", "paymentTerms", "priceList")}
        if area not in areas:
            areas.append(area)
    out["sales_areas"] = areas
    out["sales_area_count"] = len(areas)
    out["name_norm"] = normalise_name(out["name"])
    phones = [out[c] for c in PHONE_COLS if out[c] and out[c].startswith("+")]
    out["phone_key"] = phones[0] if phones else None
    out["has_contact"] = bool(phones or out["email"])
    first = (out["name_norm"] or "").split(" ")[0][:4]
    out["name_block"] = f"{first}|{out['state_id'] or ''}" if first else None
    return out
