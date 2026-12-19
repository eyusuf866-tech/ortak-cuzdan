"""Erken uyarı motoru. Kurallar yalnızca akademik verilere dayanır; psikolojik teşhis veya kesin yargı üretmez."""
from __future__ import annotations

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Alert, Exam, ExamParticipant, ExamResult, ExamType, Student
from app.services import analytics
from app.services.settings_service import get_setting

LEVEL_ORDER = {"red": 0, "orange": 1, "yellow": 2, "green": 3}
LEVEL_LABEL = {"red": "Öncelikli inceleme", "orange": "Yakından takip", "yellow": "İzleme", "green": "Olumlu gelişim"}


def _strict_decrease(xs: list[float]) -> bool:
    return len(xs) >= 2 and all(b < a for a, b in zip(xs, xs[1:], strict=False))


def _strict_increase(xs: list[float]) -> bool:
    return len(xs) >= 2 and all(b > a for a, b in zip(xs, xs[1:], strict=False))


def evaluate_student(db: Session, student: Student, exam_type: ExamType, th: dict) -> list[dict]:
    series = analytics.student_series(db, student.id, exam_type.id)
    if not series:
        return []
    m = analytics.student_metrics(db, student, exam_type.id, series=series)
    nets = [s["net"] for s in series if s["net"] is not None]
    last = series[-1]
    out: list[dict] = []

    def add(rule, level, title, reason, action, data=None, extra=""):
        out.append({"rule_code": rule, "level": level, "title": title, "reason": reason, "suggested_action": action,
                    "data": data or {}, "exam_id": last["exam_id"], "fp_extra": extra})

    k = int(th["consecutive_decline_exams"])
    if len(nets) >= k and _strict_decrease(nets[-k:]):
        zs = [s["z"] for s in series[-k:]]
        rel_also = all(z is not None for z in zs) and _strict_decrease(zs)
        add("consecutive_decline", "red" if rel_also or None in zs else "orange", f"Son {k} sınavda sürekli net düşüşü",
            f"Netler: {' → '.join(f'{x:.2f}' for x in nets[-k:])}." + ("" if rel_also or None in zs else " Kurum ortalamasına göre konum ise aynı ölçüde düşmedi; sınav zorluğu etkili olabilir."),
            "Danışman öğretmenle akademik görüşme planlayın; ders bazında hangi alanlarda düşüş olduğunu birlikte inceleyin.",
            {"nets": nets[-k:], "z": zs})
    ch = m["change_last"]
    if ch is not None and ch <= -float(th["significant_drop_net"]):
        zc = m["z_change_last"]
        if zc is not None and zc > 0:
            add("raw_drop_relative_gain", "yellow", "Ham net düştü, göreli konum korundu",
                f"Son sınavda net {ch:.2f} değişti ancak kurum ortalamasına göre konum {zc:+.2f} standart sapma iyileşti. Sınav daha zor olabilir.",
                "Ham düşüşe tek başına odaklanmayın; ders bazındaki değişimlere bakın.", {"change": ch, "z_change": zc})
        else:
            add("significant_drop", "orange", "Son sınavda belirgin performans kaybı",
                f"Son sınavda toplam net {ch:.2f} değişti" + (f"; kurum içi konum {zc:+.2f} standart sapma değişti." if zc is not None else "."),
                "Öğrenciyle son sınavı birlikte değerlendirin; hangi derslerde kayıp olduğunu belirleyin.", {"change": ch, "z_change": zc})
    sk = int(th["stagnation_exams"])
    if len(nets) >= sk:
        window = nets[-sk:]
        if max(window[1:]) - window[0] < float(th["stagnation_min_gain"]) and (analytics.slope(window) or 0) <= 0.25:
            add("stagnation", "yellow", f"Son {sk} sınavda gelişim yok", f"Son {sk} sınavda en yüksek artış {max(window[1:]) - window[0]:.2f} net.",
                "Çalışma planını gözden geçirin; hedefli konu tekrarı ve soru çözümü önerin.", {"nets": window})
    sdk = int(th["subject_decline_exams"])
    if len(series) >= sdk:
        codes = set(series[-1]["subjects"])
        for code in codes:
            vals = [s["subjects"].get(code, {}).get("net") for s in series[-sdk:]]
            if None not in vals and _strict_decrease(vals):
                name = series[-1]["subjects"][code]["name"]
                add("subject_decline", "yellow", f"{name} dersinde sürekli gerileme", f"{name} netleri: {' → '.join(f'{v:.2f}' for v in vals)}.",
                    f"{name} branş öğretmeniyle görüşülerek konu eksikleri belirlenebilir.", {"subject": code, "nets": vals}, extra=code)
    br = m["blank_ratio"]
    if br is not None and br >= float(th["high_blank_ratio"]):
        add("high_blank", "yellow", "Yüksek boş bırakma oranı", f"Son sınavda soruların %{br * 100:.0f}'i boş bırakılmış.",
            "Süre yönetimi ve konu eksikliği açısından değerlendirin.", {"blank_ratio": br})
    wr = m["wrong_ratio"]
    if wr is not None and wr >= float(th["high_wrong_ratio"]):
        add("high_wrong", "yellow", "Yüksek yanlış oranı", f"Cevaplanan soruların %{wr * 100:.0f}'i yanlış.",
            "Emin olunmayan soruları işaretleme stratejisini ve konu eksiklerini konuşun.", {"wrong_ratio": wr})
    vol = m["volatility_last5"]
    if vol is not None and len(nets) >= 4 and vol >= float(th["volatility_std"]):
        add("volatile", "yellow", "Dalgalı sınav performansı", f"Son sınavlarda net standart sapması {vol:.2f}.",
            "Sınav koşulları ve hazırlık düzenindeki farkları birlikte değerlendirin.", {"std": vol})
    gk = int(th["goal_gap_exams"])
    tgt = m["goal"]["target_net"]
    if tgt is not None and len(nets) >= gk:
        gaps = [tgt - x for x in nets[-gk:]]
        if _strict_increase(gaps) and gaps[-1] > 0:
            add("goal_gap", "orange", "Hedef netten uzaklaşma", f"Hedefe kalan net: {' → '.join(f'{g:.2f}' for g in gaps)}.",
                "Hedefi ve ara hedefleri öğrenciyle yeniden değerlendirin.", {"gaps": gaps, "target": tgt})
    z = m["last_z"]
    if z is not None and z <= float(th["below_average_z"]):
        add("below_average", "orange", "Kurum ortalamasının belirgin altında", f"Son sınavda kurum ortalamasından {m['diff_from_mean']:.2f} net uzakta (z = {z:.2f}).",
            "Destek çalışması veya etüt programı değerlendirilebilir.", {"z": z, "diff": m["diff_from_mean"]})
    zc = m["z_change_last"]
    if (ch is not None and ch >= float(th["outstanding_gain_net"])) or (zc is not None and zc >= float(th["outstanding_gain_z"])):
        add("outstanding_gain", "green", "Olağanüstü gelişim", f"Son sınavda net değişimi {ch:+.2f}" + (f", göreli konum {zc:+.2f} sd." if zc is not None else "."),
            "Gelişimi öğrenci ve veliyle paylaşın; çalışma düzenini sürdürmesini destekleyin.", {"change": ch, "z_change": zc})
    ik = int(th["steady_improvement_exams"])
    if len(nets) >= ik and _strict_increase(nets[-ik:]):
        add("steady_improvement", "green", "Düzenli gelişim", f"Son {ik} sınavda netler sürekli arttı: {' → '.join(f'{x:.2f}' for x in nets[-ik:])}.",
            "Olumlu geri bildirim verin.", {"nets": nets[-ik:]})
    # Katılmama: yalnızca beklenen katılımcı listesi olan sınavlar
    ak = int(th["absence_consecutive"])
    rows = db.execute(select(ExamParticipant.status, Exam.id).join(Exam, Exam.id == ExamParticipant.exam_id).where(
        ExamParticipant.student_id == student.id, Exam.exam_type_id == exam_type.id, Exam.has_expected_list.is_(True), Exam.deleted_at.is_(None))
        .order_by(Exam.exam_date.desc()).limit(ak)).all()
    if len(rows) >= ak and all(s == "absent" for s, _ in rows):
        out.append({"rule_code": "absence", "level": "orange", "title": f"Üst üste {ak} sınava katılmadı",
                    "reason": f"Katılması beklenen son {ak} sınava katılım kaydı yok.", "suggested_action": "Veliyle iletişime geçerek durumu öğrenin.",
                    "data": {"exams": [e for _, e in rows]}, "exam_id": rows[0][1], "fp_extra": ""})
    return out


