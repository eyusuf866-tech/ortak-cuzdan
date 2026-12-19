"""Branş öğretmeni analizi: bir dersin sınıf ortalamaları, zaman içindeki değişimi ve öğrenci listeleri."""
import statistics as stt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.common import default_exam_type
from app.api.exams import visible_student_ids
from app.core.db import get_db
from app.core.deps import accessible_center_ids, allowed_subject_codes, require
from app.models import Exam, SchoolClass, Student, Subject, User
from app.services import analytics

router = APIRouter(prefix="/branch", tags=["branch"])


def branch_analysis(db: Session, exam_type_id: int, subject_code: str, center_id: int | None, academic_year_id: int | None,
                    visible: set[str] | None, allowed_centers: set[int] | None = None) -> dict:
    subj = db.execute(select(Subject).where(Subject.exam_type_id == exam_type_id, Subject.code == subject_code)).scalar_one_or_none()
    if not subj:
        raise HTTPException(404, "Ders bulunamadı.")
    q = select(Exam).where(Exam.exam_type_id == exam_type_id, Exam.deleted_at.is_(None))
    if center_id:
        q = q.where(Exam.center_id == center_id)
    if allowed_centers is not None:
        q = q.where(Exam.center_id.in_(allowed_centers or {-1}))
    if academic_year_id:
        q = q.where(Exam.academic_year_id == academic_year_id)
    exams = db.execute(q.order_by(Exam.exam_date)).scalars().all()
    stats = analytics.load_exam_stats(db, [e.id for e in exams])
    classes = {c.id: c.name for c in db.execute(select(SchoolClass)).scalars()}
    timeline, class_means = [], {}
    per_student: dict[str, list] = {}
    for e in exams:
        s = stats[e.id]
        vals = [(sid, r.subjects.get(subject_code), r.class_id) for sid, r in s.results.items()]
        vals = [(sid, v, c) for sid, v, c in vals if v is not None and (visible is None or sid in visible)]
        if not vals:
            continue
        nets = [v.net for _, v, _ in vals if v.net is not None]
        pcts = [v.percent for _, v, _ in vals if v.percent is not None]
        blanks = [v.blank for _, v, _ in vals if v.blank is not None]
        timeline.append({"exam_id": e.id, "exam_name": e.name, "date": e.exam_date.isoformat(), "n": len(vals), "net": analytics.r2(stt.fmean(nets)) if nets else None,
                         "percent": analytics.r2(stt.fmean(pcts)) if pcts else None, "blank": analytics.r2(stt.fmean(blanks)) if blanks else None})
        cm: dict[str, list] = {}
        for sid, v, c in vals:
            if v.percent is not None:
                cm.setdefault(classes.get(c, "Sınıfsız"), []).append(v.percent)
            per_student.setdefault(sid, []).append(v)
        class_means[e.id] = {k: analytics.r2(stt.fmean(x)) for k, x in cm.items()}
    names = {s.id: s.full_name for s in db.execute(select(Student).where(Student.id.in_(per_student.keys() or {"-"}))).scalars()}
    q_count = subj.default_question_count
    items = []
    for sid, vs in per_student.items():
        if sid not in names:
            continue
        last = vs[-1]
        ch = analytics.r2(vs[-1].net - vs[-2].net) if len(vs) >= 2 and vs[-1].net is not None and vs[-2].net is not None else None
        items.append({"student_id": sid, "full_name": names[sid], "last_net": last.net, "last_percent": last.percent, "change": ch, "blank": last.blank,
                      "exams": len(vs)})
    improvers = sorted([i for i in items if i["change"] is not None and i["change"] > 0], key=lambda i: -i["change"])[:10]
    decliners = sorted([i for i in items if i["change"] is not None and i["change"] < 0], key=lambda i: i["change"])[:10]
    high_blank = sorted([i for i in items if i["blank"] is not None and i["blank"] >= max(2, q_count * 0.35)], key=lambda i: -i["blank"])[:15]
    support = sorted([i for i in items if i["last_percent"] is not None and i["last_percent"] < 30], key=lambda i: i["last_percent"])[:15]
    return {"subject_code": subject_code, "subject_name": subj.name, "timeline": timeline,
            "class_means_last": class_means.get(timeline[-1]["exam_id"], {}) if timeline else {},
            "improvers": improvers, "decliners": decliners, "high_blank": high_blank, "support": support, "students": len(items)}


@router.get("")
def branch(subject_code: str, exam_type_id: int | None = None, center_id: int | None = None, academic_year_id: int | None = None,
           user: User = Depends(require("branch.view")), db: Session = Depends(get_db)):
    allowed = allowed_subject_codes(user)
    if allowed is not None and subject_code not in allowed:
        raise HTTPException(403, "Bu ders için yetkiniz yok.")
    et = default_exam_type(db, exam_type_id)
    return branch_analysis(db, et.id, subject_code, center_id, academic_year_id, visible_student_ids(db, user), accessible_center_ids(db, user))
