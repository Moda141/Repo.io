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
