from collections.abc import Callable

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import exists, false, or_, select, true
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import decode_token
from app.models import SchoolClass, Student, StudentEnrollment, User

bearer = HTTPBearer(auto_error=False)


def get_current_user(request: Request, cred: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    token = cred.credentials if cred else request.cookies.get("pusula_token")
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Oturum açmanız gerekiyor.")
    try:
        payload = decode_token(token)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Oturum süresi doldu veya geçersiz.") from e
    user = db.get(User, payload.get("sub"))
    if not user or not user.is_active or user.session_version != payload.get("sv"):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Oturum geçersiz.")
    request.state.user = user
    return user


def user_perms(user: User) -> set[str]:
    return {p.code for p in user.role.permissions}


def require(*perms: str) -> Callable:
    def dep(user: User = Depends(get_current_user)) -> User:
        have = user_perms(user)
        missing = [p for p in perms if p not in have]
        if missing:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Bu işlem için yetkiniz yok.")
        return user

    return dep


def accessible_center_ids(db: Session, user: User) -> set[int] | None:
    """None = kısıt yok (tüm merkezler)."""
    if user.role.scope == "all":
        return None
    ids: set[int] = set()
    for a in user.assignments:
        if a.center_id:
            ids.add(a.center_id)
        if a.class_id:
            c = db.get(SchoolClass, a.class_id)
            if c:
                ids.add(c.center_id)
    if user.role.scope == "advisor":
        rows = db.execute(select(StudentEnrollment.center_id).join(Student).where(Student.advisor_id == user.id)).scalars()
        ids |= set(rows)
    return ids


def student_scope(db: Session, user: User):
    """Öğrenci sorguları için yetki filtresi (SQL ifadesi)."""
    scope = user.role.scope
    if scope == "all":
        return true()
    center_ids = {a.center_id for a in user.assignments if a.center_id and not a.class_id}
    class_ids = {a.class_id for a in user.assignments if a.class_id}
    conds = []
    if scope in ("center",) and center_ids:
        conds.append(exists().where(StudentEnrollment.student_id == Student.id, StudentEnrollment.center_id.in_(center_ids)))
    if scope in ("class", "advisor", "center") and class_ids:
        conds.append(exists().where(StudentEnrollment.student_id == Student.id, StudentEnrollment.class_id.in_(class_ids)))
    if scope == "class" and center_ids:
        conds.append(exists().where(StudentEnrollment.student_id == Student.id, StudentEnrollment.center_id.in_(center_ids)))
    if scope == "advisor":
        conds.append(Student.advisor_id == user.id)
    return or_(*conds) if conds else false()


def ensure_student_access(db: Session, user: User, student_id: str, include_deleted: bool = False) -> Student:
    q = select(Student).where(Student.id == student_id, student_scope(db, user))
    if not include_deleted:
        q = q.where(Student.deleted_at.is_(None))
    st = db.execute(q).scalar_one_or_none()
    if not st:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Öğrenci bulunamadı veya erişim yetkiniz yok.")
    return st


def allowed_subject_codes(user: User) -> set[str] | None:
    """Branş öğretmeni yalnızca kendi derslerini görür. None = kısıt yok."""
    if user.role.code != "branch":
        return None
    codes = {a.subject_code for a in user.assignments if a.subject_code}
    return codes or None
