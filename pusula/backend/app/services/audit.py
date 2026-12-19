from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.models import AuditLog

SENSITIVE = {"password", "password_hash", "api_key", "anthropic_api_key", "openai_api_key", "token"}


def _clean(d: Any) -> Any:
    if isinstance(d, dict):
        return {k: ("***" if k in SENSITIVE else _clean(v)) for k, v in d.items()}
    if isinstance(d, list):
        return [_clean(x) for x in d]
    if hasattr(d, "isoformat"):
        return d.isoformat()
    if d is None or isinstance(d, (str, int, float, bool)):
        return d
    return str(d)


def log(db: Session, user_id: str | None, action: str, entity: str, entity_id: Any = None,
        before: dict | None = None, after: dict | None = None, request: Request | None = None) -> None:
    db.add(AuditLog(user_id=user_id, action=action, entity=entity, entity_id=str(entity_id) if entity_id is not None else None,
                    before=_clean(before), after=_clean(after), ip=request.client.host if request and request.client else None))