def run_for_students(db: Session, student_ids: list[str] | None = None) -> dict:
    th = get_setting(db, "alert_thresholds")
    q = select(Student).where(Student.deleted_at.is_(None))
    if student_ids is not None:
        q = q.where(Student.id.in_(student_ids))
    students = db.execute(q).scalars().all()
    types = db.execute(select(ExamType)).scalars().all()
    created = 0
    deactivated = 0
    for s in students:
        type_ids = set(db.execute(select(Exam.exam_type_id).join(ExamResult, ExamResult.exam_id == Exam.id).where(ExamResult.student_id == s.id)).scalars())
        for et in types:
            if et.id not in type_ids:
                continue
            found = evaluate_student(db, s, et, th)
            fps = set()
            for a in found:
                fp = f"{a['rule_code']}:{s.id}:{et.id}:{a['exam_id']}:{a['fp_extra']}"
                fps.add(fp)
                existing = db.execute(select(Alert).where(Alert.fingerprint == fp)).scalar_one_or_none()
                if existing:
                    existing.is_active = True
                    continue
                db.add(Alert(student_id=s.id, exam_type_id=et.id, rule_code=a["rule_code"], level=a["level"], title=a["title"], reason=a["reason"],
                             data=a["data"], suggested_action=a["suggested_action"], responsible_id=s.advisor_id, exam_id=a["exam_id"], fingerprint=fp))
                created += 1
            res = db.execute(update(Alert).where(Alert.student_id == s.id, Alert.exam_type_id == et.id, Alert.is_active.is_(True),
                                                 Alert.fingerprint.not_in(fps or {"-"})).values(is_active=False))
            deactivated += res.rowcount or 0
    db.commit()
    return {"created": created, "deactivated": deactivated, "students": len(students)}
