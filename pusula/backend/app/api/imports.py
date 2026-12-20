import json

import pymupdf as fitz
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal, get_db
from app.core.deps import accessible_center_ids, require
from app.models import ImportBatch, ImportRow, User
from app.parsers import parser_registry
from app.parsers.validation import row_status
from app.services import alerts as alert_service
from app.services import audit, importer

router = APIRouter(prefix="/imports", tags=["imports"])


def _batch(db: Session, user: User, bid: str) -> ImportBatch:
    b = db.get(ImportBatch, bid)
    if not b:
        raise HTTPException(404, "Aktarım bulunamadı.")
    allowed = accessible_center_ids(db, user)
    if allowed is not None and int(b.exam_meta.get("center_id", 0)) not in allowed:
        raise HTTPException(404, "Aktarım bulunamadı.")
    return b


def batch_json(b: ImportBatch, with_report: bool = True) -> dict:
    d = {"id": b.id, "file_name": b.file_name, "file_size": b.file_size, "page_count": b.page_count, "parser_name": b.parser_name, "status": b.status,
         "exam_meta": b.exam_meta, "summary": {k: v for k, v in (b.summary or {}).items() if not k.startswith("created_")}, "exam_id": b.exam_id,
         "created_at": b.created_at.isoformat() if b.created_at else None, "committed_at": b.committed_at.isoformat() if b.committed_at else None,
         "rolled_back_at": b.rolled_back_at.isoformat() if b.rolled_back_at else None}
    if with_report:
        d["parse_report"] = b.parse_report
    return d


def row_json(r: ImportRow) -> dict:
    return {"id": r.id, "row_index": r.row_index, "page": r.page, "line_no": r.line_no, "bbox": r.bbox, "raw_text": r.raw_text, "data": r.data,
            "parsed": r.parsed, "issues": r.issues, "status": row_status(r.issues), "match_status": r.match_status, "candidates": r.candidates,
            "decision": r.decision, "student_id": r.student_id, "edited": r.edited}


@router.get("/parsers")
def parsers(user: User = Depends(require("imports.manage"))):
    from app.parsers.ocr_parser import ocr_available

    return {"parsers": parser_registry.available(), "ocr_available": ocr_available()}


@router.get("")
def list_batches(user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    allowed = accessible_center_ids(db, user)
    rows = db.execute(select(ImportBatch).order_by(ImportBatch.created_at.desc()).limit(200)).scalars().all()
    return [batch_json(b, False) for b in rows if allowed is None or int(b.exam_meta.get("center_id", 0)) in allowed]


@router.post("")
async def upload(request: Request, file: UploadFile = File(...), meta: str = Form(...), user: User = Depends(require("imports.manage")),
                 db: Session = Depends(get_db)):
    try:
        m = json.loads(meta)
    except json.JSONDecodeError as e:
        raise HTTPException(400, "Sınav bilgileri okunamadı.") from e
    for req in ("exam_type_id", "center_id", "academic_year_id"):
        if not m.get(req):
            raise HTTPException(400, f"Eksik sınav bilgisi: {req}")
    allowed = accessible_center_ids(db, user)
    if allowed is not None and int(m["center_id"]) not in allowed:
        raise HTTPException(403, "Bu merkeze aktarım yetkiniz yok.")
    if file.content_type not in ("application/pdf", "application/x-pdf", "application/octet-stream") and not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Yalnızca PDF dosyaları yüklenebilir.")
    content = await file.read()
    b = importer.create_batch(db, content=content, file_name=file.filename or "sinav.pdf", meta=m, user_id=user.id)
    audit.log(db, user.id, "upload", "import_batch", b.id, after={"file": b.file_name, "status": b.status, "rows": (b.summary or {}).get("total")}, request=request)
    db.commit()
    return batch_json(b)


@router.get("/{bid}")
def get_batch(bid: str, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == b.id).order_by(ImportRow.row_index)).scalars().all()
    d = batch_json(b)
    d["rows"] = [row_json(r) for r in rows]
    if b.status == "parsed":
        from app.models import ExamType

        d["possible_duplicates"] = importer._possible_duplicate_exam(db, b, db.get(ExamType, int(b.exam_meta["exam_type_id"])))
    return d


class MetaIn(BaseModel):
    meta: dict


