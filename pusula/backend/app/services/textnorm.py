"""Türkçe metin normalizasyonu: arama ve isim eşleştirme için."""
import re
import unicodedata

_UPPER_MAP = str.maketrans({"i": "İ", "ı": "I"})
_FOLD_MAP = str.maketrans({"Ç": "C", "Ğ": "G", "İ": "I", "I": "I", "Ö": "O", "Ş": "S", "Ü": "U", "Â": "A", "Î": "I", "Û": "U"})


def tr_upper(s: str) -> str:
    return s.translate(_UPPER_MAP).upper()


def tr_title(s: str) -> str:
    """'MEHMET ALİ YILMAZ' -> 'Mehmet Ali Yılmaz' (Türkçe i/ı kurallarıyla)."""
    out = []
    for w in s.split():
        up = tr_upper(w)
        rest = up[1:].replace("I", "ı").replace("İ", "i").lower()
        out.append(up[0] + rest)
    return " ".join(out)


def fold(s: str) -> str:
    """Büyük harfe çevirir ve Türkçe karakterleri ASCII karşılıklarına indirger."""
    s = tr_upper(s).translate(_FOLD_MAP)
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s


def normalize_name(s: str) -> str:
    s = fold(s or "")
    s = re.sub(r"[^A-Z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def compact_name(s: str) -> str:
    return normalize_name(s).replace(" ", "")


def search_key(*parts: str | None) -> str:
    return " ".join(normalize_name(p) for p in parts if p)


def split_name(full: str) -> tuple[str, str]:
    parts = full.split()
    if len(parts) <= 1:
        return full, ""
    return " ".join(parts[:-1]), parts[-1]
