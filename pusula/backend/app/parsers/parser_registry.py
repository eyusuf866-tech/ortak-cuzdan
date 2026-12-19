"""Parser kayıt defteri. Yeni format = yeni sınıf + register() çağrısı."""
from __future__ import annotations

import pymupdf as fitz

from app.parsers.base_parser import BaseParser, ParseContext, ParseResult, UnrecognizedFormat, has_text_layer

_REGISTRY: dict[str, BaseParser] = {}
DETECT_THRESHOLD = 0.7


def register(parser: BaseParser) -> None:
    _REGISTRY[parser.name] = parser


def get(name: str) -> BaseParser:
    return _REGISTRY[name]


def available() -> list[dict]:
    return [{"name": p.name, "label": p.label, "description": p.description} for p in _REGISTRY.values()]


def detect(doc: fitz.Document, ctx: ParseContext) -> list[tuple[str, float]]:
    scores = []
    for p in _REGISTRY.values():
        if p.name in ("generic_table", "ocr"):
            continue
        try:
            scores.append((p.name, p.detect(doc, ctx)))
        except Exception:  # noqa: BLE001 - bir parser'ın hatası diğerlerini engellemesin
            scores.append((p.name, 0.0))
    return sorted(scores, key=lambda x: -x[1])


def parse_auto(doc: fitz.Document, ctx: ParseContext) -> ParseResult:
    """Uygun parser'ı seçer. Güvenle tanınamayan formatta UnrecognizedFormat yükseltir."""
    if not has_text_layer(doc):
        ocr = _REGISTRY.get("ocr")
        if ocr is None:
            raise UnrecognizedFormat("PDF'de metin katmanı yok (taranmış belge).")
        return ocr.parse(doc, ctx)
    scores = detect(doc, ctx)
    if not scores or scores[0][1] < DETECT_THRESHOLD:
        raise UnrecognizedFormat("PDF formatı tanınmadı. Sütun eşleştirme gerekiyor.")
    return _REGISTRY[scores[0][0]].parse(doc, ctx)


def _bootstrap() -> None:
    from app.parsers.crystal_reports_lgs import CrystalReportsLGSParser
    from app.parsers.generic_table_parser import GenericTableParser
    from app.parsers.ocr_parser import OCRParser

    register(CrystalReportsLGSParser())
    register(GenericTableParser())
    register(OCRParser())


_bootstrap()
