from datetime import UTC, date, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal, get_db
from app.core.deps import accessible_center_ids, allowed_subject_codes, require, student_scope
from app.models import Exam, ExamResult, ImportBatch, SchoolClass, Student, User
from app.services import alerts as alert_service
from app.services import analytics, audit
from app.services.excel import workbook_bytes

router = APIRouter(prefix="/exams", tags=["exams"])


def _exam(db: Session, user: User, eid: str, include_deleted: bool = False) -> Exam:
    e = db.get(Exam, eid)
    allowed = accessible_center_ids(db, user)
    if not e or (e.deleted_at and not include_deleted) or (allowed is not None and e.center_id not in allowed):
        raise HTTPException(404, "Sınav bulunamadı.")
    return e


def exam_json(e: Exam, stat=None) -> dict:
    return {"id": e.id, "name": e.name, "exam_type_id": e.exam_type_id, "exam_type": e.exam_type.code, "publisher": e.publisher.name if e.publisher else None,
            "academic_year_id": e.academic_year_id, "academic_year": e.academic_year.name, "center_id": e.center_id, "center": e.center.name,
            "group_id": e.group_id, "group": e.group.name if e.group else None, "class_id": e.class_id, "grade_label": e.grade_label,
            "exam_date": e.exam_date.isoformat(), "description": e.description, "wrong_divisor": e.wrong_divisor,
            "clamp_negative_subject_net": e.clamp_negative_subject_net, "has_expected_list": e.has_expected_list,
            "subjects": analytics.exam_subject_list(e), "deleted_at": e.deleted_at.isoformat() if e.deleted_at else None,
            **({"n": stat.n, "mean": analytics.r2(stat.mean), "score_mean": analytics.r2(stat.score_mean)} if stat else {})}


def visible_student_ids(db: Session, user: User) -> set[str] | None:
    if user.role.scope == "all":
        return None
    return set(db.execute(select(Student.id).where(student_scope(db, user))).scalars())


