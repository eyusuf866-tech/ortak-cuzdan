"""Parser birim testleri – tamamen sentetik PDF'lerle."""
from decimal import Decimal

import pymupdf as fitz
import pytest

from app.parsers.base_parser import ParseContext, UnrecognizedFormat
from app.parsers.numbers import is_number, parse_decimal
from app.parsers.parser_registry import parse_auto
from app.parsers.subjects import DEFAULT_SUBJECTS
from app.parsers.validation import row_status, validate_row
from tests.fixtures.synthetic_pdf import build_pdf, make_students

CTX = ParseContext(DEFAULT_SUBJECTS["LGS"], 3, "LGS")


@pytest.fixture(scope="module")
def students():
    return make_students()


@pytest.fixture(scope="module")
def parsed(tmp_path_factory, students):
    p = build_pdf(tmp_path_factory.mktemp("pdf") / "s.pdf", students)
    return parse_auto(fitz.open(p), CTX)


def test_decimal_parsing_keeps_precision():
    assert parse_decimal("84,67") == Decimal("84.67")
    assert parse_decimal("475,3844") == Decimal("475.3844")
    assert parse_decimal("17,33") == Decimal("17.33")
    assert parse_decimal("86,67") == Decimal("86.67")
    assert parse_decimal("-1,33") == Decimal("-1.33")
    assert parse_decimal("1.234,5") == Decimal("1234.5")
    assert parse_decimal("abc") is None
    assert is_number("000000") and is_number("0,67") and not is_number("8-A")


def test_page_and_student_counts(parsed):
    assert parsed.page_count == 4
    assert len(parsed.rows) == 86
    assert parsed.page_row_counts == [27, 27, 27, 5]


def test_every_cell_matches_truth(parsed, students):
    for row, truth in zip(parsed.rows, students, strict=True):
        assert row.name == truth["name"]
        assert row.student_no == truth["no"]
        assert row.group_label == truth["group"]
        assert row.total_net == truth["total"]
        assert row.score == truth["score"]
        for code, t in truth["subjects"].items():
            s = row.subjects[code]
            assert (s.correct, s.wrong, s.net, s.percent) == (t["correct"], t["wrong"], t["net"], t["percent"]), (row.name, code)


def test_averages_row_not_a_student(parsed):
    assert parsed.averages_row is not None
    assert all("ORTALAMA" not in (r.name or "") for r in parsed.rows)
    assert all(not (r.name or "").startswith("Sayfa") for r in parsed.rows)


def test_validation_flags_clamped_nets_but_all_rows_valid(parsed):
    statuses = set()
    codes = set()
    for r in parsed.rows:
        validate_row(r, CTX)
        statuses.add(row_status(r.issues))
        codes |= {i["code"] for i in r.issues}
    assert statuses == {"ok"}
    assert "placeholder_no" not in codes  # numara kullanılmıyor, uyarı üretilmez


def test_missing_cell_does_not_shift_columns(tmp_path):
    st = make_students(n=10, seed=3)
    p = build_pdf(tmp_path / "m.pdf", st, missing_cells={(2, "matematik.Y"), (4, "total")})
    res = parse_auto(fitz.open(p), CTX)
    r = res.rows[2]
    assert r.subjects["matematik"].wrong is None
    assert r.subjects["matematik"].net == st[2]["subjects"]["matematik"]["net"]
    assert r.subjects["fen"].correct == st[2]["subjects"]["fen"]["correct"]
    assert r.total_net == st[2]["total"]
    validate_row(r, CTX)
    assert row_status(r.issues) == "error"
    r4 = res.rows[4]
    assert r4.total_net is None and r4.score == st[4]["score"]


def test_multi_word_and_wrapped_names(tmp_path):
    names = ["MEHMET ALİ YILMAZ", "AYŞE GÜL NUR ÇİFTÇİ", "ŞÜKRÜ IŞIK"]
    st = make_students(n=5, seed=4, names=names)
    p = build_pdf(tmp_path / "w.pdf", st, wrap_names={1})
    res = parse_auto(fitz.open(p), CTX)
    assert [r.name for r in res.rows[:3]] == names
    assert any(i["code"] == "name_wrapped" for i in res.rows[1].issues)
    assert len(res.rows) == 5


def test_unrecognized_pdf_raises(tmp_path):
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Bu bir sınav sonuç listesi değildir. " * 5)
    with pytest.raises(UnrecognizedFormat):
        parse_auto(doc, CTX)


def test_form_name_score_handles_optical_form_errors():
    """Optik formdan gelen bozuk isimler doğru kişiye yüksek, başka kişiye düşük puan almalı (sentetik isimler)."""
    from app.services.matching import AUTO_MATCH_THRESHOLD, form_name_score
    from app.services.textnorm import normalize_name as n

    good = [("AYŞE NUR KARAKOYUN", "Ayşe Nur Karakoyunlu"),  # kesilmiş soyad
            ("F ZEYNEP DEMİRTAŞ", "Fatma Zeynep Demirtaş"),  # baş harf
            ("ALİRIZA TOPRAK", "Ali Rıza Toprak"),  # bitişik ad
            ("EMRE * OKSAL", "Emre Koksal"),  # okunamayan kutu
            ("MEHMET ALİ YILDIRIM", "Mehmet Ali Yıldırım")]  # üç isim
    for raw, real in good:
        assert form_name_score(raw, n(real)) >= AUTO_MATCH_THRESHOLD, (raw, real)
    assert form_name_score("AYŞE NUR KARAKOYUN", n("Ayşe Toprak")) < AUTO_MATCH_THRESHOLD
    assert form_name_score("MEHMET ALİ YILDIRIM", n("Ali Yıldırım")) < form_name_score("MEHMET ALİ YILDIRIM", n("Mehmet Ali Yıldırım"))


def test_different_people_are_not_suggested():
    """Yalnızca adı ya da yalnızca soyadı aynı olan farklı kişiler öneri eşiğinin altında kalmalı."""
    from app.services.matching import SCOPE_SUGGEST_THRESHOLD, form_name_score
    from app.services.textnorm import normalize_name as n

    for raw, other in [("AHMET KAYA", "Mehmet Kaya"), ("ELİF YILMAZ", "Elif Kaya"), ("BURAK YILMAZ", "Ayşe Yılmaz"),
                       ("ZEYNEP YAREN KILIN", "Zeynep Altın"), ("NUR ASLAN", "Muhammed Ali Aslan"), ("EFE * LÇOK", "Efe Kaya"),
                       ("MUHAMMED ALİ ASLAN", "Ali Aslan")]:
        assert form_name_score(raw, n(other)) < SCOPE_SUGGEST_THRESHOLD, (raw, other)
