"""Tanınmayan formatlar için kullanıcı eşleştirmeli genel tablo parser'ı.

1. preview(): Satırları boşluklara göre hücrelere böler, örnek satırları döner.
2. Kullanıcı her hücre sırasına bir rol atar (ad, numara, ders doğru/yanlış/net/yüzde, toplam net, puan, yok say).
3. parse(): Hücre sayısı eşleştirmeyle uyuşmayan satırlar kaydırılmaz; hata olarak işaretlenir.
"""
from __future__ import annotations

import re
from collections import Counter

import pymupdf as fitz

from app.parsers.base_parser import (
    BaseParser,
    Line,
    ParseContext,
    ParsedRow,
    ParsedSubject,
    ParseResult,
    UnrecognizedFormat,
    group_lines,
    page_words,
)
from app.parsers.numbers import is_number, parse_decimal, parse_int
from app.services.textnorm import normalize_name

ROLES = ["ignore", "name", "student_no", "group", "total_net", "score"]
MEASURES = {"D": "correct", "Y": "wrong", "N": "net", "P": "percent"}


def split_cells(line: Line, gap: float = 3.5) -> list[str]:
    cells: list[list] = []
    for w in line.words:
        if cells and not is_number(w.text) and not is_number(cells[-1][-1].text) and w.x0 - cells[-1][-1].x1 < gap * 2.2:
            cells[-1].append(w)
        else:
            cells.append([w])
    return [" ".join(x.text for x in c) for c in cells]


def preview(doc: fitz.Document, max_rows: int = 25) -> dict:
    rows = []
    for pno, page in enumerate(doc, start=1):
        for line in group_lines(page_words(page), pno):
            cells = split_cells(line)
            if len(cells) >= 5 and sum(is_number(c) for c in cells) >= 3:
                rows.append({"page": pno, "line": line.index, "cells": cells})
        if len(rows) >= max_rows:
            break
    counts = Counter(len(r["cells"]) for r in rows)
    expected = counts.most_common(1)[0][0] if counts else 0
    return {"column_count": expected, "rows": rows[:max_rows], "cell_count_distribution": dict(counts)}


class GenericTableParser(BaseParser):
    name = "generic_table"
    label = "Genel tablo (sütun eşleştirmeli)"
    description = "Tanınmayan formatlar için; kullanıcının sütun eşleştirmesine göre okur."

    def detect(self, doc, ctx) -> float:
        return 0.0  # otomatik seçilmez; yalnızca eşleştirme ile kullanılır

    def parse(self, doc: fitz.Document, ctx: ParseContext) -> ParseResult:
        mapping = (ctx.column_mapping or {}).get("columns")
        if not mapping:
            raise UnrecognizedFormat("Sütun eşleştirmesi verilmedi.")
        qmap = {s.code: s.question_count for s in ctx.subjects}
        rows: list[ParsedRow] = []
        page_counts = []
        averages = None
        for pno, page in enumerate(doc, start=1):
            count = 0
            for line in group_lines(page_words(page), pno):
                cells = split_cells(line)
                if len(cells) < 5 or sum(is_number(c) for c in cells) < 3:
                    continue
                if normalize_name(cells[0]).startswith("ORTALAMA"):
                    averages = {"raw_text": line.text}
                    continue
                subjects = {s.code: ParsedSubject(code=s.code, question_count=qmap[s.code]) for s in ctx.subjects}
                row = ParsedRow(pno, line.index, line.bbox, line.text, None, None, None, None, None, subjects, [])
                if len(cells) != len(mapping):
                    row.issues.append({"level": "error", "code": "column_count", "field": None,
                                       "message": f"Satırda {len(cells)} hücre var, eşleştirmede {len(mapping)} sütun tanımlı. Değerler kaydırılmadı; lütfen düzeltin."})
                    row.name = next((c for c in cells if not is_number(c)), None)
                else:
                    for role, val in zip(mapping, cells, strict=True):
                        if role == "name":
                            row.name = val
                        elif role == "student_no":
                            row.student_no = val
                        elif role == "group":
                            row.group_label = val
                        elif role == "total_net":
                            row.total_net = parse_decimal(val)
                        elif role == "score":
                            row.score = parse_decimal(val)
                        elif "." in role:
                            code, m = role.split(".", 1)
                            if code in subjects and m in MEASURES:
                                attr = MEASURES[m]
                                setattr(subjects[code], attr, parse_int(val) if attr in ("correct", "wrong") else parse_decimal(val))
                rows.append(row)
                count += 1
            page_counts.append(count)
        if not rows:
            raise UnrecognizedFormat("Eşleştirmeye uyan satır bulunamadı.")
        return ParseResult(self.name, doc.page_count, rows, page_counts, averages, [], {"mapping": mapping})


def validate_mapping(mapping: list[str], subject_codes: list[str]) -> list[str]:
    errs = []
    valid = set(ROLES) | {f"{c}.{m}" for c in subject_codes for m in MEASURES}
    for r in mapping:
        if r not in valid:
            errs.append(f"Geçersiz sütun rolü: {r}")
    if "name" not in mapping:
        errs.append("Ad Soyad sütunu seçilmeli.")
    for c in subject_codes:
        if f"{c}.D" not in mapping or f"{c}.Y" not in mapping:
            errs.append(f"{c}: doğru ve yanlış sütunları seçilmeli.")
    dup = [r for r, n in Counter(m for m in mapping if m != "ignore").items() if n > 1]
    if dup:
        errs.append("Birden fazla kez seçilen roller: " + ", ".join(dup))
    _ = re
    return errs
