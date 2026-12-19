"""Excel dışa/içe aktarma."""
from __future__ import annotations

import io

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

HEADER_FILL = PatternFill("solid", fgColor="1E2A4A")
HEADER_FONT = Font(color="FFFFFF", bold=True)

STUDENT_TEMPLATE = ["Ad Soyad", "Öğrenci No", "Telefon", "Veli Adı", "Veli Telefon", "Merkez", "Grup", "Sınıf", "Alan", "Hedef Net", "Hedef Puan", "Hedef Okul"]


def workbook_bytes(sheets: list[tuple[str, list[str], list[list]]]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    for title, header, rows in sheets:
        ws = wb.create_sheet(title[:31])
        ws.append(header)
        for c in ws[1]:
            c.fill, c.font, c.alignment = HEADER_FILL, HEADER_FONT, Alignment(vertical="center")
        for r in rows:
            ws.append(r)
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
        for i, h in enumerate(header, start=1):
            width = max([len(str(h))] + [len(str(r[i - 1])) for r in rows[:300] if i - 1 < len(r) and r[i - 1] is not None])
            ws.column_dimensions[get_column_letter(i)].width = min(45, width + 3)
            for cell in ws[get_column_letter(i)][1:]:
                if isinstance(cell.value, float):
                    cell.number_format = "0.00"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def student_template() -> bytes:
    return workbook_bytes([("Öğrenciler", STUDENT_TEMPLATE, [["Örnek Öğrenci", "", "", "", "", "Özgecan Aslan Kültür Merkezi", "8. sınıf LGS", "8-A", "", "", "", ""]])])


def read_student_sheet(content: bytes) -> list[dict]:
    wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        return []
    header = [str(h).strip() if h is not None else "" for h in rows[0]]
    idx = {h: i for i, h in enumerate(header)}
    if "Ad Soyad" not in idx:
        raise ValueError("İlk satırda 'Ad Soyad' sütunu bulunmalı. Şablonu kullanın.")
    out = []
    for n, r in enumerate(rows[1:], start=2):
        if not r or all(v in (None, "") for v in r):
            continue
        rec = {h: (str(r[i]).strip() if i < len(r) and r[i] is not None else "") for h, i in idx.items()}
        rec["_row"] = n
        out.append(rec)
    return out
