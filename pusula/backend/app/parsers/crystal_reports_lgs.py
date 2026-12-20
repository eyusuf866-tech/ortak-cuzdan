"""Crystal Reports ile üretilmiş, metin tabanlı, yatay 'genel sonuç listesi' PDF'leri için parser.

Algoritma (koordinat tabanlı):
1. PyMuPDF ile her kelimenin x/y koordinatları alınır.
2. Kelimeler dikey merkezlerine göre satırlara gruplanır.
3. 'D Y N P' alt başlık satırı bulunur; ardışık D..P grupları birer ders sütun bloğudur.
   Ders adları bu blokların üstündeki başlık kelimelerinden tanınır.
4. Ders blokları dışındaki başlık kelimeleri (Adı Soyadı, Öğr. No, Grup, Toplam Net, Puan...)
   sütunlara kümelenir.
5. Veri satırlarındaki sayılar, sayfa genelinde aynı hizada duran değerler kümelenerek
   (sağa/sola/ortaya hizalı olması fark etmez) sütun konumlarına bağlanır. Bu sayede bir hücre
   boş kaldığında diğer değerler kaymaz.
6. Sayfa numaraları, tekrar eden başlıklar ve ORTALAMALAR satırı öğrenci olarak alınmaz.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal

import pymupdf as fitz

from app.parsers.base_parser import (
    BaseParser,
    Line,
    ParseContext,
    ParsedRow,
    ParsedSubject,
    ParseResult,
    UnrecognizedFormat,
    Word,
    group_lines,
    has_text_layer,
    page_words,
)
from app.parsers.numbers import is_number, parse_decimal, parse_int
from app.services.textnorm import normalize_name

MEASURE_LETTERS = {"D", "Y", "N", "P", "B"}
AVERAGE_PREFIXES = ("ORTALAMA", "GENEL ORTALAMA", "KURUM ORTALAMASI", "SINIF ORTALAMASI")
PAGE_NO_RE = re.compile(r"^(SAYFA|PAGE)?\s*\d+\s*(/|OF|DE|\s)?\s*\d*$")

ROLE_KEYWORDS = [
    ("score", ["PUAN", "PUANI", "LGS PUANI", "PUANLAR", "TYTP", "TYT PUANI", "TYT PUAN"]),
    ("total_net", ["TOPLAM", "TOP NET", "TOPNET", "TOP"]),
    ("student_no", ["NO", "NUMARA", "NUMARASI", "OGR NO", "OGRNO", "NUMARASİ"]),
    ("group", ["GRUP", "GRUBU", "SINIF", "SUBE", "SINIFI"]),
    ("name", ["ADI", "AD", "SOYADI", "SOYAD", "ADSOYAD", "ISIM", "OGRENCI"]),
    ("ignore", ["SIRA", "DERECE", "KURUM", "GENEL", "IL", "ILCE", "SINAV", "SN", "S NO"]),
]


@dataclass
class Column:
    role: str  # name | student_no | group | total_net | score | measure | ignore | unknown
    x0: float
    x1: float
    label: str = ""
    subject: str | None = None
    measure: str | None = None  # D | Y | N | P | B

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) / 2


@dataclass
class Layout:
    columns: list[Column]
    header_bottom: float
    subjects: list[dict] = field(default_factory=list)  # [{code, question_count, x0, x1, label}]
    measure_letters: list[str] = field(default_factory=list)
    subject_from_header: bool = True

    def describe(self) -> dict:
        return {
            "subjects": self.subjects,
            "columns": [
                {"role": c.role, "label": c.label, "subject": c.subject, "measure": c.measure, "x0": round(c.x0, 1), "x1": round(c.x1, 1)}
                for c in self.columns
            ],
            "subject_from_header": self.subject_from_header,
        }


def _norm(t: str) -> str:
    return normalize_name(t)


class CrystalReportsLGSParser(BaseParser):
    name = "crystal_reports_lgs"
    label = "Crystal Reports – Genel Sonuç Listesi (LGS/TYT)"
    description = "Metin katmanlı, sütunlarında her ders için D/Y/N/P bulunan yatay sonuç listeleri."

    # ---------------- tespit ----------------
    def detect(self, doc: fitz.Document, ctx: ParseContext) -> float:
        if not has_text_layer(doc):
            return 0.0
        page = doc[0]
        lines = group_lines(page_words(page), 1)
        mline = self._find_measure_line(lines)
        if mline is None:
            return 0.0
        groups = self._measure_groups(mline)
        score = 0.5
        if len(groups) >= len(ctx.subjects):
            score += 0.2
        header_text = " ".join(_norm(l.text) for l in lines if l.words[0].y0 < mline.words[0].y0)
        hits = sum(1 for s in ctx.subjects if any(a in header_text for a in self._aliases(s)))
        score += 0.3 * hits / max(1, len(ctx.subjects))
        meta = (doc.metadata or {})
        if "crystal" in (meta.get("producer", "") + meta.get("creator", "")).lower():
            score = min(1.0, score + 0.05)
        return round(min(score, 1.0), 3)

    # ---------------- ana akış ----------------
    def parse(self, doc: fitz.Document, ctx: ParseContext, textpages: dict | None = None) -> ParseResult:
        rows: list[ParsedRow] = []
        page_counts: list[int] = []
        warnings: list[str] = []
        averages: dict | None = None
        skipped: list[dict] = []
        layout: Layout | None = None
        for pno, page in enumerate(doc, start=1):
            tp = (textpages or {}).get(pno)
            words = page_words(page, tp)
            lines = group_lines(words, pno)
            page_layout = self._build_layout(lines, ctx)
            if page_layout is None:
                if layout is None:
                    if pno == 1:
                        raise UnrecognizedFormat("İlk sayfada D/Y/N/P başlık satırı bulunamadı.")
                    page_counts.append(0)
                    continue
                warnings.append(f"Sayfa {pno}: başlık bulunamadı, önceki sayfanın sütun düzeni kullanıldı.")
                header_bottom = 0.0
            else:
                layout = page_layout
                header_bottom = layout.header_bottom
            assert layout is not None
            data_lines = [l for l in lines if l.words[0].y0 > header_bottom + 0.5]
            anchors = self._learn_anchors(data_lines, layout)
            count = 0
            prev_row: ParsedRow | None = None
            for line in data_lines:
                kind = self._classify_line(line, layout)
                if kind == "average":
                    averages = self._parse_average(line, layout, anchors, ctx)
                    prev_row = None
                    continue
                if kind == "noise":
                    skipped.append({"page": pno, "line": line.index, "text": line.text[:120]})
                    continue
                if kind == "name_continuation" and prev_row is not None:
                    extra = " ".join(w.text for w in line.words)
                    prev_row.name = f"{prev_row.name} {extra}".strip()
                    prev_row.issues.append({"level": "info", "code": "name_wrapped", "message": "İsim PDF'de iki satıra bölünmüş; birleştirildi.", "field": "name"})
                    continue
                if kind == "name_continuation":
                    skipped.append({"page": pno, "line": line.index, "text": line.text[:120]})
                    continue
                row = self._parse_row(line, layout, anchors, ctx)
                rows.append(row)
                prev_row = row
                count += 1
            page_counts.append(count)
        if not rows:
            raise UnrecognizedFormat("Öğrenci satırı bulunamadı.")
        if layout and not layout.subject_from_header:
            warnings.append("Ders adları başlıktan tanınamadı; varsayılan ders sırası kullanıldı. Lütfen sütunları kontrol edin.")
        res = ParseResult(
            parser_name=self.name,
            page_count=doc.page_count,
            rows=rows,
            page_row_counts=page_counts,
            averages_row=averages,
            warnings=warnings,
            layout={**(layout.describe() if layout else {}), "skipped_lines": skipped[:200]},
            confidence=1.0 if layout and layout.subject_from_header else 0.6,
        )
        return res

    # ---------------- başlık çözümleme ----------------
    @staticmethod
    def _aliases(s) -> list[str]:
        base = [_norm(s.name)] + [_norm(a) for a in s.aliases]
        return [a for a in base if a]

    @staticmethod
    def _find_measure_line(lines: list[Line]) -> Line | None:
        best = None
        for l in lines:
            letters = [w for w in l.words if w.text.strip().upper() in MEASURE_LETTERS]
            if len(letters) >= 8 and len(letters) >= 0.6 * len(l.words):
                if best is None or len(letters) > len([w for w in best.words if w.text.upper() in MEASURE_LETTERS]):
                    best = l
        return best

    @staticmethod
    def _measure_groups(mline: Line) -> list[list[Word]]:
        groups: list[list[Word]] = []
        for w in mline.words:
            t = w.text.strip().upper()
            if t not in MEASURE_LETTERS:
                continue
            if t == "D" or not groups:
                groups.append([w])
            else:
                groups[-1].append(w)
        return [g for g in groups if len(g) >= 2]

    def _build_layout(self, lines: list[Line], ctx: ParseContext) -> Layout | None:
        mline = self._find_measure_line(lines)
        if mline is None:
            return None
        groups = self._measure_groups(mline)
        if not groups:
            return None
        m_top = min(w.y0 for w in mline.words)
        m_bottom = max(w.y1 for w in mline.words)
        line_h = max(6.0, m_bottom - m_top)
        # Başlık bölgesi: ölçü satırının hemen üstündeki, aralarında büyük boşluk olmayan satırlar
        # (sınav adı / kurum başlığı gibi daha yukarıdaki satırlar dahil edilmez)
        above = sorted([l for l in lines if max(w.y1 for w in l.words) <= m_top + 0.5], key=lambda l: -l.words[0].y0)
        header_lines: list[Line] = []
        top = m_top
        for l in above:
            lb = max(w.y1 for w in l.words)
            if top - lb <= line_h * 1.6 and len(header_lines) < 4:
                header_lines.append(l)
                top = min(w.y0 for w in l.words)
            else:
                break
        header_words = [w for l in header_lines for w in l.words]
        spans = []
        for i, g in enumerate(groups):
            gx0, gx1 = g[0].x0, g[-1].x1
            left_gap = (gx0 - groups[i - 1][-1].x1) / 2 if i > 0 else 6
            right_gap = (groups[i + 1][0].x0 - gx1) / 2 if i + 1 < len(groups) else 6
            spans.append((gx0 - left_gap, gx1 + right_gap))

        # Ders kimliği
        used: set[str] = set()
        subj_info = []
        from_header = True
        for i, (sx0, sx1) in enumerate(spans):
            ws = sorted([w for w in header_words if sx0 <= w.xc <= sx1], key=lambda w: (round(w.y0), w.x0))
            label = " ".join(w.text for w in ws)
            nlabel = _norm(label)
            best, best_len = None, 0
            for sd in ctx.subjects:
                if sd.code in used:
                    continue
                for a in self._aliases(sd):
                    if a and re.search(rf"(^| ){re.escape(a)}( |$)", nlabel) and len(a) > best_len:
                        best, best_len = sd, len(a)
            qc = None
            m = re.search(r"\((\d{1,3})\)|(\d{1,3}) ?SORU", label.upper())
            if m:
                qc = int(m.group(1) or m.group(2))
            subj_info.append({"label": label, "def": best, "qc": qc, "x0": sx0, "x1": sx1})
            if best:
                used.add(best.code)
        if any(s["def"] is None for s in subj_info[: len(ctx.subjects)]):
            # Başlıktan tanınamayan bloklar için varsayılan sıra (uyarı üretilir)
            if len(subj_info) >= len(ctx.subjects):
                from_header = all(s["def"] is not None for s in subj_info[: len(ctx.subjects)])
                for s, sd in zip(subj_info, ctx.subjects, strict=False):
                    if s["def"] is None and sd.code not in used:
                        s["def"] = sd
                        used.add(sd.code)
        columns: list[Column] = []
        subjects_out = []
        for g, s in zip(groups, subj_info, strict=True):
            sd = s["def"]
            if sd is None:
                for w in g:
                    columns.append(Column("ignore", w.x0, w.x1, label=f"? {w.text}"))
                continue
            qc = s["qc"] or sd.question_count
            subjects_out.append({"code": sd.code, "name": sd.name, "question_count": qc, "label": s["label"], "x0": round(s["x0"], 1), "x1": round(s["x1"], 1)})
            for w in g:
                columns.append(Column("measure", w.x0, w.x1, label=f"{sd.name} {w.text}", subject=sd.code, measure=w.text.strip().upper()))

        # Ders blokları dışındaki başlık kelimeleri -> sütunlar
        outside = [w for w in header_words if not any(sx0 <= w.xc <= sx1 for sx0, sx1 in spans)]
        # Ölçü satırındaki harf olmayan kelimeler (ör. 'TOP.NET' aynı satırdaysa)
        outside += [w for w in mline.words if w.text.strip().upper() not in MEASURE_LETTERS]
        clusters: list[list[Word]] = []
        for w in sorted(outside, key=lambda w: w.x0):
            placed = False
            for c in clusters:
                cx0, cx1 = min(x.x0 for x in c), max(x.x1 for x in c)
                same_line = [x for x in c if abs(x.yc - w.yc) < 2]
                if same_line:
                    # Aynı satırda bitişik kelimeler ('Adı Soyadı', 'LGS Puanı') aynı başlık
                    if w.x0 - max(x.x1 for x in same_line) < 3.5:
                        c.append(w)
                        placed = True
                        break
                elif w.x0 <= cx1 + 2 and w.x1 >= cx0 - 2:
                    c.append(w)  # üst üste duran başlık ('Toplam' / 'Net')
                    placed = True
                    break
            if not placed:
                clusters.append([w])
        title_like = []
        for c in clusters:
            label = " ".join(w.text for w in sorted(c, key=lambda w: (round(w.y0), w.x0)))
            role = self._role_for(label)
            title_like.append(Column(role, min(w.x0 for w in c), max(w.x1 for w in c), label=label))
        # Sınav adı gibi geniş başlıklar (çok uzun ve sütun rolü olmayan) atılır
        for c in title_like:
            if c.role == "unknown" and (c.x1 - c.x0) > 150:
                continue
            columns.append(c)
        columns.sort(key=lambda c: c.x0)
        if not any(c.role == "name" for c in columns):
            # İsim başlığı yoksa en soldaki alan isimdir
            first_measure = min(c.x0 for c in columns if c.role == "measure")
            columns.append(Column("name", 0, min(first_measure, min((c.x0 for c in columns if c.role != "measure"), default=first_measure)) - 1, label="(isim)"))
            columns.sort(key=lambda c: c.x0)
        return Layout(columns=columns, header_bottom=m_bottom, subjects=subjects_out, subject_from_header=from_header)

    @staticmethod
    def _role_for(label: str) -> str:
        n = _norm(label)
        toks = set(n.split())
        for role, keys in ROLE_KEYWORDS:
            for k in keys:
                if " " in k:
                    if k in n:
                        return role
                elif k in toks or n.replace(" ", "") == k:
                    return role
        if "NET" in toks:
            return "total_net"
        return "unknown"

    # ---------------- veri satırları ----------------
    @staticmethod
    def _is_avg(text: str) -> bool:
        n = _norm(text)
        return any(n.startswith(p) for p in AVERAGE_PREFIXES)

    def _classify_line(self, line: Line, layout: Layout) -> str:
        text = line.text.strip()
        if self._is_avg(text):
            return "average"
        n = _norm(text)
        nums = [w for w in line.words if is_number(w.text)]
        alpha = [w for w in line.words if not is_number(w.text) and re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]", w.text)]
        if len(line.words) <= 5 and PAGE_NO_RE.match(n or "-"):
            return "noise"
        if len(nums) >= 6 and alpha:
            return "row"
        if len(nums) >= 10 and not alpha:
            return "row"  # isimsiz satır -> hata olarak gösterilir
        name_col = next((c for c in layout.columns if c.role == "name"), None)
        if alpha and not nums and name_col is not None:
            first_other = min((c.x0 for c in layout.columns if c.role != "name"), default=10_000)
            if all(w.x1 <= first_other + 2 for w in line.words) and len(line.words) <= 3:
                return "name_continuation"
        return "noise"

    def _learn_anchors(self, lines: list[Line], layout: Layout) -> dict:
        """Veri satırlarındaki sayıların sayfa genelindeki hizalarını öğrenir ve sütunlara bağlar."""
        data = [l for l in lines if sum(1 for w in l.words if is_number(w.text)) >= 6 and not self._is_avg(l.text)]
        tokens = [w for l in data for w in l.words if is_number(w.text)]
        num_cols = [c for c in layout.columns if c.role not in ("name",)]
        if not tokens or not num_cols:
            return {"mode": "center", "clusters": []}
        best = None
        for mode in ("x1", "x0", "xc"):
            vals = sorted(getattr(w, mode) for w in tokens)
            clusters: list[list[float]] = []
            for v in vals:
                if clusters and v - clusters[-1][-1] <= 2.5:
                    clusters[-1].append(v)
                else:
                    clusters.append([v])
            big = [c for c in clusters if len(c) >= max(2, len(data) * 0.15)]
            covered = sum(len(c) for c in big) / len(tokens)
            score = (covered, -len(clusters))
            if best is None or score > best[0]:
                best = (score, mode, big)
        _, mode, clusters = best
        anchors = []
        for c in clusters:
            pos = sum(c) / len(c)
            # Kümeyi temsil eden token merkezleri
            members = [w for w in tokens if abs(getattr(w, mode) - pos) <= 2.5]
            xc = sum(w.xc for w in members) / len(members)
            col = min(num_cols, key=lambda col: self._dist(col, xc))
            anchors.append({"pos": pos, "xc": xc, "col": col, "dist": self._dist(col, xc)})
        # Aynı sütuna bağlanan birden çok küme varsa en yakını kalır
        by_col: dict[int, dict] = {}
        for a in anchors:
            k = id(a["col"])
            if k not in by_col or a["dist"] < by_col[k]["dist"]:
                by_col[k] = a
        return {"mode": mode, "clusters": sorted(by_col.values(), key=lambda a: a["pos"])}

    @staticmethod
    def _dist(col: Column, x: float) -> float:
        if col.x0 - 1 <= x <= col.x1 + 1:
            return 0.0
        return min(abs(x - col.x0), abs(x - col.x1))

    def _assign(self, line: Line, layout: Layout, anchors: dict) -> tuple[list[Word], dict[int, list[Word]]]:
        mode = anchors["mode"]
        clusters = anchors["clusters"]
        name_words: list[Word] = []
        assigned: dict[int, list[Word]] = {}
        first_num_xc = min((a["xc"] for a in clusters), default=10_000)
        group_cols = [c for c in layout.columns if c.role == "group"]
        seen_value = False
        for w in line.words:
            # Uzun (üç kelimeli) isimler ilk ders sütununun başlığının altına taşabilir. Satırda henüz hiç sayı
            # okunmadıysa, isme bitişik sayı olmayan kelime ismin devamıdır; ders hücresine atanmaz.
            if (not seen_value and name_words and not is_number(w.text)
                    and w.x0 - name_words[-1].x1 <= 12 and not any(c.role == "group" for c in group_cols if self._dist(c, w.xc) <= 2)):
                name_words.append(w)
                continue
            if is_number(w.text) and clusters:
                v = getattr(w, mode)
                a = min(clusters, key=lambda a: abs(a["pos"] - v))
                if abs(a["pos"] - v) <= 6:
                    assigned.setdefault(id(a["col"]), []).append(w)
                    if a["col"].role not in ("student_no", "group"):
                        seen_value = True
                    continue
            gcol = min(group_cols, key=lambda c: self._dist(c, w.xc)) if group_cols else None
            if gcol is not None and self._dist(gcol, w.xc) <= 10 and (not name_words or w.x0 - name_words[-1].x1 > 6):
                assigned.setdefault(id(gcol), []).append(w)
                continue
            if w.xc < first_num_xc - 4 and not is_number(w.text):
                name_words.append(w)
                continue
            col = min(layout.columns, key=lambda c: self._dist(c, w.xc))
            if col.role == "name":
                name_words.append(w)
            else:
                assigned.setdefault(id(col), []).append(w)
                if col.role != "student_no":
                    seen_value = True
        return name_words, assigned

    def _parse_row(self, line: Line, layout: Layout, anchors: dict, ctx: ParseContext, decimal_counts: bool = False) -> ParsedRow:
        name_words, assigned = self._assign(line, layout, anchors)
        col_by_id = {id(c): c for c in layout.columns}
        issues: list[dict] = []
        values: dict = {}
        subjects: dict[str, ParsedSubject] = {}
        qmap = {s["code"]: s["question_count"] for s in layout.subjects}
        for sd in ctx.subjects:
            subjects[sd.code] = ParsedSubject(code=sd.code, question_count=qmap.get(sd.code, sd.question_count))
        for cid, ws in assigned.items():
            col = col_by_id[cid]
            txt = " ".join(w.text for w in ws)
            if len(ws) > 1 and col.role in ("measure", "total_net", "score"):
                issues.append({"level": "error", "code": "cell_conflict", "message": f"'{col.label}' sütununda birden çok değer okundu: {txt}", "field": col.subject or col.role})
            if col.role == "measure" and col.subject in subjects:
                s = subjects[col.subject]
                tok = ws[0].text
                conv = parse_decimal if decimal_counts else parse_int
                if col.measure == "D":
                    s.correct = conv(tok)
                elif col.measure == "Y":
                    s.wrong = conv(tok)
                elif col.measure == "N":
                    s.net = parse_decimal(tok)
                elif col.measure == "P":
                    s.percent = parse_decimal(tok)
            elif col.role in ("total_net", "score"):
                values[col.role] = parse_decimal(ws[0].text)
            elif col.role in ("student_no", "group"):
                values[col.role] = txt
            elif col.role == "unknown":
                values.setdefault("extra", []).append({"label": col.label, "value": txt})
        if any(w.merged for w in line.words):
            issues.append({"level": "info", "code": "merged_values", "message": "PDF'de bitişik basılmış değerler ayrıştırıldı; lütfen kontrol edin.", "field": None})
        name = " ".join(w.text for w in name_words).strip() or None
        return ParsedRow(
            page=line.page,
            line_no=line.index,
            bbox=line.bbox,
            raw_text=line.text,
            name=name,
            student_no=values.get("student_no"),
            group_label=values.get("group"),
            total_net=values.get("total_net"),
            score=values.get("score"),
            subjects=subjects,
            issues=issues,
        )

    def _parse_average(self, line: Line, layout: Layout, anchors: dict, ctx: ParseContext) -> dict:
        row = self._parse_row(line, layout, anchors, ctx, decimal_counts=True)
        out: dict = {"page": line.page, "raw_text": line.text, "total_net": str(row.total_net) if row.total_net is not None else None,
                     "score": str(row.score) if row.score is not None else None, "subjects": {}}
        for code, s in row.subjects.items():
            out["subjects"][code] = {k: (str(v) if isinstance(v, Decimal) else v) for k, v in
                                     {"correct": s.correct, "wrong": s.wrong, "net": s.net, "percent": s.percent}.items()}
        return out
