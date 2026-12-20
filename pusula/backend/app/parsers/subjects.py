"""Sınav türlerine göre varsayılan ders tanımları (veritabanı tohumlaması ve parser bağlamı için)."""
from app.parsers.base_parser import SubjectDef

DEFAULT_SUBJECTS: dict[str, list[SubjectDef]] = {
    "LGS": [
        SubjectDef("turkce", "Türkçe", 20, ["TURKCE"]),
        SubjectDef("matematik", "Matematik", 20, ["MATEMATIK", "MAT"]),
        SubjectDef("din", "Din Kültürü", 10, ["DIN", "DIN KULTURU", "DKAB", "DIN KULTURU VE AHLAK BILGISI"]),
        SubjectDef("fen", "Fen Bilimleri", 20, ["FEN", "FEN BILIMLERI"]),
        SubjectDef("inkilap", "T.C. İnkılap Tarihi", 10, ["INKILAP", "INKILAP TARIHI", "T C INKILAP TARIHI", "TC INKILAP", "TARIH"]),
        SubjectDef("ingilizce", "Yabancı Dil", 10, ["YABANCI DIL", "YABANCI", "INGILIZCE", "DIL"]),
    ],
    # TYT sonuç belgeleri sosyal ve fen bölümlerini ders ders verir (ör. Tarih 5, Coğrafya 5, Felsefe 5, Din 5;
    # Fizik 7, Kimya 7, Biyoloji 6). Ders bazında saklanır, bölüm toplamları raporlarda hesaplanabilir.
    "TYT": [
        SubjectDef("turkce", "Türkçe", 40, ["TURKCE"]),
        SubjectDef("tarih", "Tarih", 5, ["TARIH"]),
        SubjectDef("cografya", "Coğrafya", 5, ["COGRAFYA"]),
        SubjectDef("felsefe", "Felsefe", 5, ["FELSEFE"]),
        SubjectDef("din", "Din Kültürü", 5, ["DIN", "DIN K A B", "DIN KULTURU", "DKAB", "DIN KULTURU VE AHLAK BILGISI"]),
        SubjectDef("matematik", "Temel Matematik", 40, ["MATEMATIK", "TEMEL MATEMATIK", "MAT"]),
        SubjectDef("fizik", "Fizik", 7, ["FIZIK"]),
        SubjectDef("kimya", "Kimya", 7, ["KIMYA"]),
        SubjectDef("biyoloji", "Biyoloji", 6, ["BIYOLOJI"]),
    ],
    "AYT": [
        SubjectDef("edebiyat", "Türk Dili ve Edebiyatı", 24, ["EDEBIYAT", "TURK DILI VE EDEBIYATI"]),
        SubjectDef("tarih1", "Tarih-1", 10, ["TARIH 1", "TARIH1"]),
        SubjectDef("cografya1", "Coğrafya-1", 6, ["COGRAFYA 1", "COGRAFYA1"]),
        SubjectDef("tarih2", "Tarih-2", 11, ["TARIH 2", "TARIH2"]),
        SubjectDef("cografya2", "Coğrafya-2", 11, ["COGRAFYA 2", "COGRAFYA2"]),
        SubjectDef("felsefe", "Felsefe Grubu", 12, ["FELSEFE"]),
        SubjectDef("din", "Din Kültürü", 6, ["DIN"]),
        SubjectDef("matematik", "Matematik", 40, ["MATEMATIK", "MAT"]),
        SubjectDef("fizik", "Fizik", 14, ["FIZIK"]),
        SubjectDef("kimya", "Kimya", 13, ["KIMYA"]),
        SubjectDef("biyoloji", "Biyoloji", 13, ["BIYOLOJI"]),
    ],
    "YDT": [SubjectDef("yabanci_dil", "Yabancı Dil", 80, ["YABANCI DIL", "INGILIZCE", "YDT"])],
}

WRONG_DIVISOR = {"LGS": 3, "TYT": 4, "AYT": 4, "YDT": 4, "BRANS": 4}

# Eski sürümde tek kalem tanımlanan dersler. Sonuç kaydı yoksa başlangıçta kaldırılır; varsa geçmiş veri için kalır
# ama yeni yüklemelerde aranmaz.
LEGACY_SUBJECTS: dict[str, list[str]] = {"TYT": ["sosyal", "fen"]}
