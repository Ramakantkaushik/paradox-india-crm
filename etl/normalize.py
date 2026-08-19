"""Normalization helpers for the Paradox CRM ETL.

The source data is real-world scraped text, so every field here is defensive.
Phone is the only channel that reaches the whole reportable set, which makes
phone parsing the single most important function in this file.
"""
from __future__ import annotations

import json
import re
from urllib.parse import parse_qs, urlparse

# --------------------------------------------------------------------------
# phones
# --------------------------------------------------------------------------

_SPLIT = re.compile(r"[|,;/\n]| and ", re.I)
_DATE_LIKE = re.compile(r"\d{4}-\d{1,2}-\d{1,2}")
_NON_DIGIT = re.compile(r"\D")


def _to_e164_in(digits: str) -> str | None:
    """Best-effort India E.164. Returns None when the digits cannot be a number."""
    d = digits.lstrip("0") if digits.startswith("00") else digits

    # already country-coded
    if len(d) == 12 and d.startswith("91"):
        d = d[2:]
    elif len(d) == 13 and d.startswith("091"):
        d = d[3:]
    elif len(d) == 11 and d.startswith("0"):
        # national trunk prefix: 011-6927-1066 -> 1169271066
        d = d[1:]
    elif len(d) == 11 and d.startswith("91"):
        # 91 + 9 digits is a truncated capture, not trustworthy
        return None

    if len(d) != 10:
        return None
    # Only the trunk prefix is invalid as a leading digit. A leading 1 is a real
    # landline area code (11 Delhi, 141 Jaipur, 161 Ludhiana, 172 Chandigarh),
    # and rejecting it silently dropped 290 of the 7,449 reportable businesses.
    if d[0] == "0":
        return None
    return "+91" + d


def _e164_from_chunk(chunk: str) -> str | None:
    """Parse one candidate. A chunk written with an explicit non-91 country code
    is trusted as given rather than forced into India: a handful of listings
    carry a genuine overseas number for the owner."""
    has_plus = chunk.lstrip().startswith("+")
    digits = _NON_DIGIT.sub("", chunk)
    if not digits:
        return None

    if has_plus and not digits.startswith("91"):
        return "+" + digits if 10 <= len(digits) <= 15 else None

    return _to_e164_in(digits)


def is_mobile_in(e164: str | None) -> bool:
    return bool(e164) and len(e164) == 13 and e164[3] in "6789"


def parse_phones(raw: str | None) -> tuple[str | None, list[str], str]:
    """Return (primary, all_numbers, kind).

    Mobiles are preferred as primary because that is what actually gets
    answered, and because Twilio bridging to a landline switchboard is a
    dead end for outreach.
    """
    if not raw or not raw.strip():
        return None, [], "none"

    found: list[str] = []
    for chunk in _SPLIT.split(raw):
        chunk = chunk.strip()
        if not chunk:
            continue
        # a few rows have ISO dates concatenated into the phone column
        if _DATE_LIKE.search(chunk):
            continue
        digits = _NON_DIGIT.sub("", chunk)
        if not (8 <= len(digits) <= 15):
            continue
        e164 = _e164_from_chunk(chunk)
        if e164 and e164 not in found:
            found.append(e164)

    if not found:
        return None, [], "none"

    mobiles = [p for p in found if is_mobile_in(p)]
    if mobiles:
        return mobiles[0], found, "mobile"
    return found[0], found, "landline"


def parse_whatsapp(raw: str | None) -> str | None:
    """wa links are stored as full URLs: https://whatsapp.com/send/?phone=91...&text=Hi"""
    if not raw or not raw.strip():
        return None
    raw = raw.strip()
    try:
        q = parse_qs(urlparse(raw).query)
        for key in ("phone", "number"):
            if key in q and q[key]:
                primary, _, _ = parse_phones(q[key][0])
                if primary:
                    return primary
    except ValueError:
        pass
    # bare wa.me/919xxxxxxxxx
    m = re.search(r"(?:wa\.me|phone=)/?(\+?\d[\d\s-]{7,})", raw)
    if m:
        primary, _, _ = parse_phones(m.group(1))
        return primary
    primary, _, _ = parse_phones(raw)
    return primary


