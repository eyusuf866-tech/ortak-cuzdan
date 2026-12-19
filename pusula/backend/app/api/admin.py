from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import require
from app.models import AuditLog, ImportBatch, Student, User
from app.services import audit, backup
from app.services.settings_service import DEFAULTS, get_setting, set_setting

router = APIRouter(prefix="/admin", tags=["admin"])
EDITABLE = {"institution", "alert_thresholds", "ai", "retention"}


@router.get("/settings")
def settings(user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    s = get_settings()
    return {k: get_setting(db, k) for k in DEFAULTS} | {"server": {"ai_provider": s.ai_provider, "anthropic_configured": bool(s.anthropic_api_key),
                                                                    "openai_configured": bool(s.openai_api_key), "anthropic_model": s.anthropic_model,
                                                                    "openai_model": s.openai_model, "backup_available": backup.available()}}


class SettingIn(BaseModel):
    value: dict


@router.put("/settings/{key}")
def update_setting(key: str, body: SettingIn, request: Request, user: User = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    if key not in EDITABLE:
        raise HTTPException(400, "Bu ayar düzenlenemez.")
    allowed = set(DEFAULTS[key])
    value = {k: v for k, v in body.value.items() if k in allowed and k != "logo_path"}
    if key == "alert_thresholds":
        try:
            value = {k: float(v) for k, v in value.items()}
        except (TypeError, ValueError) as e:
            raise HTTPException(400, "Eşik değerleri sayı olmalı.") from e
    before = get_setting(db, key)
    merged = set_setting(db, key, value, user.id)
    audit.log(db, user.id, "update", "setting", key, before=before, after=merged, request=request)
    db.commit()
    return merged


@router.post("/logo")
async def upload_logo(request: Request, file: UploadFile = File(...), user: User = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    content = await file.read()
    if len(content) > 2 * 1024 * 1024:
        raise HTTPException(413, "Logo 2 MB'den küçük olmalı.")
    if content[:8] == b"\x89PNG\r\n\x1a\n":
        ext = "png"
    elif content[:3] == b"\xff\xd8\xff":
        ext = "jpg"
    else:
        raise HTTPException(400, "Logo PNG veya JPG olmalı.")
    d = get_settings().storage_dir / "branding"
    d.mkdir(parents=True, exist_ok=True)
    path = d / f"logo.{ext}"
    path.write_bytes(content)
    set_setting(db, "institution", {"logo_path": str(path)}, user.id)
    audit.log(db, user.id, "update", "setting", "logo", request=request)
    db.commit()
    return {"ok": True}


@router.get("/logo")
def get_logo(db: Session = Depends(get_db)):
    p = get_setting(db, "institution").get("logo_path")
    if not p or not Path(p).exists():
        raise HTTPException(404, "Logo yok.")
    return FileResponse(p)


@router.get("/audit")
def audit_logs(entity: str | None = None, action: str | None = None, limit: int = 300, user: User = Depends(require("audit.view")), db: Session = Depends(get_db)):
    q = select(AuditLog, User.full_name).outerjoin(User, User.id == AuditLog.user_id)
    if user.role.scope != "all":
        q = q.where(AuditLog.user_id == user.id)  # merkez kapsamlı kullanıcılar yalnızca kendi işlemlerini görür
    if entity:
        q = q.where(AuditLog.entity == entity)
    if action:
        q = q.where(AuditLog.action == action)
    rows = db.execute(q.order_by(AuditLog.created_at.desc()).limit(min(limit, 2000))).all()
    return [{"id": a.id, "user": n, "action": a.action, "entity": a.entity, "entity_id": a.entity_id, "before": a.before, "after": a.after, "ip": a.ip,
             "created_at": a.created_at.isoformat() if a.created_at else None} for a, n in rows]


@router.get("/backups")
def backups(user: User = Depends(require("backup.manage"))):
    return {"available": backup.available(), "backups": backup.list_backups()}


@router.post("/backups")
def make_backup(request: Request, user: User = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    try:
        res = backup.create_backup()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(500, f"Yedek alınamadı: {type(e).__name__}") from e
    audit.log(db, user.id, "backup", "database", res["name"], request=request)
    db.commit()
    return res


@router.get("/backups/{name}")
def download_backup(name: str, user: User = Depends(require("backup.manage"))):
    try:
        return FileResponse(backup.backup_path(name), filename=name)
    except FileNotFoundError as e:
        raise HTTPException(404, "Yedek bulunamadı.") from e


@router.post("/backups/{name}/restore")
def restore_backup(name: str, request: Request, user: User = Depends(require("backup.manage")), db: Session = Depends(get_db)):
    audit.log(db, user.id, "restore_backup", "database", name, request=request)
    db.commit()
    try:
        backup.restore_backup(name)
    except FileNotFoundError as e:
        raise HTTPException(404, "Yedek bulunamadı.") from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(500, f"Geri yükleme başarısız: {type(e).__name__}") from e
    return {"ok": True}


@router.post("/retention/run")
def retention(request: Request, user: User = Depends(require("settings.manage")), db: Session = Depends(get_db)):
    """Saklama sürelerini uygular: eski PDF dosyalarını, eski işlem kayıtlarını ve süresi dolan silinmiş öğrencileri temizler."""
    r = get_setting(db, "retention")
    now = datetime.now(UTC)
    removed_files = 0
    for b in db.execute(select(ImportBatch).where(ImportBatch.created_at < now - timedelta(days=int(r["import_files_days"])), ImportBatch.storage_path.is_not(None))).scalars():
        p = Path(b.storage_path)
        if p.exists():
            p.unlink()
            removed_files += 1
        b.storage_path = None
    res_audit = db.execute(delete(AuditLog).where(AuditLog.created_at < now - timedelta(days=int(r["audit_days"]))))
    purged = 0
    for s in db.execute(select(Student).where(Student.deleted_at.is_not(None), Student.deleted_at < now - timedelta(days=int(r["deleted_students_days"])))).scalars():
        db.delete(s)
        purged += 1
    out = {"removed_files": removed_files, "removed_audit": res_audit.rowcount or 0, "purged_students": purged}
    audit.log(db, user.id, "retention", "system", None, after=out, request=request)
    db.commit()
    return out
