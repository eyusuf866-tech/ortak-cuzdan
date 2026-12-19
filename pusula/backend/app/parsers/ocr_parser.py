"""Taranmış (metin katmanı olmayan) PDF'ler için OCR.

PyMuPDF'in Tesseract entegrasyonu kullanılır; sunucuda `tesseract` ve Türkçe dil paketi
(`tesseract-ocr-tur`) kurulu olmalıdır. OCR çıktısı koordinatlı kelimeler ürettiği için
aynı koordinat tabanlı Crystal Reports düzen çözümleyicisine verilir.
OCR hataya açıktır: bu yoldan gelen tüm satırlar 'OCR ile okundu' uyarısı taşır ve
kullanıcı kontrolü olmadan aktarılmaz.
"""
from __future__ import annotations

import os
import shutil

import pymupdf as fitz

from app.parsers.base_parser import BaseParser, ParseContext, ParseResult, UnrecognizedFormat


def ocr_available() -> bool:
    return shutil.which("tesseract") is not None


class OCRParser(BaseParser):
    name = "ocr"
    label = "OCR (taranmış PDF)"
    description = "Metin katmanı olmayan PDF'leri Tesseract ile okur. Sonuçlar mutlaka kontrol edilmelidir."

    def detect(self, doc, ctx) -> float:
        return 0.0

    def parse(self, doc: fitz.Document, ctx: ParseContext) -> ParseResult:
        if not ocr_available():
            raise UnrecognizedFormat("PDF taranmış görünüyor ve sunucuda OCR motoru (tesseract) kurulu değil.")
        tessdata = os.environ.get("TESSDATA_PREFIX")
        textpages = {}
        for pno, page in enumerate(doc, start=1):
            kwargs = {"language": "tur+eng", "dpi": 300, "full": True}
            if tessdata:
                kwargs["tessdata"] = tessdata
            textpages[pno] = page.get_textpage_ocr(**kwargs)
        from app.parsers.crystal_reports_lgs import CrystalReportsLGSParser

        res = CrystalReportsLGSParser().parse(doc, ctx, textpages=textpages)
        res.parser_name = self.name
        res.confidence = min(res.confidence, 0.5)
        res.warnings.append("Bu dosya OCR ile okundu. Tüm değerleri kontrol etmeden aktarmayın.")
        for r in res.rows:
            r.issues.append({"level": "warning", "code": "ocr", "message": "OCR ile okundu; değerleri kontrol edin.", "field": None})
        return res
