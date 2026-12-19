from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require
from app.core.permissions import PERMISSIONS
from app.core.security import hash_password, password_problems
from app.models import Role, TeacherAssignment, User
from app.services import audit

router = APIRouter(prefix="/users", tags=["users"])


def user_json(u: User) -> dict:
    return {"id": u.id, "email": u.email, "full_name": u.full_name, "role": u.role.code, "role_name": u.role.name, "is_active": u.is_active,
            "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
            "assignments": [{"id": a.id, "center_id": a.center_id, "class_id": a.class_id, "subject_code": a.subject_code} for a in u.assignments]}


@router.get("/teachers")
def teachers(user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    """Danışman/öğretmen seçimi için kısa liste (kişisel bilgi içermez)."""
    rows = db.execute(select(User).where(User.is_active.is_(True)).order_by(User.full_name)).scalars().all()
    return [{"id": u.id, "full_name": u.full_name, "role": u.role.code, "role_name": u.role.name} for u in rows]


@router.get("")
def list_users(user: User = Depends(require("users.manage")), db: Session = Depends(get_db)):
    return [user_json(u) for u in db.execute(select(User).order_by(User.full_name)).scalars()]


@router.get("/roles")
def roles(user: User = Depends(require("users.manage")), db: Session = Depends(get_db)):
    return {"roles": [{"code": r.code, "name": r.name, "scope": r.scope, "permissions": sorted(p.code for p in r.permissions)}
                      for r in db.execute(select(Role).order_by(Role.id)).scalars()], "permissions": PERMISSIONS}


class Assign(BaseModel):
    center_id: int | None = None
    class_id: int | None = None
    subject_code: str | None = None


class UserIn(BaseModel):
    email: str
    full_name: str
    role: str
    password: str | None = None
    is_active: bool = True
    assignments: list[Assign] = []


def _apply(db: Session, u: User, body: UserIn):
    role = db.execute(select(Role).where(Role.code == body.role)).scalar_one_or_none()
    if not role:
        raise HTTPException(400, "Geçersiz rol.")
    u.email, u.full_name, u.role_id, u.is_active = body.email.strip().lower(), body.full_name.strip(), role.id, body.is_active
    u.assignments = [TeacherAssignment(**a.model_dump()) for a in body.assignments if a.center_id or a.class_id or a.subject_code]


@router.post("")
def create_user(body: UserIn, request: Request, user: User = Depends(require("users.manage")), db: Session = Depends(get_db)):
    if not body.password:
        raise HTTPException(400, "Parola gerekli.")
    probs = password_problems(body.password)
    if probs:
        raise HTTPException(400, " ".join(probs))
    if db.execute(select(User).where(func.lower(User.email) == body.email.strip().lower())).scalar_one_or_none():
        raise HTTPException(409, "Bu e-posta ile kullanıcı var.")
    u = User(password_hash=hash_password(body.password), email="", full_name="", role_id=0)
    _apply(db, u, body)
    db.add(u)
    db.flush()
    audit.log(db, user.id, "create", "user", u.id, after=body.model_dump(exclude={"password"}), request=request)
    db.commit()
    return {"id": u.id}


@router.put("/{uid}")
def update_user(uid: str, body: UserIn, request: Request, user: User = Depends(require("users.manage")), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Kullanıcı bulunamadı.")
    if u.id == user.id and (body.role != "admin" or not body.is_active):
        raise HTTPException(400, "Kendi yönetici yetkinizi kaldıramazsınız.")
    before = user_json(u)
    was_active, old_role = u.is_active, u.role_id
    _apply(db, u, body)
    if body.password:
        probs = password_problems(body.password)
        if probs:
            raise HTTPException(400, " ".join(probs))
        u.password_hash = hash_password(body.password)
        u.session_version += 1
    if was_active and not u.is_active or old_role != u.role_id:
        u.session_version += 1
    audit.log(db, user.id, "update", "user", uid, before=before, after=body.model_dump(exclude={"password"}), request=request)
    db.commit()
    return {"ok": True}
