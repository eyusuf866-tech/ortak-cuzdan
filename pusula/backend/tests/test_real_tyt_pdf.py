"""Gerçek TYT sonuç belgesi doğrulaması (dosya kişisel veri içerir, depoda yoktur; samples/ klasörüne konunca çalışır).

Beklenen değerler yalnızca test referansıdır; uygulama kodunda sabit değildir. Test, isim içermez.
"""
import os
from decimal import Decimal
from pathlib import Path

import pymupdf as fitz
import pytest

from app.parsers.base_parser import ParseContext
from app.parsers.parser_registry import parse_auto
from app.parsers.subjects import DEFAULT_SUBJECTS
from app.parsers.validation import row_status, validate_row

SAMPLE = Path(os.environ.get("PUSULA_SAMPLE_TYT_PDF", Path(__file__).resolve().parents[2] / "samples" / "Ozgecan Aslan Limit TYT Genel.pdf"))
pytestmark = pytest.mark.skipif(not SAMPLE.exists(), reason=f"Gerçek TYT örneği yok: {SAMPLE}")
CTX = ParseContext(DEFAULT_SUBJECTS["TYT"], 4, "TYT")


@pytest.fixture(scope="module")
def res():
    return parse_auto(fitz.open(SAMPLE), CTX)


def test_tyt_structure(res):
    assert res.page_count == 10
    assert len(res.rows) == 195
    assert [s["code"] for s in res.layout["subjects"]] == ["turkce", "tarih", "cografya", "felsefe", "din", "matematik", "fizik", "kimya", "biyoloji"]


def test_tyt_rows_valid_and_consistent(res):
    for row in res.rows:
        validate_row(row, CTX)
        assert row_status(row.issues) != "error", (row.page, row.line_no, row.issues)
        assert row.score is not None
        assert sum(s.net for s in row.subjects.values()) == row.total_net
        for s in row.subjects.values():
            assert s.net == Decimal(s.correct) - Decimal(s.wrong) / 4


def test_three_word_names_not_split_into_cells(res):
    # Üç kelimeli isimlerin son kelimesi ders hücresine kaymamalı
    assert sum(1 for r in res.rows if len(r.name.split()) >= 3) >= 30
    assert not any(i["code"] == "cell_conflict" for r in res.rows for i in r.issues)
