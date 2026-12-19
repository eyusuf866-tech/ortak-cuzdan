from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import get_current_user, user_perms
from app.core.security import create_token, hash_password, password_problems, verify_password
from app.models import User
from app.services import audit

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginIn(BaseModel):
    email: str
    password: str


def me_json(u: User) -> dict:
    return {"id": u.id, "email": u.email, "full_name": u.full_name, "role": u.role.code, "role_name": u.role.name, "scope": u.role.scope,
            "permissions": sorted(user_perms(u)),
            "assignments": [{"id": a.id, "center_id": a.center_id, "class_id": a.class_id, "subject_code": a.subject_code} for a in u.assignments]}


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    u = db.execute(select(User).where(func.lower(User.email) == body.email.strip().lower())).scalar_one_or_none()
    now = datetime.now(UTC)
    if u and u.locked_until and u.locked_until > now:
        raise HTTPException(429, "Çok sayıda hatalı deneme. Lütfen 15 dakika sonra tekrar deneyin.")
    if not u or not u.is_active or not verify_password(body.password, u.password_hash):
        if u:
            u.failed_logins += 1
            if u.failed_logins >= 5:
                u.locked_until = now + timedelta(minutes=15)
                u.failed_logins = 0
            audit.log(db, u.id, "login_failed", "user", u.id, request=request)
            db.commit()
        raise HTTPException(401, "E-posta veya parola hatalı.")
    u.failed_logins = 0
    u.locked_until = None
    u.last_login_at = now
    audit.log(db, u.id, "login", "user", u.id, request=request)
    db.commit()
    token = create_token(u.id, u.session_version)
    response.set_cookie("pusula_token", token, httponly=True, samesite="lax", secure=get_settings().environment == "production",
                        max_age=get_settings().access_token_minutes * 60)
    return {"token": token, "user": me_json(u)}


@router.post("/logout")
def logout(response: Response, all_sessions: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if all_sessions:
        user.session_version += 1
        db.commit()
    response.delete_cookie("pusula_token")
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return me_json(user)


class PwIn(BaseModel):
    current_password: str
    new_password: str


@router.post("/change-password")
def change_password(body: PwIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Mevcut parola hatalı.")
    probs = password_problems(body.new_password)
    if probs:
        raise HTTPException(400, " ".join(probs))
    user.password_hash = hash_password(body.new_password)
    user.session_version += 1
    audit.log(db, user.id, "password_change", "user", user.id, request=request)
    db.commit()
    return {"token": create_token(user.id, user.session_version)}
