"""Tamamen SENTETİK, Crystal Reports benzeri LGS sonuç listesi üretir.

Gerçek öğrenci verisi içermez. Parser'ın uçtan uca testleri ve ikinci/üçüncü sınav
karşılaştırma senaryoları için kullanılır. Üretilen her değer 'truth' olarak da döner.
"""
from __future__ import annotations

import random
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

FONT_DIR = Path(__file__).resolve().parents[2] / "app" / "assets" / "fonts"
pdfmetrics.registerFont(TTFont("DV", str(FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DVB", str(FONT_DIR / "DejaVuSans-Bold.ttf")))

SUBJECTS = [
    ("turkce", "TÜRKÇE", 20),
    ("matematik", "MATEMATİK", 20),
    ("din", "DİN KÜLTÜRÜ", 10),
    ("fen", "FEN BİLİMLERİ", 20),
    ("inkilap", "T.C. İNKILAP TARİHİ", 10),
    ("ingilizce", "YABANCI DİL", 10),
]
FIRST = ["MEHMET ALİ", "AYŞE", "FATMA NUR", "MUSTAFA", "ZEYNEP", "EMİR", "ELİF", "YUSUF", "İREM", "ÖMER FARUK", "ŞEVVAL",
         "ÇAĞAN", "GÜLŞEN", "ÜMİT", "BERAT", "ECRİN", "IŞIL", "HİRA", "KAAN", "DEFNE", "ALİ RIZA", "MERVE", "ASYA", "EYLÜL"]
LAST = ["YILMAZ", "KAYA", "DEMİR", "ÇELİK", "ŞAHİN", "YILDIZ", "ÖZTÜRK", "AYDIN", "ÖZDEMİR", "ARSLAN", "DOĞAN", "KILIÇ",
        "ÇİFTÇİ", "GÜNEŞ", "ERDOĞAN", "KOÇ", "KURT", "ÖZKAN", "ŞİMŞEK", "POLAT"]

Q2 = Decimal("0.01")
Q4 = Decimal("0.0001")


def r2(d: Decimal) -> Decimal:
    return d.quantize(Q2, ROUND_HALF_UP)


def fmt(d) -> str:
    return str(d).replace(".", ",")


def make_students(n: int = 86, seed: int = 7, real_numbers: int = 6, ability_shift: float = 0.0, names: list[str] | None = None) -> list[dict]:
    rnd = random.Random(seed)
    students = []
    used = set()
    for i in range(n):
        if names and i < len(names):
            name = names[i]
        else:
            while True:
                name = f"{rnd.choice(FIRST)} {rnd.choice(LAST)}"
                if name not in used:
                    break
        used.add(name)
        ability = min(0.98, max(0.02, rnd.betavariate(2, 2.6) + ability_shift + rnd.uniform(-0.05, 0.05)))
        subs = {}
        total_unrounded = Decimal(0)
        for code, _, q in SUBJECTS:
            c = max(0, min(q, round(rnd.gauss(ability * q, q * 0.12))))
            w = max(0, min(q - c, round(rnd.uniform(0, (q - c) * 0.7))))
            net = Decimal(c) - Decimal(w) / 3
            if net < 0:
                net = Decimal(0)
            total_unrounded += net
            subs[code] = {"q": q, "correct": c, "wrong": w, "net": r2(net), "percent": r2(net / q * 100)}
        total = r2(total_unrounded)
        score = (Decimal(100) + total * Decimal("4.6") + Decimal(rnd.randint(0, 9999)) / 10000).quantize(Q4)
        score = min(score, Decimal("500.0000"))
        no = f"{rnd.randint(100000, 999999)}" if i < real_numbers else "000000"
        students.append({"name": name, "no": no, "group": "8-A" if i % 2 == 0 else "8-B", "total": total, "score": score, "subjects": subs})
    return students


def build_pdf(path: Path, students: list[dict], per_page: int = 27, title: str = "SENTETİK KURUM - STRATEJİ LGS DENEMESİ",
              missing_cells: set[tuple[int, str]] | None = None, wrap_names: set[int] | None = None) -> Path:
    missing_cells = missing_cells or set()
    wrap_names = wrap_names or set()
    W, H = landscape(A4)
    c = canvas.Canvas(str(path), pagesize=(W, H))
    c.setCreator("Crystal Reports")
    c.setProducer("Crystal Reports (sentetik test)")
    x_name, x_no_r, x_group = 20, 160, 166
    block_x0, col_w, gap = 205, 22, 4
    x_total_r, x_score_r = 785, 830
    pages = [students[i:i + per_page] for i in range(0, len(students), per_page)]
    for pno, chunk in enumerate(pages, start=1):
        y = H - 30
        c.setFont("DVB", 10)
        c.drawString(20, y, title)
        c.setFont("DV", 7)
        c.drawRightString(W - 20, y, "19.12.2026")
        y -= 22
        c.setFont("DVB", 6.5)
        c.drawString(x_name, y - 9, "Adı Soyadı")
        c.drawRightString(x_no_r, y - 9, "Öğr.No")
        c.drawString(x_group, y - 9, "Grup")
        for k, (_, label, _) in enumerate(SUBJECTS):
            bx = block_x0 + k * (4 * col_w + gap)
            c.drawCentredString(bx + 2 * col_w, y, label)
            for m, letter in enumerate("DYNP"):
                c.drawCentredString(bx + m * col_w + col_w / 2, y - 9, letter)
        c.drawCentredString(x_total_r - 12, y, "Toplam")
        c.drawCentredString(x_total_r - 12, y - 9, "Net")
        c.drawCentredString(x_score_r - 18, y, "LGS")
        c.drawCentredString(x_score_r - 18, y - 9, "Puanı")
        y -= 22
        c.setFont("DV", 6.5)
        for idx, s in enumerate(chunk):
            gi = (pno - 1) * per_page + idx
            name = s["name"]
            if gi in wrap_names and " " in name:
                first, rest = name.split(" ", 1)
                c.drawString(x_name, y, first)
                c.drawString(x_name, y - 7, rest)
            else:
                c.drawString(x_name, y, name)
            c.drawRightString(x_no_r, y, s["no"])
            c.drawString(x_group, y, s["group"])
            for k, (code, _, _) in enumerate(SUBJECTS):
                bx = block_x0 + k * (4 * col_w + gap)
                sd = s["subjects"][code]
                vals = [str(sd["correct"]), str(sd["wrong"]), fmt(sd["net"]), fmt(sd["percent"])]
                for m, v in enumerate(vals):
                    if (gi, f"{code}.{'DYNP'[m]}") in missing_cells:
                        continue
                    c.drawRightString(bx + (m + 1) * col_w - 2, y, v)
            if (gi, "total") not in missing_cells:
                c.drawRightString(x_total_r, y, fmt(s["total"]))
            c.drawRightString(x_score_r, y, fmt(s["score"]))
            y -= 16 if gi in wrap_names else 13
        if pno == len(pages):
            y -= 4
            c.setFont("DVB", 6.5)
            c.drawString(x_name, y, "ORTALAMALAR")
            n = len(students)
            for k, (code, _, _) in enumerate(SUBJECTS):
                bx = block_x0 + k * (4 * col_w + gap)
                avg = lambda key: r2(sum(Decimal(st["subjects"][code][key]) for st in students) / n)
                for m, key in enumerate(["correct", "wrong", "net", "percent"]):
                    c.drawRightString(bx + (m + 1) * col_w - 2, y, fmt(avg(key)))
            c.drawRightString(x_total_r, y, fmt(r2(sum(s["total"] for s in students) / n)))
            c.drawRightString(x_score_r, y, fmt(r2(sum(s["score"] for s in students) / n)))
        c.setFont("DV", 7)
        c.drawCentredString(W / 2, 18, f"Sayfa {pno} / {len(pages)}")
        c.showPage()
    c.save()
    return path


if __name__ == "__main__":
    import sys

    out = Path(sys.argv[1] if len(sys.argv) > 1 else "sentetik_lgs.pdf")
    build_pdf(out, make_students())
    print(out)