# --------------------------------------------------------------------------
# email
# --------------------------------------------------------------------------

_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_JUNK_EMAIL = re.compile(
    r"(^|@)(filler@|no-?reply|noreply|example\.|sentry\.|godaddy\.com$|wixpress|"
    r"\.png$|\.jpg$|\.jpeg$|\.webp$|\.gif$|\.svg$)",
    re.I,
)


def parse_emails(raw: str | None) -> tuple[str | None, list[str]]:
    if not raw or not raw.strip():
        return None, []
    out: list[str] = []
    for m in _EMAIL.finditer(raw):
        e = m.group(0).strip().lower().rstrip(".")
        if _JUNK_EMAIL.search(e):
            continue
        if e not in out:
            out.append(e)
    return (out[0] if out else None), out


# --------------------------------------------------------------------------
# domain
# --------------------------------------------------------------------------

_BUILDER_HOSTS = (
    "netlify.app", "grexa.site", "site123.me", "wixsite.com", "lovable.app",
    "vercel.app", "webflow.io", "unaux.com", "blogspot.com", "business.site",
    "godaddysites.com", "weebly.com", "square.site", "dukaan.app", "myshopify.com",
    "pages.dev", "github.io", "wordpress.com", "glideapp.io", "framer.website",
)


def domain_from_website(website: str | None, fallback: str | None = None) -> str | None:
    """Derive the host ourselves. The source `domain` column is only 18% filled
    for reportable rows, so any join keyed on it silently drops most of India."""
    if fallback and fallback.strip():
        return fallback.strip().lower().lstrip(".")
    if not website or not website.strip():
        return None
    w = website.strip()
    if "://" not in w:
        w = "http://" + w
    try:
        host = (urlparse(w).hostname or "").lower()
    except ValueError:
        return None
    if not host:
        return None
    return host[4:] if host.startswith("www.") else host


def is_builder_domain(domain: str | None) -> bool:
    if not domain:
        return False
    return any(domain == h or domain.endswith("." + h) for h in _BUILDER_HOSTS)


# --------------------------------------------------------------------------
# geography
# --------------------------------------------------------------------------

STATES = {
    "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "goa",
    "gujarat", "haryana", "himachal pradesh", "jharkhand", "karnataka", "kerala",
    "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland",
    "odisha", "punjab", "rajasthan", "sikkim", "tamil nadu", "telangana", "tripura",
    "uttar pradesh", "uttarakhand", "west bengal", "andaman and nicobar islands",
    "chandigarh", "dadra and nagar haveli and daman and diu", "delhi", "new delhi",
    "jammu and kashmir", "ladakh", "lakshadweep", "puducherry",
}

# metros appear as the trailing component instead of a state
METRO_STATE = {
    "mumbai": "Maharashtra", "navi mumbai": "Maharashtra", "thane": "Maharashtra",
    "pune": "Maharashtra", "nagpur": "Maharashtra", "nashik": "Maharashtra",
    "bengaluru": "Karnataka", "bangalore": "Karnataka", "mysuru": "Karnataka",
    "chennai": "Tamil Nadu", "coimbatore": "Tamil Nadu", "madurai": "Tamil Nadu",
    "hyderabad": "Telangana", "secunderabad": "Telangana",
    "kolkata": "West Bengal", "howrah": "West Bengal",
    "ahmedabad": "Gujarat", "surat": "Gujarat", "vadodara": "Gujarat", "rajkot": "Gujarat",
    "jaipur": "Rajasthan", "udaipur": "Rajasthan", "jodhpur": "Rajasthan",
    "lucknow": "Uttar Pradesh", "kanpur": "Uttar Pradesh", "noida": "Uttar Pradesh",
    "ghaziabad": "Uttar Pradesh", "varanasi": "Uttar Pradesh", "agra": "Uttar Pradesh",
    "gurugram": "Haryana", "gurgaon": "Haryana", "faridabad": "Haryana",
    "new delhi": "Delhi", "delhi": "Delhi",
    "bhopal": "Madhya Pradesh", "indore": "Madhya Pradesh",
    "kochi": "Kerala", "kozhikode": "Kerala", "thiruvananthapuram": "Kerala",
    "patna": "Bihar", "bhubaneswar": "Odisha", "chandigarh": "Chandigarh",
    "dehradun": "Uttarakhand", "raipur": "Chhattisgarh", "ranchi": "Jharkhand",
    "guwahati": "Assam", "amritsar": "Punjab", "ludhiana": "Punjab",
    "visakhapatnam": "Andhra Pradesh", "vijayawada": "Andhra Pradesh",
}


