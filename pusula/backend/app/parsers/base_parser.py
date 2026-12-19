"""Parser altyapısı. Yeni bir yayınevi formatı eklemek için BaseParser'dan türeyen bir sınıf
yazıp parser_registry'ye kaydetmek yeterlidir; uygulamanın geri kalanı değişmez."""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from decimal import Decimal
from typing import Any

import pymupdf as fitz


class UnrecognizedFormat(Exception):
    """PDF bu parser tarafından güvenle okunamıyor. Yanlış veri aktarmak yerine eşleştirme ekranı gösterilir."""


@dataclass
class SubjectDef:
    code: str
    name: str
    question_count: int
    aliases: list[str] = field(default_factory=list)


@dataclass
class ParseContext:
    subjects: list[SubjectDef]
    wrong_divisor: int = 3  # LGS: 3 yanlış 1 doğruyu götürür. 0 = ceza yok
    exam_family: str = "LGS"
    column_mapping: dict | None = None  # generic parser için kullanıcı eşleştirmesi


@dataclass
class Word:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    merged: bool = False

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) / 2

    @property
    def yc(self) -> float:
        return (self.y0 + self.y1) / 2


@dataclass
class Line:
    page: int
    index: int
    words: list[Word]

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)

    @property
    def bbox(self) -> list[float]:
        return [round(min(w.x0 for w in self.words), 1), round(min(w.y0 for w in self.words), 1),
                round(max(w.x1 for w in self.words), 1), round(max(w.y1 for w in self.words), 1)]


@dataclass
class ParsedSubject:
    code: str
    question_count: int
    correct: int | None = None
    wrong: int | None = None
    net: Decimal | None = None
    percent: Decimal | None = None


@dataclass
class ParsedRow:
    page: int
    line_no: int
    bbox: list[float]
    raw_text: str
    name: str | None
    student_no: str | None
    group_label: str | None
    total_net: Decimal | None
    score: Decimal | None
    subjects: dict[str, ParsedSubject]
    issues: list[dict] = field(default_factory=list)

    def to_json(self) -> dict[str, Any]:
        def conv(v):
            if isinstance(v, Decimal):
                return str(v)
            if isinstance(v, dict):
                return {k: conv(x) for k, x in v.items()}
            if isinstance(v, list):
                return [conv(x) for x in v]
            return v

        d = asdict(self)
        return conv(d)


@dataclass
class ParseResult:
    parser_name: str
    page_count: int
    rows: list[ParsedRow]
    page_row_counts: list[int]
    averages_row: dict | None = None
    warnings: list[str] = field(default_factory=list)
    layout: dict = field(default_factory=dict)
    confidence: float = 1.0


class BaseParser:
    name: str = "base"
    label: str = "Temel"
    description: str = ""
    families: tuple[str, ...] = ("LGS", "YKS")

    def detect(self, doc: fitz.Document, ctx: ParseContext) -> float:
        """0-1 arası güven puanı döner."""
        raise NotImplementedError

    def parse(self, doc: fitz.Document, ctx: ParseContext) -> ParseResult:
        raise NotImplementedError


# ---------- Ortak yardımcılar ----------

_MERGED_RE = re.compile(r"^(\d{1,3},\d{2})(\d{1,3},\d{2,4})$")


def split_merged_numbers(w: Word) -> list[Word]:
    """Bitişik basılmış iki ondalık değeri ayırır: '20,00100,00' -> '20,00' + '100,00'.

    Yalnızca her iki parça da virgüllü ve ilk parça tam 2 ondalık basamaklıysa ayırır;
    belirsiz durumlarda kelimeye dokunmaz (doğrulama aşaması uyarı üretir).
    """
    m = _MERGED_RE.match(w.text)
    if not m:
        return [w]
    a, b = m.group(1), m.group(2)
    split_x = w.x0 + (w.x1 - w.x0) * len(a) / len(w.text)
    return [Word(w.x0, w.y0, split_x, w.y1, a, merged=True), Word(split_x, w.y0, w.x1, w.y1, b, merged=True)]


def page_words(page: fitz.Page, textpage=None) -> list[Word]:
    raw = page.get_text("words", textpage=textpage) if textpage is not None else page.get_text("words")
    out: list[Word] = []
    for w in raw:
        if not w[4].strip():
            continue
        out.extend(split_merged_numbers(Word(w[0], w[1], w[2], w[3], w[4])))
    return out


def group_lines(words: list[Word], page_no: int, tol: float | None = None) -> list[Line]:
    """Kelimeleri dikey merkezlerine göre satırlara gruplar."""
    if not words:
        return []
    ws = sorted(words, key=lambda w: (w.yc, w.x0))
    heights = sorted(w.y1 - w.y0 for w in ws)
    med_h = heights[len(heights) // 2] or 8
    tol = tol if tol is not None else max(1.5, med_h * 0.45)
    lines: list[list[Word]] = []
    cur: list[Word] = [ws[0]]
    cur_y = ws[0].yc
    for w in ws[1:]:
        if abs(w.yc - cur_y) <= tol:
            cur.append(w)
            cur_y = sum(x.yc for x in cur) / len(cur)
        else:
            lines.append(cur)
            cur = [w]
            cur_y = w.yc
    lines.append(cur)
    return [Line(page_no, i, sorted(l, key=lambda w: w.x0)) for i, l in enumerate(lines)]


def has_text_layer(doc: fitz.Document, min_chars: int = 50) -> bool:
    total = 0
    for p in doc:
        total += len(p.get_text("text").strip())
        if total >= min_chars:
            return True
    return False
