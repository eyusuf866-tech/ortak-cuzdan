"""PDF içindeki Türkçe biçimli sayıların hassasiyet kaybı olmadan ayrıştırılması."""
import re
from decimal import Decimal, InvalidOperation

_NUM_RE = re.compile(r"^[-−–]?%?\d{1,3}(?:\.\d{3})*(?:,\d+)?%?$|^[-−–]?%?\d+(?:[.,]\d+)?%?$")


def is_number(tok: str) -> bool:
    return bool(_NUM_RE.match(tok.strip()))


def parse_decimal(tok: str | None) -> Decimal | None:
    """'84,67' -> Decimal('84.67'); '475,3844' -> Decimal('475.3844'); '1.234,5' -> Decimal('1234.5').

    Asla float'a çevirmez. Geçersiz değerde None döner.
    """
    if tok is None:
        return None
    t = str(tok).strip().replace("%", "").replace("−", "-").replace("–", "-").replace(" ", "")
    if not t:
        return None
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    elif t.count(".") == 1 and re.match(r"^-?\d{1,3}\.\d{3}$", t):
        # '1.234' Türkçe binlik ayıracı mı, ondalık mı? Sınav verilerinde ondalık nokta kullanılmaz;
        # yine de belirsiz olduğu için ondalık olarak bırakıp doğrulamaya güveniyoruz.
        pass
    try:
        return Decimal(t)
    except InvalidOperation:
        return None


def parse_int(tok: str | None) -> int | None:
    d = parse_decimal(tok)
    if d is None or d != d.to_integral_value():
        return None
    return int(d)