def split_place(city_raw: str | None) -> tuple[str | None, str | None, str | None]:
    """'MG Road, Bengaluru' -> (Bengaluru, MG Road, Karnataka)
    'Bhopal, Madhya Pradesh' -> (Bhopal, None, Madhya Pradesh)"""
    if not city_raw or not city_raw.strip():
        return None, None, None
    parts = [p.strip() for p in city_raw.split(",") if p.strip()]
    if not parts:
        return None, None, None
    if len(parts) == 1:
        one = parts[0]
        return one, None, METRO_STATE.get(one.lower())

    tail = parts[-1]
    if tail.lower() in STATES:
        city = parts[0]
        locality = ", ".join(parts[1:-1]) or None
        return city, locality, tail
    city = tail
    locality = ", ".join(parts[:-1]) or None
    return city, locality, METRO_STATE.get(tail.lower())


# --------------------------------------------------------------------------
# misc
# --------------------------------------------------------------------------

CH_PHONE, CH_WHATSAPP, CH_EMAIL = 1, 2, 4
CH_INSTAGRAM, CH_FACEBOOK, CH_LINKEDIN = 8, 16, 32
CH_TWITTER, CH_MAPS, CH_WEBSITE = 64, 128, 256


def clean(v) -> str | None:
    """Source rows carry the literal strings 'None' and '' for missing values."""
    if v is None:
        return None
    s = str(v).strip()
    if s == "" or s.lower() in ("none", "null", "nan"):
        return None
    return s


def as_int(v, default=None):
    s = clean(v)
    if s is None:
        return default
    if s.lower() == "true":
        return 1
    if s.lower() == "false":
        return 0
    try:
        return int(float(s))
    except (TypeError, ValueError):
        return default


def as_float(v, default=None):
    s = clean(v)
    if s is None:
        return default
    try:
        return float(s)
    except (TypeError, ValueError):
        return default


def as_bool(v, default=0) -> int:
    s = clean(v)
    if s is None:
        return default
    if s.lower() in ("true", "1", "yes", "y"):
        return 1
    if s.lower() in ("false", "0", "no", "n"):
        return 0
    n = as_int(s)
    return 1 if n else 0


def slug_norm(s: str | None) -> str:
    if not s:
        return ""
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def business_id_from_report(filename: str | None) -> int | None:
    """Report filenames end with -<business_id>.html, which makes the filename
    a usable join key on the India side."""
    if not filename:
        return None
    m = re.search(r"-(\d+)\.html?$", filename.strip().replace("\\", "/").split("/")[-1])
    return int(m.group(1)) if m else None


def capability_band(score) -> str:
    n = as_int(score)
    if n is None:
        return "unknown"
    if n < 25:
        return "critical"
    if n < 50:
        return "weak"
    if n < 75:
        return "average"
    return "strong"


def jdump(o) -> str | None:
    if o is None:
        return None
    if isinstance(o, (list, dict)) and not o:
        return None
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"))
