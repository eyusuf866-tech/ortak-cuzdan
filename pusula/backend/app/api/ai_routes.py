from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.common import default_exam_type
from app.api.exams import _exam
from app.core.db import get_db
from app.core.deps import ensure_student_access, require
from app.models import AIAnalysis, User
from app.services import ai, analytics, audit

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/usage")
def usage(user: User = Depends(require("ai.use")), db: Session = Depends(get_db)):
    return ai.monthly_usage(db)


class AnalyzeIn(BaseModel):
    kind: str = "detailed"
    exam_type_id: int | None = None
    force: bool = False


@router.post("/students/{sid}")
def analyze_student(sid: str, body: AnalyzeIn, request: Request, user: User = Depends(require("ai.use")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid)
    if body.kind not in ai.KIND_SECTIONS:
        raise HTTPException(400, "Geçersiz analiz türü.")
    et = default_exam_type(db, body.exam_type_id)
    payload = ai.student_payload(db, st, et)
    if not payload["sinavlar"]:
        raise HTTPException(400, "Bu sınav türünde sonuç olmadığı için analiz yapılamaz.")
    a = ai.run_analysis(db, scope="student", scope_ref=sid, kind=body.kind, payload=payload, user_id=user.id, force=body.force)
    audit.log(db, user.id, "ai_analysis", "student", sid, after={"kind": body.kind, "provider": a.provider}, request=request)
    db.commit()
    return ai.serialize(a, payload["_last_exam_id"])


@router.get("/students/{sid}")
def list_student(sid: str, exam_type_id: int | None = None, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    et = default_exam_type(db, exam_type_id)
    last = analytics.student_exam_ids(db, sid, et.id)
    rows = db.execute(select(AIAnalysis).where(AIAnalysis.scope == "student", AIAnalysis.scope_ref == sid).order_by(AIAnalysis.created_at.desc()).limit(30)).scalars().all()
    return [ai.serialize(a, last[-1] if last else None) for a in rows if a.input_payload.get("sinav_turu") == et.code]


class GroupIn(BaseModel):
    exam_id: str
    class_id: int | None = None
    force: bool = False


@router.post("/exams")
def analyze_exam(body: GroupIn, request: Request, user: User = Depends(require("ai.use")), db: Session = Depends(get_db)):
    e = _exam(db, user, body.exam_id)
    payload = ai.exam_group_payload(db, e, body.class_id)
    kind = "class" if body.class_id else "center"
    ref = f"{e.id}:{body.class_id or ''}"
    a = ai.run_analysis(db, scope="exam", scope_ref=ref, kind=kind, payload=payload, user_id=user.id, force=body.force)
    audit.log(db, user.id, "ai_analysis", "exam", e.id, after={"kind": kind, "provider": a.provider}, request=request)
    db.commit()
    return ai.serialize(a, e.id)


@router.get("/exams/{eid}")
def list_exam(eid: str, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    _exam(db, user, eid)
    rows = db.execute(select(AIAnalysis).where(AIAnalysis.scope == "exam", AIAnalysis.scope_ref.startswith(eid)).order_by(AIAnalysis.created_at.desc())).scalars().all()
    return [ai.serialize(a, eid) for a in rows]


class EditIn(BaseModel):
    sections: dict[str, str]
    approve: bool = False


@router.put("/analyses/{aid}")
def edit(aid: int, body: EditIn, request: Request, user: User = Depends(require("ai.approve")), db: Session = Depends(get_db)):
    a = db.get(AIAnalysis, aid)
    if not a:
        raise HTTPException(404, "Analiz bulunamadı.")
    if a.scope == "student":
        ensure_student_access(db, user, a.scope_ref)
    base = dict(a.edited_output or a.output)
    for k, v in body.sections.items():
        if k in base and not k.startswith("_"):
            base[k] = v
    a.edited_output = base
    if body.approve:
        a.status, a.approved_by, a.approved_at = "approved", user.id, datetime.now(UTC)
    audit.log(db, user.id, "approve" if body.approve else "edit", "ai_analysis", aid, request=request)
    db.commit()
    return ai.serialize(a, None)
