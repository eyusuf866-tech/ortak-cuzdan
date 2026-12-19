"""Satır doğrulama. PDF'deki değerler ASLA sessizce değiştirilmez: hesaplanan değerler ayrı tutulur,
farklar kullanıcıya bildirilir."""
from __future__ import annotations

import re
from decimal import ROUND_HALF_UP, Decimal

from app.parsers.base_parser import ParseContext, ParsedRow

NET_TOL = Decimal("0.011")
PCT_TOL = Decimal("0.11")
TOTAL_TOL = Decimal("0.05")

Q3 = Decimal("0.001")
Q2 = Decimal("0.01")


def calc_net(correct: int, wrong: int, divisor: int) -> Decimal:
    if divisor <= 0:
        return Decimal(correct)
    return (Decimal(correct) - Decimal(wrong) / Decimal(divisor)).quantize(Q3, ROUND_HALF_UP)


_DEC = re.compile(r"(?<=\d)\.(?=\d)")


def issue(level: str, code: str, message: str, field: str | None = None) -> dict:
    # Kullanıcıya gösterilen mesajda ondalık ayırıcı Türkçe (virgül); değerlerin kendisi değişmez
    return {"level": level, "code": code, "message": _DEC.sub(",", message), "field": field}


def is_placeholder_no(no: str | None) -> bool:
    return not no or set(no.strip()) <= {"0"}


def validate_row(row: ParsedRow, ctx: ParseContext) -> dict:
    """Satırı doğrular, row.issues'a ekler ve hesaplanan değerleri döner."""
    issues = row.issues
    computed: dict = {"subjects": {}}
    if not row.name or len(row.name.replace(" ", "")) < 3:
        issues.append(issue("error", "missing_name", "Öğrenci adı okunamadı.", "name"))
    elif len(row.name.split()) < 2:
        issues.append(issue("warning", "single_word_name", "İsim tek kelimeden oluşuyor; soyadı eksik olabilir.", "name"))
    if is_placeholder_no(row.student_no):
        issues.append(issue("info", "placeholder_no", "Öğrenci numarası yok veya geçersiz (ör. 000000); eşleştirmede kullanılmayacak.", "student_no"))

    total_calc = Decimal("0")
    total_complete = True
    for sd in ctx.subjects:
        s = row.subjects.get(sd.code)
        c: dict = {}
        computed["subjects"][sd.code] = c
        if s is None or s.correct is None or s.wrong is None:
            issues.append(issue("error", "missing_subject", f"{sd.name}: doğru/yanlış değeri okunamadı.", f"{sd.code}.correct"))
            total_complete = False
            if s is not None and s.net is not None:
                total_calc += s.net
            continue
        q = s.question_count
        if s.correct < 0 or s.wrong < 0 or s.correct + s.wrong > q:
            issues.append(issue("error", "dy_exceeds", f"{sd.name}: doğru ({s.correct}) + yanlış ({s.wrong}) soru sayısını ({q}) aşıyor.", f"{sd.code}.correct"))
        c["blank"] = q - s.correct - s.wrong
        net_c = calc_net(s.correct, s.wrong, ctx.wrong_divisor)
        c["net"] = str(net_c)
        if s.net is None:
            issues.append(issue("warning", "missing_net", f"{sd.name}: net değeri PDF'de bulunamadı; hesaplanan değer gösteriliyor.", f"{sd.code}.net"))
            total_calc += net_c
        else:
            total_calc += s.net
            diff = abs(s.net - net_c)
            if diff > NET_TOL:
                if s.net == 0 and net_c < 0:
                    c["clamped_negative"] = True
                    issues.append(issue("info", "negative_net_clamped", f"{sd.name}: hesaplanan net {net_c} negatif; PDF'de 0 olarak verilmiş (bu sınavın kuralı).", f"{sd.code}.net"))
                else:
                    issues.append(issue("warning", "net_mismatch", f"{sd.name}: PDF neti {s.net}, hesaplanan {net_c} (fark {diff}).", f"{sd.code}.net"))
        base_net = s.net if s.net is not None else net_c
        pct_c = (base_net / Decimal(q) * 100).quantize(Q2, ROUND_HALF_UP) if q else None
        c["percent"] = str(pct_c) if pct_c is not None else None
        if s.percent is not None and pct_c is not None:
            # PDF yüzdesi yuvarlanmamış netten hesaplanmış olabilir; hesaplanan netle de karşılaştır
            alt = (max(net_c, Decimal(0)) / Decimal(q) * 100).quantize(Q2, ROUND_HALF_UP)
            if abs(s.percent - pct_c) > PCT_TOL and abs(s.percent - alt) > PCT_TOL:
                issues.append(issue("warning", "percent_mismatch", f"{sd.name}: PDF yüzdesi %{s.percent}, hesaplanan %{pct_c}.", f"{sd.code}.percent"))
    computed["total_net"] = str(total_calc.quantize(Q3)) if total_complete else None
    if row.total_net is None:
        issues.append(issue("warning", "missing_total", "Toplam net PDF'de bulunamadı.", "total_net"))
    elif total_complete:
        diff = abs(row.total_net - total_calc)
        if diff > TOTAL_TOL:
            issues.append(issue("warning", "total_mismatch", f"PDF toplam neti {row.total_net}, ders netleri toplamı {total_calc.quantize(Q2)} (fark {diff.quantize(Q2)}).", "total_net"))
        elif diff > 0:
            computed["total_rounding_diff"] = str(diff)
    if row.score is None:
        issues.append(issue("warning", "missing_score", "Puan PDF'de bulunamadı.", "score"))
    elif ctx.exam_family == "LGS" and not (Decimal(0) <= row.score <= Decimal(500)):
        issues.append(issue("error", "score_range", f"LGS puanı 0-500 aralığında olmalı; okunan {row.score}.", "score"))
    return computed


def row_status(issues: list[dict]) -> str:
    levels = {i["level"] for i in issues}
    if "error" in levels:
        return "error"
    if "warning" in levels:
        return "warning"
    return "ok"
