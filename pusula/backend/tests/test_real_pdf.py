"""Gerçek örnek PDF doğrulama testleri.

Gerçek dosya kişisel veri içerdiği için depoda bulunmaz. Dosya `samples/` klasörüne
konduğunda (veya PUSULA_SAMPLE_PDF ile yolu verildiğinde) bu testler çalışır.
Beklenen değerler yalnızca test referansıdır; uygulama kodunda sabit değildir.
"""
import os
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import pymupdf as fitz
import pytest

from app.parsers.base_parser import ParseContext
from app.parsers.parser_registry import parse_auto
from app.parsers.subjects import DEFAULT_SUBJECTS
from app.parsers.validation import row_status, validate_row

SAMPLE = Path(os.environ.get("PUSULA_SAMPLE_PDF", Path(__file__).resolve().parents[2] / "samples" / "Ozgecan Aslan strateji LGS Genel.pdf"))
pytestmark = pytest.mark.skipif(not SAMPLE.exists(), reason=f"Gerçek örnek PDF yok: {SAMPLE}")
CTX = ParseContext(DEFAULT_SUBJECTS["LGS"], 3, "LGS")


def r2(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"), ROUND_HALF_UP)


@pytest.fixture(scope="module")
def res():
    return parse_auto(fitz.open(SAMPLE), CTX)


def test_structure(res):
    assert res.page_count == 4
    assert len(res.rows) == 86
    assert res.page_row_counts == [27, 27, 27, 5]


def test_summary_stats(res):
    nets = [r.total_net for r in res.rows]
    scores = [r.score for r in res.rows]
    assert r2(sum(nets) / len(nets)) == Decimal("36.24")
    assert r2(sum(scores) / len(scores)) == Decimal("248.46")
    assert max(scores) == Decimal("475.3844")
    assert min(scores) == Decimal("101.9265")
    assert max(nets) == Decimal("84.67")
    assert min(nets) == Decimal("0.67")


@pytest.mark.parametrize("code,expected", [
    ("turkce", "45.29"), ("matematik", "24.73"), ("din", "57.75"),
    ("fen", "31.16"), ("inkilap", "56.20"), ("ingilizce", "46.05"),
])
def test_subject_percent_averages(res, code, expected):
    vals = [r.subjects[code].percent for r in res.rows]
    assert None not in vals
    assert r2(sum(vals) / len(vals)) == Decimal(expected)


def test_placeholder_numbers(res):
    zeros = [r for r in res.rows if r.student_no and set(r.student_no) == {"0"}]
    assert len(zeros) == 80


def test_no_errors(res):
    for r in res.rows:
        validate_row(r, CTX)
    errors = [(r.page, r.name, [i["message"] for i in r.issues if i["level"] == "error"]) for r in res.rows if row_status(r.issues) == "error"]
    assert errors == []