@router.get("")
def list_exams(exam_type_id: int | None = None, center_id: int | None = None, academic_year_id: int | None = None, deleted: bool = False,
               user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    q = select(Exam).where(Exam.deleted_at.is_not(None) if deleted else Exam.deleted_at.is_(None))
    allowed = accessible_center_ids(db, user)
    if allowed is not None:
        q = q.where(Exam.center_id.in_(allowed or {-1}))
    if exam_type_id:
        q = q.where(Exam.exam_type_id == exam_type_id)
    if center_id:
        q = q.where(Exam.center_id == center_id)
    if academic_year_id:
        q = q.where(Exam.academic_year_id == academic_year_id)
    exams = db.execute(q.order_by(Exam.exam_date.desc(), Exam.created_at.desc())).scalars().all()
    stats = analytics.load_exam_stats(db, [e.id for e in exams])
    return [exam_json(e, stats.get(e.id)) for e in exams]


@router.get("/{eid}")
def get_exam(eid: str, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    e = _exam(db, user, eid)
    vis = visible_student_ids(db, user)
    d = analytics.exam_detail_stats(db, e, vis)
    allowed_subj = allowed_subject_codes(user)
    if allowed_subj is not None:
        d["subjects"] = [s for s in d["subjects"] if s["code"] in allowed_subj]
        for r in d["ranking"]:
            r["subjects"] = {c: v for c, v in r["subjects"].items() if c in allowed_subj}
    names = {s.id: s for s in db.execute(select(Student).where(Student.id.in_([r["student_id"] for r in d["ranking"]]))).scalars()}
    classes = {c.id: c.name for c in db.execute(select(SchoolClass)).scalars()}
    raw_groups = dict(db.execute(select(ExamResult.student_id, ExamResult.raw_group_label).where(ExamResult.exam_id == e.id)).all())
    for r in d["ranking"]:
        st = names.get(r["student_id"])
        r["full_name"] = st.full_name if st else "—"
        r["class"] = classes.get(r["class_id"]) or raw_groups.get(r["student_id"])
    # sınıf karşılaştırması: sınıf yoksa PDF'deki grup etiketine göre
    groups: dict[str, list[float]] = {}
    for sid, r in analytics.load_exam_stats(db, [e.id])[e.id].results.items():
        label = classes.get(r.class_id) or raw_groups.get(sid) or "Belirtilmemiş"
        if r.net is not None:
            groups.setdefault(label, []).append(r.net)
    d["class_comparison"] = sorted([{"label": k, "n": len(v), "mean": round(sum(v) / len(v), 2)} for k, v in groups.items()], key=lambda x: x["label"])
    d["bands"] = analytics.success_bands(analytics.load_exam_stats(db, [e.id])[e.id].nets_sorted, e)
    batch = db.execute(select(ImportBatch).where(ImportBatch.exam_id == e.id)).scalars().first()
    return {"exam": exam_json(e), "stats": d, "import_batch_id": batch.id if batch else None,
            "averages_check": (batch.parse_report or {}).get("averages_check") if batch else None}


class ExamUpdate(BaseModel):
    name: str
    exam_date: date
    description: str | None = None
    grade_label: str | None = None


@router.put("/{eid}")
def update_exam(eid: str, body: ExamUpdate, request: Request, user: User = Depends(require("exams.manage")), db: Session = Depends(get_db)):
    e = _exam(db, user, eid)
    before = {"name": e.name, "exam_date": e.exam_date, "description": e.description}
    for k, v in body.model_dump().items():
        setattr(e, k, v)
    audit.log(db, user.id, "update", "exam", eid, before=before, after=body.model_dump(), request=request)
    db.commit()
    return {"ok": True}


def _rerun_for_exam(exam_id: str):
    with SessionLocal() as db:
        ids = list(db.execute(select(ExamResult.student_id).where(ExamResult.exam_id == exam_id)).scalars())
        alert_service.run_for_students(db, ids)


@router.delete("/{eid}")
def delete_exam(eid: str, request: Request, background: BackgroundTasks, user: User = Depends(require("exams.manage")), db: Session = Depends(get_db)):
    e = _exam(db, user, eid)
    e.deleted_at = datetime.now(UTC)
    audit.log(db, user.id, "delete", "exam", eid, request=request)
    db.commit()
    background.add_task(_rerun_for_exam, eid)
    return {"ok": True}


@router.post("/{eid}/restore")
def restore_exam(eid: str, request: Request, background: BackgroundTasks, user: User = Depends(require("exams.manage")), db: Session = Depends(get_db)):
    e = _exam(db, user, eid, include_deleted=True)
    e.deleted_at = None
    audit.log(db, user.id, "restore", "exam", eid, request=request)
    db.commit()
    background.add_task(_rerun_for_exam, eid)
    return {"ok": True}


@router.get("/{eid}/export.xlsx")
def export_exam(eid: str, request: Request, user: User = Depends(require("reports.create")), db: Session = Depends(get_db)):
    data = get_exam(eid, user, db)
    subs = data["stats"]["subjects"]
    header = ["Sıra", "Öğrenci", "Sınıf/Grup"] + [f"{s['name']} {m}" for s in subs for m in ("D", "Y", "B", "Net", "%")] + ["Toplam net", "Puan", "Yüzdelik"]
    rows = []
    for r in data["stats"]["ranking"]:
        row = [r["rank"], r["full_name"], r["class"]]
        for s in subs:
            v = r["subjects"].get(s["code"], {})
            row += [v.get("correct"), v.get("wrong"), v.get("blank"), v.get("net"), v.get("percent")]
        row += [r["net"], r["score"], r["percentile"]]
        rows.append(row)
    audit.log(db, user.id, "export", "exam", eid, request=request)
    db.commit()
    return Response(workbook_bytes([("Sonuçlar", header, rows)]), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="sinav-sonuclari.xlsx"'})


@router.get("/compare/two")
def compare(a: str, b: str, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    """İki sınavın karşılaştırması; ayrıca yalnızca her ikisine katılan öğrenciler üzerinden karşılaştırma."""
    ea, eb = _exam(db, user, a), _exam(db, user, b)
    if ea.exam_type_id != eb.exam_type_id:
        raise HTTPException(400, "Farklı türdeki sınavlar karşılaştırılamaz.")
    st = analytics.load_exam_stats(db, [a, b])
    sa, sb = st[a], st[b]
    common = [s for s in sa.results if s in sb.results and sa.results[s].net is not None and sb.results[s].net is not None]

    def mean(xs):
        return round(sum(xs) / len(xs), 2) if xs else None

    subjects = []
    for code, v in sb.subject_means.items():
        va = sa.subject_means.get(code)
        subjects.append({"code": code, "name": v["name"], "a": analytics.r2(va["percent"]) if va else None, "b": analytics.r2(v["percent"])})
    return {"a": exam_json(ea, sa), "b": exam_json(eb, sb), "subjects": subjects,
            "common": {"n": len(common), "mean_a": mean([sa.results[s].net for s in common]), "mean_b": mean([sb.results[s].net for s in common])}}