@router.put("/{bid}/meta")
def update_meta(bid: str, body: MetaIn, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    if b.status not in ("parsed", "needs_mapping"):
        raise HTTPException(409, "Bu aktarım artık düzenlenemez.")
    protected = {"exam_type_id", "center_id", "academic_year_id"}
    before = importer.meta_group_ids(b.exam_meta)
    b.exam_meta = {**b.exam_meta, **{k: v for k, v in body.meta.items() if k not in protected}}
    if b.status == "parsed" and importer.meta_group_ids(b.exam_meta) != before:
        importer.rematch(db, b)
    db.commit()
    return batch_json(b)


class RowEdit(BaseModel):
    changes: dict


@router.put("/{bid}/rows/{rid}")
def edit_row(bid: str, rid: str, body: RowEdit, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    r = db.get(ImportRow, rid)
    if not r or r.batch_id != b.id:
        raise HTTPException(404, "Satır bulunamadı.")
    r = importer.update_row(db, b, r, body.changes)
    return {"row": row_json(r), "summary": b.summary}


class DecisionIn(BaseModel):
    decision: str
    student_id: str | None = None


@router.post("/{bid}/rows/{rid}/decision")
def decide(bid: str, rid: str, body: DecisionIn, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    r = db.get(ImportRow, rid)
    if not r or r.batch_id != b.id:
        raise HTTPException(404, "Satır bulunamadı.")
    r = importer.set_decision(db, b, r, body.decision, body.student_id, user.id)
    return {"row": row_json(r), "summary": b.summary}


class BulkIn(BaseModel):
    row_ids: list[str]
    decision: str


@router.post("/{bid}/bulk-decision")
def bulk(bid: str, body: BulkIn, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    """Toplu karar: yalnızca 'new', 'skip', 'later' ve aday listesinde tek öneri olan satırlarda değil – eşleştirme toplu yapılamaz."""
    if body.decision not in ("new", "skip", "later"):
        raise HTTPException(400, "Toplu işlemde yalnızca yeni öğrenci, atla veya sonra incele seçilebilir.")
    b = _batch(db, user, bid)
    done, failed = 0, []
    for rid in body.row_ids:
        r = db.get(ImportRow, rid)
        if not r or r.batch_id != b.id:
            continue
        try:
            importer.set_decision(db, b, r, body.decision, None, user.id)
            done += 1
        except HTTPException as e:
            failed.append({"row": r.row_index + 1, "error": e.detail})
    return {"done": done, "failed": failed, "summary": b.summary}


class MappingIn(BaseModel):
    columns: list[str]


@router.post("/{bid}/mapping")
def mapping(bid: str, body: MappingIn, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    if b.status != "needs_mapping":
        raise HTTPException(409, "Bu aktarım sütun eşleştirmesi beklemiyor.")
    importer.apply_mapping(db, b, body.columns)
    return get_batch(bid, user, db)


def _run_alerts(student_ids: list[str]):
    with SessionLocal() as db:
        alert_service.run_for_students(db, student_ids)


@router.post("/{bid}/commit")
def commit(bid: str, request: Request, background: BackgroundTasks, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    res = importer.commit_batch(db, b, user.id)
    audit.log(db, user.id, "commit", "import_batch", b.id, after={k: v for k, v in res.items() if k != "affected_students"}, request=request)
    db.commit()
    background.add_task(_run_alerts, res["affected_students"])
    return {k: v for k, v in res.items() if k != "affected_students"}


@router.post("/{bid}/rollback")
def rollback(bid: str, request: Request, background: BackgroundTasks, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    affected = list(db.execute(select(ImportRow.student_id).where(ImportRow.batch_id == b.id, ImportRow.decision == "match")).scalars())
    res = importer.rollback_batch(db, b)
    audit.log(db, user.id, "rollback", "import_batch", b.id, after=res, request=request)
    db.commit()
    background.add_task(_run_alerts, [a for a in affected if a])
    return res


@router.post("/{bid}/discard")
def discard(bid: str, request: Request, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    if b.status not in ("parsed", "needs_mapping", "failed"):
        raise HTTPException(409, "Kaydedilmiş aktarım silinemez; önce geri alın.")
    b.status = "discarded"
    audit.log(db, user.id, "discard", "import_batch", b.id, request=request)
    db.commit()
    return {"ok": True}


@router.get("/{bid}/pages/{page}.png")
def page_image(bid: str, page: int, highlight: str | None = None, user: User = Depends(require("imports.manage")), db: Session = Depends(get_db)):
    b = _batch(db, user, bid)
    if not b.storage_path:
        raise HTTPException(404, "Dosya saklanmamış.")
    try:
        doc = fitz.open(b.storage_path)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(404, "PDF dosyası bulunamadı (saklama süresi dolmuş olabilir).") from e
    if page < 1 or page > doc.page_count:
        raise HTTPException(404, "Sayfa yok.")
    p = doc[page - 1]
    if highlight:
        try:
            x0, y0, x1, y1 = [float(v) for v in highlight.split(",")]
            annot = p.add_rect_annot(fitz.Rect(x0 - 3, y0 - 2, x1 + 3, y1 + 2))
            annot.set_colors(stroke=(0.31, 0.27, 0.9), fill=(0.31, 0.27, 0.9))
            annot.set_opacity(0.25)
            annot.update()
        except ValueError:
            pass
    pix = p.get_pixmap(dpi=110)
    return Response(pix.tobytes("png"), media_type="image/png", headers={"Cache-Control": "private, max-age=60"})
