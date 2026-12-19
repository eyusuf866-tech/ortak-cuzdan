from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.common import current_enrollment, current_year_id, default_exam_type, num, student_brief, student_full
from app.core.db import SessionLocal, get_db
from app.core.deps import allowed_subject_codes, ensure_student_access, require, student_scope, user_perms
from app.models import (
    AcademicYear,
    Alert,
    Center,
    Exam,
    ExamParticipant,
    ExamResult,
    Group,
    GuidanceNote,
    MeetingPeriod,
    ParentMeeting,
    SchoolClass,
    Student,
    StudentAlias,
    StudentEnrollment,
    StudentGoal,
    User,
)
from app.services import alerts as alert_service
from app.services import analytics, audit
from app.services.excel import STUDENT_TEMPLATE, read_student_sheet, student_template, workbook_bytes
from app.services.textnorm import normalize_name, search_key, split_name, tr_title

router = APIRouter(prefix="/students", tags=["students"])

MEETING_STATUSES = {"planlandi": "Planlandı", "gorusuldu": "Görüşüldü", "ulasilamadi": "Ulaşılamadı", "tekrar_aranacak": "Tekrar aranacak",
                    "takip_gerekiyor": "Takip gerekiyor", "tamamlandi": "Tamamlandı"}


def _rerun(ids: list[str]):
    with SessionLocal() as db:
        alert_service.run_for_students(db, ids)


