from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.common import student_brief
from app.api.students import alert_json
from app.core.db import get_db
from app.core.deps import require, student_scope
from app.models import Alert, Student, User
from app.services import alerts as alert_service
from app.services import audit

router = APIRouter(prefix="/alerts", tags=["alerts"])


@router.get("/summary")
def summary(user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    """Üst çubuktaki bildirim simgesi için: incelenmemiş aktif uyarı sayıları."""
    from app.core.deps import user_perms

    if "alerts.manage" not in user_perms(user):
        return {"unreviewed": 0, "by_level": {}, "latest": []}
    q = select(Alert, Student).join(Student, Student.id == Alert.student_id).where(
        Student.deleted_at.is_(None), student_scope(db, user), Alert.is_active.is_(True), Alert.reviewed.is_(False), Alert.level.in_(["red", "orange", "yellow"]))
    rows = db.execute(q.order_by(Alert.created_at.desc())).all()
    by_level: dict[str, int] = {}
    for a, _ in rows:
        by_level[a.level] = by_level.get(a.level, 0) + 1
    rows.sort(key=lambda x: alert_service.LEVEL_ORDER[x[0].level])
    return {"unreviewed": len(rows), "by_level": by_level,
            "latest": [{"id": a.id, "level": a.level, "title": a.title, "student_id": s.id, "student": s.full_name} for a, s in rows[:8]]}


@router.get("")
def list_alerts(level: str | None = None, reviewed: bool | None = None, exam_type_id: int | None = None, responsible: str | None = None,
                include_inactive: bool = False, user: User = Depends(require("alerts.manage")), db: Session = Depends(get_db)):
    q = select(Alert, Student).join(Student, Student.id == Alert.student_id).where(Student.deleted_at.is_(None), student_scope(db, user))
    if not include_inactive:
        q = q.where(Alert.is_active.is_(True))
    if level:
        q = q.where(Alert.level == level)
    if reviewed is not None:
        q = q.where(Alert.reviewed.is_(reviewed))
    if exam_type_id:
        q = q.where(Alert.exam_type_id == exam_type_id)
    if responsible == "me":
        q = q.where(Alert.responsible_id == user.id)
    rows = db.execute(q.order_by(Alert.created_at.desc())).all()
    rows.sort(key=lambda x: alert_service.LEVEL_ORDER[x[0].level])
    counts = {k: 0 for k in alert_service.LEVEL_ORDER}
    for a, _ in rows:
        counts[a.level] += 1
    return {"counts": counts, "alerts": [{**alert_json(a), "student": student_brief(s)} for a, s in rows[:1000]]}


class ReviewIn(BaseModel):
    reviewed: bool = True
    review_note: str | None = None
    follow_up_date: date | None = None
    responsible_id: str | None = None


@router.put("/{aid}")
def review(aid: int, body: ReviewIn, request: Request, user: User = Depends(require("alerts.manage")), db: Session = Depends(get_db)):
    a = db.get(Alert, aid)
    if not a or not db.execute(select(Student.id).where(Student.id == a.student_id, student_scope(db, user))).scalar_one_or_none():
        raise HTTPException(404, "Uyarı bulunamadı.")
    a.reviewed = body.reviewed
    a.review_note = body.review_note
    a.follow_up_date = body.follow_up_date
    if body.responsible_id:
        a.responsible_id = body.responsible_id
    a.reviewed_by = user.id if body.reviewed else None
    a.reviewed_at = datetime.now(UTC) if body.reviewed else None
    audit.log(db, user.id, "review", "alert", aid, after=body.model_dump(), request=request)
    db.commit()
    return alert_json(a)


@router.post("/run")
def run(request: Request, user: User = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    res = alert_service.run_for_students(db, None)
    audit.log(db, user.id, "run", "alerts", None, after=res, request=request)
    db.commit()
    return res
