import hashlib
import re
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.core.config import get_settings

ALGO = "HS256"


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt(rounds=12)).decode()


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except ValueError:
        return False


def password_problems(pw: str) -> list[str]:
    problems = []
    if len(pw) < 10:
        problems.append("Parola en az 10 karakter olmalı.")
    if not re.search(r"[A-ZÇĞİÖŞÜ]", pw):
        problems.append("En az bir büyük harf içermeli.")
    if not re.search(r"[a-zçğıöşü]", pw):
        problems.append("En az bir küçük harf içermeli.")
    if not re.search(r"\d", pw):
        problems.append("En az bir rakam içermeli.")
    return problems


def create_token(user_id: str, session_version: int) -> str:
    s = get_settings()
    now = datetime.now(UTC)
    payload = {"sub": user_id, "sv": session_version, "iat": now, "exp": now + timedelta(minutes=s.access_token_minutes)}
    return jwt.encode(payload, s.secret_key, algorithm=ALGO)


def decode_token(token: str) -> dict:
    return jwt.decode(token, get_settings().secret_key, algorithms=[ALGO])


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