# ------------------------------------------------------------------ liste / arama
@router.get("/search")
def search(q: str = Query(min_length=1), user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    key = normalize_name(q)
    if not key:
        return []
    rows = db.execute(select(Student).where(Student.deleted_at.is_(None), student_scope(db, user),
                                            or_(Student.search_text.contains(key), Student.normalized_name.contains(key), Student.student_no == q.strip()))
                      .order_by(Student.full_name).limit(10)).scalars().all()
    return [student_brief(s) for s in rows]


@router.get("")
def list_students(
    q: str | None = None, center_id: int | None = None, group_id: int | None = None, class_id: int | None = None, academic_year_id: int | None = None,
    exam_type_id: int | None = None, net_min: float | None = None, net_max: float | None = None, score_min: float | None = None,
    score_max: float | None = None, trend: str | None = None, participation: str | None = None, alert_level: str | None = None,
    guidance: str | None = None, status: str = "active", advisor_id: str | None = None,
    user: User = Depends(require("students.view")), db: Session = Depends(get_db),
):
    et = default_exam_type(db, exam_type_id)
    query = select(Student).where(student_scope(db, user))
    if status == "deleted":
        query = query.where(Student.deleted_at.is_not(None))
    else:
        query = query.where(Student.deleted_at.is_(None))
        if status == "active":
            query = query.where(Student.is_active.is_(True))
    if q:
        key = normalize_name(q)
        query = query.where(or_(Student.search_text.contains(key), Student.student_no == q.strip(),
                                Student.id.in_(select(StudentEnrollment.student_id).join(SchoolClass, SchoolClass.id == StudentEnrollment.class_id)
                                               .where(SchoolClass.name.ilike(f"%{q.strip()}%"))),
                                Student.id.in_(select(StudentEnrollment.student_id).join(Group, Group.id == StudentEnrollment.group_id)
                                               .where(Group.name.ilike(f"%{q.strip()}%")))))
    enr_conds = []
    if center_id:
        enr_conds.append(StudentEnrollment.center_id == center_id)
    if group_id:
        enr_conds.append(StudentEnrollment.group_id == group_id)
    if class_id:
        enr_conds.append(StudentEnrollment.class_id == class_id)
    if academic_year_id:
        enr_conds.append(StudentEnrollment.academic_year_id == academic_year_id)
    if enr_conds:
        query = query.where(Student.id.in_(select(StudentEnrollment.student_id).where(*enr_conds)))
    if advisor_id:
        query = query.where(Student.advisor_id == advisor_id)
    students = db.execute(query.order_by(Student.full_name)).scalars().all()
    ids = [s.id for s in students]
    summ = analytics.bulk_student_summaries(db, ids, et.id)
    # son sınav (filtre kapsamındaki) – katılım durumu için
    lq = select(Exam).where(Exam.exam_type_id == et.id, Exam.deleted_at.is_(None))
    if center_id:
        lq = lq.where(Exam.center_id == center_id)
    if academic_year_id:
        lq = lq.where(Exam.academic_year_id == academic_year_id)
    last_exam = db.execute(lq.order_by(Exam.exam_date.desc(), Exam.created_at.desc()).limit(1)).scalars().first()
    attended_last = set(db.execute(select(ExamResult.student_id).where(ExamResult.exam_id == last_exam.id)).scalars()) if last_exam else set()
    alert_rows = db.execute(select(Alert.student_id, Alert.level).where(Alert.student_id.in_(ids), Alert.is_active.is_(True), Alert.exam_type_id == et.id)).all() if ids else []
    alerts: dict[str, str] = {}
    for sid, lvl in alert_rows:
        if sid not in alerts or alert_service.LEVEL_ORDER[lvl] < alert_service.LEVEL_ORDER[alerts[sid]]:
            alerts[sid] = lvl
    open_alert = set(db.execute(select(Alert.student_id).where(Alert.student_id.in_(ids), Alert.is_active.is_(True), Alert.reviewed.is_(False),
                                                                Alert.level.in_(["red", "orange"]))).scalars()) if ids else set()
    recent_meet = set(db.execute(select(ParentMeeting.student_id).where(ParentMeeting.student_id.in_(ids),
                                                                         ParentMeeting.meeting_date >= date.today() - timedelta(days=45))).scalars()) if ids else set()
    out = []
    for s in students:
        x = summ[s.id]
        g_status = "takip_gerekli" if s.id in open_alert else ("gorusuldu" if s.id in recent_meet else "normal")
        row = {**student_brief(s, academic_year_id), **x, "alert_level": alerts.get(s.id), "guidance_status": g_status,
               "attended_last": (s.id in attended_last) if last_exam else None}
        if net_min is not None and (x["last_net"] is None or x["last_net"] < net_min):
            continue
        if net_max is not None and (x["last_net"] is None or x["last_net"] > net_max):
            continue
        if score_min is not None and (x["last_score"] is None or x["last_score"] < score_min):
            continue
        if score_max is not None and (x["last_score"] is None or x["last_score"] > score_max):
            continue
        if trend and x["trend"] != trend:
            continue
        if participation == "attended" and not row["attended_last"] or participation == "absent" and row["attended_last"] is not False:
            continue
        if alert_level == "any" and not row["alert_level"] or alert_level and alert_level != "any" and row["alert_level"] != alert_level:
            continue
        if guidance and g_status != guidance:
            continue
        out.append(row)
    return {"exam_type": {"id": et.id, "code": et.code, "name": et.name},
            "last_exam": {"id": last_exam.id, "name": last_exam.name, "date": last_exam.exam_date.isoformat()} if last_exam else None, "students": out}


@router.get("/export.xlsx")
def export(request: Request, user: User = Depends(require("reports.create")), db: Session = Depends(get_db)):
    params = dict(request.query_params)
    ints = {"center_id", "group_id", "class_id", "academic_year_id", "exam_type_id"}
    floats = {"net_min", "net_max", "score_min", "score_max"}
    strs = {"q", "trend", "participation", "alert_level", "guidance", "status", "advisor_id"}
    kw: dict = {}
    try:
        for k, v in params.items():
            if v == "":
                continue
            if k in ints:
                kw[k] = int(v)
            elif k in floats:
                kw[k] = float(v)
            elif k in strs:
                kw[k] = v
    except ValueError as e:
        raise HTTPException(400, "Geçersiz filtre değeri.") from e
    data = list_students(**kw, user=user, db=db)
    header = ["Öğrenci", "Öğrenci No", "Merkez", "Grup", "Sınıf", "Danışman", "Sınav sayısı", "Son net", "Ortalama net", "En yüksek net", "Son puan",
              "Son değişim", "Toplam değişim", "Uyarı", "Rehberlik durumu"]
    rows = [[s["full_name"], s["student_no"], s["center"], s["group"], s["class"], s["advisor"], s["exam_count"], s["last_net"], s["mean_net"], s["max_net"],
             s["last_score"], s["change"], s["change_total"], {"red": "Kırmızı", "orange": "Turuncu", "yellow": "Sarı", "green": "Yeşil"}.get(s["alert_level"], ""),
             s["guidance_status"]] for s in data["students"]]
    audit.log(db, user.id, "export", "students", None, after={"count": len(rows), "filters": params}, request=request)
    db.commit()
    return Response(workbook_bytes([(f"Öğrenciler {data['exam_type']['code']}", header, rows)]),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="ogrenciler.xlsx"'})


# ------------------------------------------------------------------ öğrenci CRUD
class StudentIn(BaseModel):
    full_name: str
    student_no: str | None = None
    student_no_verified: bool = False
    phone: str | None = None
    parent_name: str | None = None
    parent_phone: str | None = None
    advisor_id: str | None = None
    target_score: float | None = None
    target_net: float | None = None
    target_school: str | None = None
    notes: str | None = None
    is_active: bool = True


class EnrollmentIn(BaseModel):
    academic_year_id: int
    center_id: int
    group_id: int
    class_id: int | None = None
    field: str | None = None
    is_active: bool = True
    start_date: date | None = None
    end_date: date | None = None


class StudentCreate(StudentIn):
    enrollment: EnrollmentIn | None = None


def _apply_student(st: Student, body: StudentIn):
    full = " ".join(body.full_name.split())
    if len(full) < 3:
        raise HTTPException(400, "Ad soyad gerekli.")
    st.full_name = full
    st.first_name, st.last_name = split_name(full)
    st.normalized_name = normalize_name(full)
    st.student_no = (body.student_no or "").strip() or None
    st.student_no_verified = bool(body.student_no_verified and st.student_no)
    st.search_text = search_key(full, st.student_no)
    for k in ("phone", "parent_name", "parent_phone", "advisor_id", "target_school", "notes", "is_active"):
        setattr(st, k, getattr(body, k))
    st.target_score = body.target_score
    st.target_net = body.target_net


@router.post("")
def create_student(body: StudentCreate, request: Request, user: User = Depends(require("students.edit")), db: Session = Depends(get_db)):
    st = Student(first_name="", last_name="", full_name="", normalized_name="")
    _apply_student(st, body)
    db.add(st)
    db.flush()
    if body.enrollment:
        db.add(StudentEnrollment(student_id=st.id, **body.enrollment.model_dump()))
    audit.log(db, user.id, "create", "student", st.id, after=body.model_dump(exclude={"phone", "parent_phone"}), request=request)
    db.commit()
    return {"id": st.id}


@router.get("/{sid}")
def get_student(sid: str, exam_type_id: int | None = None, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid, include_deleted="students.delete" in user_perms(user))
    types = db.execute(select(Exam.exam_type_id).join(ExamResult, ExamResult.exam_id == Exam.id).where(ExamResult.student_id == sid, Exam.deleted_at.is_(None)).distinct()).scalars().all()
    if exam_type_id is None and types:
        exam_type_id = types[0]
    et = default_exam_type(db, exam_type_id)
    ids = analytics.student_exam_ids(db, sid, et.id)
    stats = analytics.load_exam_stats(db, ids)
    series = analytics.student_series(db, sid, et.id, stats)
    allowed = allowed_subject_codes(user)
    if allowed is not None:
        for s in series:
            s["subjects"] = {c: v for c, v in s["subjects"].items() if c in allowed}
    m = analytics.student_metrics(db, st, et.id, series=series, stats=stats)
    # sınıf ortalaması serisi zaten series içinde; sıralama değişimi
    alerts = db.execute(select(Alert).where(Alert.student_id == sid, Alert.is_active.is_(True)).order_by(Alert.created_at.desc())).scalars().all()
    d = student_full(st)
    if "guidance.edit" not in user_perms(user) and user.role.code == "branch":
        d.pop("phone"), d.pop("parent_phone"), d.pop("parent_name")
    return {"student": d, "exam_type": {"id": et.id, "code": et.code, "name": et.name}, "exam_types_taken": types, "series": series, "metrics": m,
            "alerts": [alert_json(a) for a in alerts]}


def alert_json(a: Alert) -> dict:
    return {"id": a.id, "student_id": a.student_id, "rule_code": a.rule_code, "level": a.level, "level_label": alert_service.LEVEL_LABEL[a.level],
            "title": a.title, "reason": a.reason, "data": a.data, "suggested_action": a.suggested_action, "responsible_id": a.responsible_id,
            "exam_id": a.exam_id, "reviewed": a.reviewed, "reviewed_at": a.reviewed_at.isoformat() if a.reviewed_at else None, "review_note": a.review_note,
            "follow_up_date": a.follow_up_date.isoformat() if a.follow_up_date else None, "created_at": a.created_at.isoformat() if a.created_at else None,
            "is_active": a.is_active, "exam_type_id": a.exam_type_id}


@router.put("/{sid}")
def update_student(sid: str, body: StudentIn, request: Request, user: User = Depends(require("students.edit")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid)
    before = student_full(st)
    _apply_student(st, body)
    audit.log(db, user.id, "update", "student", sid, before={k: before[k] for k in body.model_dump() if k in before},
              after=body.model_dump(), request=request)
    db.commit()
    return {"ok": True}


@router.delete("/{sid}")
def soft_delete(sid: str, request: Request, user: User = Depends(require("students.delete")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid)
    st.deleted_at = datetime.now(UTC)
    audit.log(db, user.id, "delete", "student", sid, request=request)
    db.commit()
    return {"ok": True}


@router.post("/{sid}/restore")
def restore(sid: str, request: Request, user: User = Depends(require("students.delete")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid, include_deleted=True)
    st.deleted_at = None
    audit.log(db, user.id, "restore", "student", sid, request=request)
    db.commit()
    return {"ok": True}


@router.delete("/{sid}/purge")
def purge(sid: str, request: Request, user: User = Depends(require("students.purge")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid, include_deleted=True)
    if not st.deleted_at:
        raise HTTPException(400, "Kalıcı silmeden önce öğrenci silinmiş (çöp kutusunda) olmalı.")
    audit.log(db, user.id, "purge", "student", sid, before={"full_name": "***"}, request=request)
    db.delete(st)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ kayıtlar (sınıf değişikliği geçmişi bozmaz)
@router.post("/{sid}/enrollments")
def add_enrollment(sid: str, body: EnrollmentIn, request: Request, user: User = Depends(require("students.edit")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    e = StudentEnrollment(student_id=sid, **body.model_dump())
    db.add(e)
    try:
        db.flush()
    except IntegrityError as ex:
        db.rollback()
        raise HTTPException(409, "Bu yıl, merkez ve grup için kayıt zaten var; mevcut kaydı düzenleyin.") from ex
    audit.log(db, user.id, "create", "enrollment", e.id, after=body.model_dump(), request=request)
    db.commit()
    return {"id": e.id}


@router.put("/{sid}/enrollments/{eid}")
def update_enrollment(sid: str, eid: int, body: EnrollmentIn, request: Request, user: User = Depends(require("students.edit")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    e = db.get(StudentEnrollment, eid)
    if not e or e.student_id != sid:
        raise HTTPException(404, "Kayıt bulunamadı.")
    before = {"class_id": e.class_id, "group_id": e.group_id, "center_id": e.center_id, "field": e.field}
    for k, v in body.model_dump().items():
        setattr(e, k, v)
    audit.log(db, user.id, "update", "enrollment", eid, before=before, after=body.model_dump(), request=request)
    db.commit()
    return {"ok": True, "note": "Geçmiş sınav sonuçları sınav tarihindeki sınıf bilgisini korur."}


@router.delete("/{sid}/aliases/{aid}")
def delete_alias(sid: str, aid: int, request: Request, user: User = Depends(require("students.merge")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    a = db.get(StudentAlias, aid)
    if not a or a.student_id != sid:
        raise HTTPException(404, "Kayıt bulunamadı.")
    audit.log(db, user.id, "delete", "student_alias", aid, before={"alias": a.alias_raw}, request=request)
    db.delete(a)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ birleştirme / ayırma
class MergeIn(BaseModel):
    source_id: str


@router.post("/{sid}/merge")
def merge(sid: str, body: MergeIn, request: Request, background: BackgroundTasks, user: User = Depends(require("students.merge")), db: Session = Depends(get_db)):
    target = ensure_student_access(db, user, sid)
    source = ensure_student_access(db, user, body.source_id)
    if target.id == source.id:
        raise HTTPException(400, "Aynı öğrenci seçildi.")
    t_exams = set(db.execute(select(ExamResult.exam_id).where(ExamResult.student_id == target.id)).scalars())
    s_results = db.execute(select(ExamResult).where(ExamResult.student_id == source.id)).scalars().all()
    clash = [r for r in s_results if r.exam_id in t_exams]
    if clash:
        raise HTTPException(409, f"İki öğrencinin aynı sınavda ({len(clash)} sınav) sonucu var; bunlar farklı öğrenciler olabilir. Birleştirme yapılmadı.")
    moved = [r.id for r in s_results]
    db.execute(update(ExamResult).where(ExamResult.student_id == source.id).values(student_id=target.id))
    db.execute(update(ExamParticipant).where(ExamParticipant.student_id == source.id, ExamParticipant.exam_id.not_in(t_exams or {"-"})).values(student_id=target.id))
    for model in (GuidanceNote, ParentMeeting, StudentGoal):
        db.execute(update(model).where(model.student_id == source.id).values(student_id=target.id))
    db.execute(delete(Alert).where(Alert.student_id == source.id))
    t_keys = {(e.academic_year_id, e.center_id, e.group_id) for e in target.enrollments}
    for e in list(source.enrollments):
        if (e.academic_year_id, e.center_id, e.group_id) not in t_keys:
            e.student_id = target.id
    existing_alias = {a.alias_normalized for a in target.aliases}
    for a in list(source.aliases):
        if a.alias_normalized not in existing_alias and a.alias_normalized != target.normalized_name:
            db.add(StudentAlias(student_id=target.id, alias_raw=a.alias_raw, alias_normalized=a.alias_normalized, source="merge", confirmed_by=user.id))
            existing_alias.add(a.alias_normalized)
    if source.normalized_name != target.normalized_name and source.normalized_name not in existing_alias:
        db.add(StudentAlias(student_id=target.id, alias_raw=source.full_name, alias_normalized=source.normalized_name, source="merge", confirmed_by=user.id))
    source.deleted_at = datetime.now(UTC)
    source.notes = ((source.notes or "") + f"\n[{date.today().isoformat()}] {target.id} kaydıyla birleştirildi.").strip()
    audit.log(db, user.id, "merge", "student", target.id, before={"source_id": source.id}, after={"moved_results": moved}, request=request)
    db.commit()
    background.add_task(_rerun, [target.id])
    return {"moved_results": len(moved)}


class SplitIn(BaseModel):
    result_ids: list[str]
    new_full_name: str


@router.post("/{sid}/split")
def split(sid: str, body: SplitIn, request: Request, background: BackgroundTasks, user: User = Depends(require("students.merge")), db: Session = Depends(get_db)):
    """Yanlış birleştirilmiş kayıtları ayırır: seçilen sınav sonuçları yeni bir öğrenciye taşınır."""
    st = ensure_student_access(db, user, sid)
    results = db.execute(select(ExamResult).where(ExamResult.id.in_(body.result_ids), ExamResult.student_id == sid)).scalars().all()
    if not results or len(results) != len(set(body.result_ids)):
        raise HTTPException(400, "Seçilen sonuçlar bu öğrenciye ait değil.")
    new = Student(first_name="", last_name="", full_name="", normalized_name="")
    _apply_student(new, StudentIn(full_name=tr_title(body.new_full_name)))
    db.add(new)
    db.flush()
    for e in st.enrollments:
        if any(r.center_id == e.center_id for r in results):
            db.add(StudentEnrollment(student_id=new.id, academic_year_id=e.academic_year_id, center_id=e.center_id, group_id=e.group_id, class_id=e.class_id, field=e.field))
            break
    exam_ids = [r.exam_id for r in results]
    for r in results:
        r.student_id = new.id
    db.execute(update(ExamParticipant).where(ExamParticipant.student_id == sid, ExamParticipant.exam_id.in_(exam_ids)).values(student_id=new.id))
    db.execute(delete(Alert).where(Alert.student_id == sid))
    nn = normalize_name(body.new_full_name)
    db.execute(delete(StudentAlias).where(StudentAlias.student_id == sid, StudentAlias.alias_normalized == nn))
    audit.log(db, user.id, "split", "student", sid, after={"new_student_id": new.id, "results": body.result_ids}, request=request)
    db.commit()
    background.add_task(_rerun, [sid, new.id])
    return {"new_student_id": new.id}


@router.get("/{sid}/results")
def results(sid: str, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    rows = db.execute(select(ExamResult).join(Exam).where(ExamResult.student_id == sid, Exam.deleted_at.is_(None)).order_by(Exam.exam_date)).scalars().all()
    return [{"id": r.id, "exam_id": r.exam_id, "exam_name": r.exam.name, "exam_type": r.exam.exam_type.code, "exam_date": r.exam.exam_date.isoformat(),
             "raw_name": r.raw_name, "net": num(r.raw_total_net), "score": num(r.raw_score), "center": r.exam.center.name, "group_label": r.raw_group_label,
             "source_page": r.source_page, "validation": r.validation} for r in rows]


# ------------------------------------------------------------------ hedefler
class GoalIn(BaseModel):
    exam_type_id: int
    subject_id: int | None = None
    target_net: float | None = None
    target_score: float | None = None
    target_date: date | None = None
    description: str | None = None
    status: str = "active"


@router.get("/{sid}/goals")
def goals(sid: str, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    rows = db.execute(select(StudentGoal).where(StudentGoal.student_id == sid).order_by(StudentGoal.created_at.desc())).scalars().all()
    return [{"id": g.id, "exam_type_id": g.exam_type_id, "subject_id": g.subject_id, "target_net": num(g.target_net), "target_score": num(g.target_score),
             "target_date": g.target_date.isoformat() if g.target_date else None, "description": g.description, "status": g.status,
             "created_at": g.created_at.isoformat() if g.created_at else None} for g in rows]


@router.post("/{sid}/goals")
def add_goal(sid: str, body: GoalIn, request: Request, background: BackgroundTasks, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    if body.target_net is None and body.target_score is None:
        raise HTTPException(400, "Hedef net veya hedef puan girin.")
    if body.status == "active" and body.subject_id is None:
        db.execute(update(StudentGoal).where(StudentGoal.student_id == sid, StudentGoal.exam_type_id == body.exam_type_id, StudentGoal.subject_id.is_(None),
                                             StudentGoal.status == "active").values(status="replaced"))
    g = StudentGoal(student_id=sid, created_by=user.id, **body.model_dump())
    db.add(g)
    db.flush()
    audit.log(db, user.id, "create", "goal", g.id, after=body.model_dump(), request=request)
    db.commit()
    background.add_task(_rerun, [sid])
    return {"id": g.id}


@router.put("/{sid}/goals/{gid}")
def update_goal(sid: str, gid: int, body: GoalIn, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    g = db.get(StudentGoal, gid)
    if not g or g.student_id != sid:
        raise HTTPException(404, "Hedef bulunamadı.")
    for k, v in body.model_dump().items():
        setattr(g, k, v)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ rehberlik notları
class NoteIn(BaseModel):
    note: str
    category: str = "genel"


@router.get("/{sid}/notes")
def notes(sid: str, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    if user.role.code == "branch":
        return []
    rows = db.execute(select(GuidanceNote).where(GuidanceNote.student_id == sid).order_by(GuidanceNote.created_at.desc())).scalars().all()
    return [{"id": n.id, "note": n.note, "category": n.category, "author": n.author.full_name if n.author else None, "author_id": n.author_id,
             "created_at": n.created_at.isoformat() if n.created_at else None} for n in rows]


@router.post("/{sid}/notes")
def add_note(sid: str, body: NoteIn, request: Request, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    if not body.note.strip():
        raise HTTPException(400, "Not boş olamaz.")
    n = GuidanceNote(student_id=sid, author_id=user.id, note=body.note.strip(), category=body.category)
    db.add(n)
    db.flush()
    audit.log(db, user.id, "create", "guidance_note", n.id, request=request)
    db.commit()
    return {"id": n.id}


@router.delete("/{sid}/notes/{nid}")
def delete_note(sid: str, nid: int, request: Request, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    ensure_student_access(db, user, sid)
    n = db.get(GuidanceNote, nid)
    if not n or n.student_id != sid:
        raise HTTPException(404, "Not bulunamadı.")
    if n.author_id != user.id and user.role.scope != "all":
        raise HTTPException(403, "Yalnızca kendi notunuzu silebilirsiniz.")
    audit.log(db, user.id, "delete", "guidance_note", nid, before={"note": n.note}, request=request)
    db.delete(n)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ görüşmeler
class MeetingIn(BaseModel):
    meeting_date: date
    audience: str = "veli"
    channel: str = "telefon"
    status: str = "planlandi"
    note: str | None = None
    goals: str | None = None
    decisions: str | None = None
    follow_up_date: date | None = None
    period_id: int | None = None
    teacher_id: str | None = None


def meeting_json(m: ParentMeeting) -> dict:
    return {"id": m.id, "student_id": m.student_id, "period_id": m.period_id, "teacher_id": m.teacher_id, "teacher": m.teacher.full_name if m.teacher else None,
            "meeting_date": m.meeting_date.isoformat(), "audience": m.audience, "channel": m.channel, "status": m.status,
            "status_label": MEETING_STATUSES.get(m.status, m.status), "note": m.note, "goals": m.goals, "decisions": m.decisions,
            "follow_up_date": m.follow_up_date.isoformat() if m.follow_up_date else None, "academic_snapshot": m.academic_snapshot}


def _snapshot(db: Session, st: Student) -> dict:
    out = {}
    types = db.execute(select(Exam.exam_type_id).join(ExamResult, ExamResult.exam_id == Exam.id).where(ExamResult.student_id == st.id).distinct()).scalars().all()
    for t in types:
        s = analytics.bulk_student_summaries(db, [st.id], t)[st.id]
        out[str(t)] = {"last_net": s["last_net"], "last_exam_id": s["last_exam_id"], "last_exam_date": s["last_exam_date"], "exam_count": s["exam_count"]}
    return out


@router.get("/{sid}/meetings")
def meetings(sid: str, user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid)
    if user.role.code == "branch":
        return {"meetings": [], "since_last": None}
    rows = db.execute(select(ParentMeeting).where(ParentMeeting.student_id == sid).order_by(ParentMeeting.meeting_date.desc(), ParentMeeting.id.desc())).scalars().all()
    since = None
    done = [m for m in rows if m.status in ("gorusuldu", "tamamlandi", "takip_gerekiyor") and m.academic_snapshot]
    if done:
        prev = done[0]
        now = _snapshot(db, st)
        since = {"meeting_id": prev.id, "meeting_date": prev.meeting_date.isoformat(), "changes": []}
        for t, v in now.items():
            p = (prev.academic_snapshot or {}).get(t)
            if p and p.get("last_net") is not None and v["last_net"] is not None:
                since["changes"].append({"exam_type_id": int(t), "then": p["last_net"], "now": v["last_net"], "change": round(v["last_net"] - p["last_net"], 2),
                                         "new_exams": v["exam_count"] - p.get("exam_count", 0)})
    return {"meetings": [meeting_json(m) for m in rows], "since_last": since, "statuses": MEETING_STATUSES}


@router.post("/{sid}/meetings")
def add_meeting(sid: str, body: MeetingIn, request: Request, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid)
    if body.status not in MEETING_STATUSES:
        raise HTTPException(400, "Geçersiz görüşme durumu.")
    m = ParentMeeting(student_id=sid, **{**body.model_dump(), "teacher_id": body.teacher_id or user.id}, academic_snapshot=_snapshot(db, st))
    db.add(m)
    db.flush()
    audit.log(db, user.id, "create", "meeting", m.id, after={"status": body.status, "date": body.meeting_date}, request=request)
    db.commit()
    return meeting_json(m)


@router.put("/{sid}/meetings/{mid}")
def update_meeting(sid: str, mid: int, body: MeetingIn, request: Request, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    st = ensure_student_access(db, user, sid)
    m = db.get(ParentMeeting, mid)
    if not m or m.student_id != sid:
        raise HTTPException(404, "Görüşme bulunamadı.")
    if body.status not in MEETING_STATUSES:
        raise HTTPException(400, "Geçersiz görüşme durumu.")
    was_planned = m.status == "planlandi"
    for k, v in body.model_dump().items():
        if k == "teacher_id" and not v:
            continue
        setattr(m, k, v)
    if was_planned and body.status != "planlandi":
        m.academic_snapshot = _snapshot(db, st)
    audit.log(db, user.id, "update", "meeting", mid, after={"status": body.status}, request=request)
    db.commit()
    return meeting_json(m)


@router.get("/{sid}/whatsapp")
def whatsapp_text(sid: str, exam_type_id: int | None = None, user: User = Depends(require("guidance.edit")), db: Session = Depends(get_db)):
    """Veliye gönderilebilecek bilgilendirme metni. Otomatik gönderim YAPILMAZ; yalnızca panoya kopyalanır."""
    st = ensure_student_access(db, user, sid)
    et = default_exam_type(db, exam_type_id)
    series = analytics.student_series(db, sid, et.id)
    from app.services.settings_service import get_setting

    inst = get_setting(db, "institution")["name"]
    if not series:
        return {"text": f"Sayın veli, {st.first_name} için henüz kayıtlı {et.code} deneme sonucu bulunmamaktadır. {inst}"}
    last = series[-1]

    def f(x):
        return "—" if x is None else f"{x:.2f}".replace(".", ",")

    parts = [f"Sayın veli, {st.first_name} {last['exam_date'][8:10]}.{last['exam_date'][5:7]}.{last['exam_date'][:4]} tarihli {last['exam_name']} denemesinde "
             f"{f(last['net'])} net" + (f" ({f(last['score'])} puan)" if last["score"] else "") + " yapmıştır."]
    if last["exam_mean"] is not None:
        parts.append(f"Kurum ortalaması {f(last['exam_mean'])} nettir.")
    if len(series) >= 2 and series[-2]["net"] is not None and last["net"] is not None:
        ch = last["net"] - series[-2]["net"]
        parts.append(f"Bir önceki denemeye göre {f(abs(ch))} net {'artış' if ch > 0 else 'düşüş' if ch < 0 else 'değişim'} vardır." if ch else "Bir önceki denemeyle aynı nettir.")
    subj = sorted(last["subjects"].values(), key=lambda v: -(v["percent"] or 0))
    if subj:
        parts.append(f"En yüksek başarı: {subj[0]['name']} (%{f(subj[0]['percent'])}).")
    parts.append(f"Bilgilerinize sunarız. {inst}")
    return {"text": " ".join(parts), "phone": st.parent_phone}


# ------------------------------------------------------------------ Excel ile toplu öğrenci
@router.get("/import/template.xlsx")
def template(user: User = Depends(require("students.edit"))):
    return Response(student_template(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="ogrenci-sablonu.xlsx"'})


def _resolve_sheet(db: Session, rows: list[dict], academic_year_id: int) -> list[dict]:
    centers = {normalize_name(c.name): c for c in db.execute(select(Center)).scalars()}
    groups = {normalize_name(g.name): g for g in db.execute(select(Group)).scalars()}
    classes = db.execute(select(SchoolClass).where(SchoolClass.academic_year_id == academic_year_id)).scalars().all()
    existing = db.execute(select(Student).where(Student.deleted_at.is_(None))).scalars().all()
    by_name: dict[tuple, list[Student]] = {}
    for s in existing:
        for e in s.enrollments:
            if e.academic_year_id == academic_year_id:
                by_name.setdefault((s.normalized_name, e.center_id), []).append(s)
    out = []
    for r in rows:
        res = {"row": r["_row"], "full_name": tr_title(" ".join(r.get("Ad Soyad", "").split())), "errors": [], "action": "create", "student_id": None, "data": r}
        if len(res["full_name"]) < 3:
            res["errors"].append("Ad soyad eksik.")
        c = centers.get(normalize_name(r.get("Merkez", "")))
        g = groups.get(normalize_name(r.get("Grup", "")))
        if not c:
            res["errors"].append("Merkez bulunamadı.")
        if not g:
            res["errors"].append("Grup bulunamadı.")
        cls = None
        if r.get("Sınıf") and c:
            cls = next((x for x in classes if x.center_id == c.id and normalize_name(x.name) == normalize_name(r["Sınıf"])), None)
            if not cls:
                res["warnings"] = [f"'{r['Sınıf']}' sınıfı bu merkezde tanımlı değil; oluşturulacak."]
        res.update({"center_id": c.id if c else None, "group_id": g.id if g else None, "class_id": cls.id if cls else None})
        if c:
            same = by_name.get((normalize_name(res["full_name"]), c.id), [])
            if len(same) == 1:
                res["action"], res["student_id"] = "update", same[0].id
            elif len(same) > 1:
                res["action"] = "skip"
                res["errors"].append("Bu merkezde aynı isimde birden fazla öğrenci var; Excel ile güncellenemez.")
        if res["errors"]:
            res["action"] = "skip"
        out.append(res)
    return out


@router.post("/import/preview")
async def import_preview(academic_year_id: int | None = None, file: UploadFile = File(...), user: User = Depends(require("students.edit")),
                         db: Session = Depends(get_db)):
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(413, "Dosya çok büyük.")
    try:
        rows = read_student_sheet(content)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"Excel okunamadı: {e}") from e
    year = academic_year_id or current_year_id(db)
    return {"academic_year_id": year, "rows": [{k: v for k, v in r.items() if k != "data"} | {"student_no": r["data"].get("Öğrenci No")} for r in _resolve_sheet(db, rows, year)]}


@router.post("/import/commit")
async def import_commit(request: Request, academic_year_id: int | None = None, file: UploadFile = File(...), user: User = Depends(require("students.edit")),
                        db: Session = Depends(get_db)):
    content = await file.read()
    rows = read_student_sheet(content)
    year = academic_year_id or current_year_id(db)
    if not db.get(AcademicYear, year):
        raise HTTPException(400, "Eğitim yılı bulunamadı.")
    resolved = _resolve_sheet(db, rows, year)
    created = updated = skipped = 0
    try:
        for r in resolved:
            if r["action"] == "skip":
                skipped += 1
                continue
            d = r["data"]
            if r["class_id"] is None and d.get("Sınıf"):
                cls = SchoolClass(center_id=r["center_id"], academic_year_id=year, group_id=r["group_id"], name=d["Sınıf"].strip(), field=d.get("Alan") or None)
                db.add(cls)
                db.flush()
                r["class_id"] = cls.id
            def fl(v):
                try:
                    return float(str(v).replace(",", ".")) if v not in (None, "") else None
                except ValueError:
                    return None
            body = StudentIn(full_name=r["full_name"], student_no=d.get("Öğrenci No") or None, phone=d.get("Telefon") or None, parent_name=d.get("Veli Adı") or None,
                             parent_phone=d.get("Veli Telefon") or None, target_net=fl(d.get("Hedef Net")), target_score=fl(d.get("Hedef Puan")),
                             target_school=d.get("Hedef Okul") or None)
            if r["action"] == "update":
                st = db.get(Student, r["student_id"])
                # Excel'de boş bırakılan alanlar mevcut bilgiyi silmez
                for fld in ("student_no", "phone", "parent_name", "parent_phone", "target_net", "target_score", "target_school"):
                    if getattr(body, fld) in (None, ""):
                        cur = getattr(st, fld)
                        setattr(body, fld, float(cur) if fld.startswith("target_") and fld != "target_school" and cur is not None else cur)
                body.advisor_id = st.advisor_id
                body.notes = st.notes
                body.student_no_verified = st.student_no_verified
                _apply_student(st, body)
                updated += 1
            else:
                st = Student(first_name="", last_name="", full_name="", normalized_name="")
                _apply_student(st, body)
                db.add(st)
                db.flush()
                created += 1
            enr = next((e for e in st.enrollments if e.academic_year_id == year and e.center_id == r["center_id"] and e.group_id == r["group_id"]), None)
            if enr:
                enr.class_id = r["class_id"] or enr.class_id
                enr.field = d.get("Alan") or enr.field
            else:
                db.add(StudentEnrollment(student_id=st.id, academic_year_id=year, center_id=r["center_id"], group_id=r["group_id"], class_id=r["class_id"],
                                         field=d.get("Alan") or None))
        audit.log(db, user.id, "import_excel", "students", None, after={"created": created, "updated": updated, "skipped": skipped}, request=request)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"created": created, "updated": updated, "skipped": skipped}


_ = (STUDENT_TEMPLATE, MeetingPeriod, current_enrollment)
