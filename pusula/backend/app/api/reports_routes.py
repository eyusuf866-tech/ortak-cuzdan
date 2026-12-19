from datetime import date
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.common import default_exam_type
from app.api.exams import _exam, visible_student_ids
from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import allowed_subject_codes, ensure_student_access, require
from app.models import MeetingPeriod, Report, User
from app.services import audit, reports

router = APIRouter(prefix="/reports", tags=["reports"])

KINDS = {
    "student": "Bireysel öğrenci gelişim raporu", "parent": "Veli bilgilendirme raporu", "class": "Sınıf başarı raporu",
    "branch": "Branş başarı raporu", "exam": "Sınav değerlendirme raporu", "center_compare": "Merkez karşılaştırma raporu",
    "guidance": "Rehberlik takip raporu", "monthly": "Aylık yönetici raporu", "term": "Dönem sonu akademik gelişim raporu",
}
ADMIN_KINDS = {"center_compare", "monthly"}


class ReportIn(BaseModel):
    kind: str
    student_id: str | None = None
    exam_id: str | None = None
    class_id: int | None = None
    exam_type_id: int | None = None
    subject_code: str | None = None
    center_id: int | None = None
    academic_year_id: int | None = None
    period_id: int | None = None
    date_from: date | None = None
    date_to: date | None = None
    year: int | None = None
    month: int | None = None
    teacher_note: str | None = None


@router.get("/kinds")
def kinds(user: User = Depends(require("reports.create"))):
    return KINDS


@router.post("")
def create(body: ReportIn, request: Request, user: User = Depends(require("reports.create")), db: Session = Depends(get_db)):
    if body.kind not in KINDS:
        raise HTTPException(400, "Geçersiz rapor türü.")
    if body.kind in ADMIN_KINDS and user.role.scope != "all":
        raise HTTPException(403, "Bu rapor yalnızca kurum genelinde yetkili kullanıcılar içindir.")
    d = get_settings().storage_dir / "reports"
    d.mkdir(parents=True, exist_ok=True)
    rep = Report(kind=body.kind, title=KINDS[body.kind], params=body.model_dump(mode="json"), file_path="", created_by=user.id)
    db.add(rep)
    db.flush()
    path = d / f"{rep.id}.pdf"
    vis = visible_student_ids(db, user)
    et = default_exam_type(db, body.exam_type_id)
    if body.kind in ("student", "parent"):
        if not body.student_id:
            raise HTTPException(400, "Öğrenci seçin.")
        st = ensure_student_access(db, user, body.student_id)
        reports.student_report(db, path, st, et, body.teacher_note, parent=body.kind == "parent", allowed_subjects=allowed_subject_codes(user))
        rep.title = f"{KINDS[body.kind]} – {st.full_name}"
    elif body.kind in ("exam", "class"):
        if not body.exam_id:
            raise HTTPException(400, "Sınav seçin.")
        e = _exam(db, user, body.exam_id)
        reports.exam_report(db, path, e, vis, body.class_id if body.kind == "class" else None)
        rep.title = f"{KINDS[body.kind]} – {e.name}"
    elif body.kind == "branch":
        if not body.subject_code:
            raise HTTPException(400, "Ders seçin.")
        allowed = allowed_subject_codes(user)
        if allowed is not None and body.subject_code not in allowed:
            raise HTTPException(403, "Bu ders için yetkiniz yok.")
        reports.branch_report(db, path, et, body.subject_code, body.center_id, body.academic_year_id, vis)
    elif body.kind == "center_compare":
        reports.center_compare_report(db, path, et, body.academic_year_id)
    elif body.kind == "guidance":
        period = db.get(MeetingPeriod, body.period_id) if body.period_id else None
        reports.guidance_report(db, path, period, body.date_from, body.date_to, vis)
    elif body.kind == "monthly":
        t = date.today()
        reports.monthly_report(db, path, body.year or t.year, body.month or t.month, vis)
    elif body.kind == "term":
        if not body.academic_year_id:
            raise HTTPException(400, "Eğitim yılı seçin.")
        reports.term_report(db, path, et, body.academic_year_id, body.center_id, vis)
    rep.file_path = str(path)
    audit.log(db, user.id, "create", "report", rep.id, after={"kind": body.kind}, request=request)
    db.commit()
    return {"id": rep.id, "title": rep.title, "url": f"/api/reports/{rep.id}/file"}


@router.get("")
def list_reports(user: User = Depends(require("reports.create")), db: Session = Depends(get_db)):
    q = select(Report).order_by(Report.created_at.desc()).limit(100)
    if user.role.scope != "all":
        q = q.where(Report.created_by == user.id)
    return [{"id": r.id, "kind": r.kind, "title": r.title, "created_at": r.created_at.isoformat() if r.created_at else None,
             "url": f"/api/reports/{r.id}/file"} for r in db.execute(q).scalars()]


@router.get("/{rid}/file")
def file(rid: str, user: User = Depends(require("reports.create")), db: Session = Depends(get_db)):
    r = db.get(Report, rid)
    if not r or (user.role.scope != "all" and r.created_by != user.id) or not Path(r.file_path).exists():
        raise HTTPException(404, "Rapor bulunamadı.")
    return FileResponse(r.file_path, media_type="application/pdf", filename=f"{r.title[:80]}.pdf", content_disposition_type="inline")
