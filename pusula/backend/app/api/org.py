"""Merkez, eğitim yılı, grup, sınıf, sınav türü ve yayınevi tanımları."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import accessible_center_ids, get_current_user, require
from app.models import AcademicYear, Center, ExamType, Group, Publisher, SchoolClass, Subject, User
from app.services import audit

router = APIRouter(tags=["org"])
FIELDS = ["Sayısal", "Eşit Ağırlık", "Sözel", "Dil"]


@router.get("/meta")
def meta(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    allowed = accessible_center_ids(db, user)
    centers = db.execute(select(Center).order_by(Center.name)).scalars().all()
    return {
        "centers": [{"id": c.id, "name": c.name, "short_name": c.short_name, "address": c.address, "is_active": c.is_active}
                    for c in centers if allowed is None or c.id in allowed],
        "academic_years": [{"id": y.id, "name": y.name, "start_date": y.start_date.isoformat(), "end_date": y.end_date.isoformat(), "is_current": y.is_current}
                           for y in db.execute(select(AcademicYear).order_by(AcademicYear.start_date.desc())).scalars()],
        "groups": [{"id": g.id, "name": g.name, "exam_family": g.exam_family, "is_active": g.is_active} for g in db.execute(select(Group).order_by(Group.id)).scalars()],
        "classes": [{"id": c.id, "name": c.name, "center_id": c.center_id, "academic_year_id": c.academic_year_id, "group_id": c.group_id, "field": c.field,
                     "is_active": c.is_active} for c in db.execute(select(SchoolClass).order_by(SchoolClass.name)).scalars() if allowed is None or c.center_id in allowed],
        "exam_types": [{"id": t.id, "code": t.code, "name": t.name, "family": t.family, "wrong_divisor": t.wrong_divisor,
                        "subjects": [{"id": s.id, "code": s.code, "name": s.name, "question_count": s.default_question_count} for s in t.subjects]}
                       for t in db.execute(select(ExamType).order_by(ExamType.id)).scalars()],
        "publishers": [{"id": p.id, "name": p.name} for p in db.execute(select(Publisher).order_by(Publisher.name)).scalars()],
        "fields": FIELDS,
    }


class CenterIn(BaseModel):
    name: str
    short_name: str | None = None
    address: str | None = None
    is_active: bool = True


def _commit(db: Session, msg="Bu isimde bir kayıt zaten var."):
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(409, msg) from e


@router.post("/centers")
def create_center(body: CenterIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    c = Center(**body.model_dump())
    db.add(c)
    db.flush()
    audit.log(db, user.id, "create", "center", c.id, after=body.model_dump(), request=request)
    _commit(db)
    return {"id": c.id}


@router.put("/centers/{cid}")
def update_center(cid: int, body: CenterIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    c = db.get(Center, cid) or _404()
    before = {"name": c.name, "short_name": c.short_name, "address": c.address, "is_active": c.is_active}
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    audit.log(db, user.id, "update", "center", cid, before=before, after=body.model_dump(), request=request)
    _commit(db)
    return {"ok": True}


class YearIn(BaseModel):
    name: str
    start_date: date
    end_date: date
    is_current: bool = False


@router.post("/academic-years")
def create_year(body: YearIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    if body.is_current:
        db.execute(update(AcademicYear).values(is_current=False))
    y = AcademicYear(**body.model_dump())
    db.add(y)
    db.flush()
    audit.log(db, user.id, "create", "academic_year", y.id, after=body.model_dump(), request=request)
    _commit(db)
    return {"id": y.id}


@router.put("/academic-years/{yid}")
def update_year(yid: int, body: YearIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    y = db.get(AcademicYear, yid) or _404()
    if body.is_current:
        db.execute(update(AcademicYear).values(is_current=False))
    for k, v in body.model_dump().items():
        setattr(y, k, v)
    audit.log(db, user.id, "update", "academic_year", yid, after=body.model_dump(), request=request)
    _commit(db)
    return {"ok": True}


class GroupIn(BaseModel):
    name: str
    exam_family: str = "LGS"
    is_active: bool = True


@router.post("/groups")
def create_group(body: GroupIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    g = Group(**body.model_dump())
    db.add(g)
    db.flush()
    audit.log(db, user.id, "create", "group", g.id, after=body.model_dump(), request=request)
    _commit(db)
    return {"id": g.id}


@router.put("/groups/{gid}")
def update_group(gid: int, body: GroupIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    g = db.get(Group, gid) or _404()
    for k, v in body.model_dump().items():
        setattr(g, k, v)
    audit.log(db, user.id, "update", "group", gid, after=body.model_dump(), request=request)
    _commit(db)
    return {"ok": True}


class ClassIn(BaseModel):
    name: str
    center_id: int
    academic_year_id: int
    group_id: int
    field: str | None = None
    is_active: bool = True


@router.post("/classes")
def create_class(body: ClassIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    if body.field and body.field not in FIELDS:
        raise HTTPException(400, "Geçersiz alan.")
    c = SchoolClass(**body.model_dump())
    db.add(c)
    db.flush()
    audit.log(db, user.id, "create", "class", c.id, after=body.model_dump(), request=request)
    _commit(db, "Bu merkez ve yılda aynı isimde sınıf var.")
    return {"id": c.id}


@router.put("/classes/{cid}")
def update_class(cid: int, body: ClassIn, request: Request, user: User = Depends(require("org.manage")), db: Session = Depends(get_db)):
    c = db.get(SchoolClass, cid) or _404()
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    audit.log(db, user.id, "update", "class", cid, after=body.model_dump(), request=request)
    _commit(db, "Bu merkez ve yılda aynı isimde sınıf var.")
    return {"ok": True}


class SubjectIn(BaseModel):
    code: str
    name: str
    question_count: int


@router.post("/exam-types/{tid}/subjects")
def add_subject(tid: int, body: SubjectIn, request: Request, user: User = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    t = db.get(ExamType, tid) or _404()
    s = Subject(exam_type_id=t.id, code=body.code, name=body.name, default_question_count=body.question_count, display_order=len(t.subjects))
    db.add(s)
    audit.log(db, user.id, "create", "subject", None, after=body.model_dump(), request=request)
    _commit(db, "Bu ders kodu zaten var.")
    return {"id": s.id}


@router.put("/subjects/{sid}")
def update_subject(sid: int, body: SubjectIn, request: Request, user: User = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    s = db.get(Subject, sid) or _404()
    s.name, s.default_question_count = body.name, body.question_count
    audit.log(db, user.id, "update", "subject", sid, after=body.model_dump(), request=request)
    _commit(db)
    return {"ok": True}


def _404():
    raise HTTPException(404, "Kayıt bulunamadı.")
