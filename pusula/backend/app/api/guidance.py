"""Toplu danışmanlık arama dönemleri ve öğretmen bazlı takip."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.common import student_brief
from app.api.students import MEETING_STATUSES, meeting_json
from app.core.db import get_db
from app.core.deps import require, student_scope
from app.models import MeetingPeriod, ParentMeeting, Student, StudentEnrollment, User
from app.services import audit

router = APIRouter(prefix="/guidance", tags=["guidance"])


class PeriodIn(BaseModel):
    name: str
    start_date: date
    end_date: date
    academic_year_id: int | None = None
    center_id: int | None = None
    group_id: int | None = None
    description: str | None = None


def period_json(p: MeetingPeriod) -> dict:
    return {"id": p.id, "name": p.name, "start_date": p.start_date.isoformat(), "end_date": p.end_date.isoformat(), "academic_year_id": p.academic_year_id,
            "center_id": p.center_id, "group_id": p.group_id, "description": p.description}


@router.get("/periods")
def periods(user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    return [period_json(p) for p in db.execute(select(MeetingPeriod).order_by(MeetingPeriod.start_date.desc())).scalars()]


@router.post("/periods")
def create_period(body: PeriodIn, request: Request, user: User = Depends(require("meetings.manage")), db: Session = Depends(get_db)):
    if body.end_date < body.start_date:
        raise HTTPException(400, "Bitiş tarihi başlangıçtan önce olamaz.")
    p = MeetingPeriod(**body.model_dump())
    db.add(p)
    db.flush()
    audit.log(db, user.id, "create", "meeting_period", p.id, after=body.model_dump(), request=request)
    db.commit()
    return period_json(p)


@router.put("/periods/{pid}")
def update_period(pid: int, body: PeriodIn, user: User = Depends(require("meetings.manage")), db: Session = Depends(get_db)):
    p = db.get(MeetingPeriod, pid)
    if not p:
        raise HTTPException(404, "Dönem bulunamadı.")
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    db.commit()
    return period_json(p)


@router.get("/periods/{pid}/progress")
def progress(pid: int, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    p = db.get(MeetingPeriod, pid)
    if not p:
        raise HTTPException(404, "Dönem bulunamadı.")
    q = select(Student).where(Student.deleted_at.is_(None), Student.is_active.is_(True), student_scope(db, user))
    conds = []
    if p.academic_year_id:
        conds.append(StudentEnrollment.academic_year_id == p.academic_year_id)
    if p.center_id:
        conds.append(StudentEnrollment.center_id == p.center_id)
    if p.group_id:
        conds.append(StudentEnrollment.group_id == p.group_id)
    if conds:
        q = q.where(Student.id.in_(select(StudentEnrollment.student_id).where(*conds)))
    students = db.execute(q.order_by(Student.full_name)).scalars().all()
    ids = {s.id for s in students}
    meetings = db.execute(select(ParentMeeting).where(ParentMeeting.student_id.in_(ids or {"-"}), ParentMeeting.meeting_date >= p.start_date,
                                                      ParentMeeting.meeting_date <= p.end_date)).scalars().all()
    by_student: dict[str, list] = {}
    for m in meetings:
        by_student.setdefault(m.student_id, []).append(m)
    teachers: dict[str, dict] = {}
    for m in meetings:
        key = m.teacher_id or "-"
        t = teachers.setdefault(key, {"teacher_id": m.teacher_id, "teacher": m.teacher.full_name if m.teacher else "—", "total": 0, "reached": 0, "unreachable": 0, "students": set()})
        t["total"] += 1
        t["reached"] += m.status in ("gorusuldu", "tamamlandi", "takip_gerekiyor")
        t["unreachable"] += m.status == "ulasilamadi"
        t["students"].add(m.student_id)
    rows = []
    for s in students:
        ms = sorted(by_student.get(s.id, []), key=lambda m: m.meeting_date)
        last = ms[-1] if ms else None
        rows.append({**student_brief(s), "meeting_count": len(ms), "last_status": last.status if last else None,
                     "last_status_label": MEETING_STATUSES.get(last.status) if last else "Görüşülmedi", "done": any(m.status in ("gorusuldu", "tamamlandi", "takip_gerekiyor") for m in ms)})
    done = sum(1 for r in rows if r["done"])
    return {"period": period_json(p), "total_students": len(rows), "done": done, "missing": len(rows) - done,
            "teachers": [{**{k: v for k, v in t.items() if k != "students"}, "unique_students": len(t["students"])} for t in teachers.values()],
            "students": rows}


@router.get("/meetings")
def all_meetings(date_from: date | None = None, date_to: date | None = None, status: str | None = None, mine: bool = False,
                 user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    q = select(ParentMeeting, Student).join(Student, Student.id == ParentMeeting.student_id).where(student_scope(db, user), Student.deleted_at.is_(None))
    if date_from:
        q = q.where(ParentMeeting.meeting_date >= date_from)
    if date_to:
        q = q.where(ParentMeeting.meeting_date <= date_to)
    if status:
        q = q.where(ParentMeeting.status == status)
    if mine:
        q = q.where(ParentMeeting.teacher_id == user.id)
    rows = db.execute(q.order_by(ParentMeeting.meeting_date.desc()).limit(500)).all()
    upcoming = db.execute(select(ParentMeeting, Student).join(Student, Student.id == ParentMeeting.student_id).where(
        student_scope(db, user), ParentMeeting.follow_up_date.is_not(None), ParentMeeting.follow_up_date >= date.today(),
        ParentMeeting.status.in_(["tekrar_aranacak", "takip_gerekiyor", "planlandi"])).order_by(ParentMeeting.follow_up_date).limit(50)).all()
    return {"meetings": [{**meeting_json(m), "student": student_brief(s)} for m, s in rows],
            "follow_ups": [{**meeting_json(m), "student": student_brief(s)} for m, s in upcoming], "statuses": MEETING_STATUSES}
