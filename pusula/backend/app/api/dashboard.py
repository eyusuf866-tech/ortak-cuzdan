"""Yönetici paneli. Her sınav türü ayrı analiz edilir; netler türler arasında karıştırılmaz."""
import statistics as stt

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.common import default_exam_type
from app.core.db import get_db
from app.core.deps import accessible_center_ids, require, student_scope
from app.models import Alert, Center, Exam, ExamParticipant, ImportBatch, SchoolClass, Student, StudentEnrollment, User
from app.services import analytics

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("")
def dashboard(exam_type_id: int | None = None, center_id: int | None = None, academic_year_id: int | None = None,
              user: User = Depends(require("students.view")), db: Session = Depends(get_db)):
    et = default_exam_type(db, exam_type_id)
    allowed = accessible_center_ids(db, user)
    sq = select(Student.id).where(Student.deleted_at.is_(None), Student.is_active.is_(True), student_scope(db, user))
    enr = []
    if center_id:
        enr.append(StudentEnrollment.center_id == center_id)
    if academic_year_id:
        enr.append(StudentEnrollment.academic_year_id == academic_year_id)
    if enr:
        sq = sq.where(Student.id.in_(select(StudentEnrollment.student_id).where(*enr)))
    visible = set(db.execute(sq).scalars())

    eq = select(Exam).where(Exam.exam_type_id == et.id, Exam.deleted_at.is_(None))
    if allowed is not None:
        eq = eq.where(Exam.center_id.in_(allowed or {-1}))
    if center_id:
        eq = eq.where(Exam.center_id == center_id)
    if academic_year_id:
        eq = eq.where(Exam.academic_year_id == academic_year_id)
    exams = db.execute(eq.order_by(Exam.exam_date, Exam.created_at)).scalars().all()
    stats = analytics.load_exam_stats(db, [e.id for e in exams])

    def vis_nets(eid):
        return [r.net for sid, r in stats[eid].results.items() if r.net is not None and (user.role.scope == "all" or sid in visible)]

    timeline = []
    for e in exams:
        s = stats[e.id]
        timeline.append({"exam_id": e.id, "name": e.name, "date": e.exam_date.isoformat(), "center": e.center.name, "n": s.n,
                         "mean": analytics.r2(s.mean), "median": analytics.r2(s.median), "score_mean": analytics.r2(s.score_mean),
                         "subjects": {c: analytics.r2(v["percent"]) for c, v in s.subject_means.items()}})
    last = exams[-1] if exams else None
    # Karşılaştırma aynı merkezin bir önceki sınavıyla yapılır (merkezler arası karşılaştırma yanıltıcı olur)
    prev = next((e for e in reversed(exams[:-1]) if last and e.center_id == last.center_id), None)
    kpi: dict = {"active_students": len(visible), "exam_count": len(exams)}
    if last:
        ls = stats[last.id]
        kpi.update({"last_exam": {"id": last.id, "name": last.name, "date": last.exam_date.isoformat(), "center": last.center.name},
                    "last_participants": ls.n, "mean_net": analytics.r2(ls.mean), "mean_score": analytics.r2(ls.score_mean)})
        if prev:
            ps = stats[prev.id]
            kpi["mean_change"] = analytics.r2(ls.mean - ps.mean) if ls.mean is not None and ps.mean is not None else None
            cc = [sid for sid in ls.results if sid in ps.results and ls.results[sid].net is not None and ps.results[sid].net is not None]
            kpi["common_change"] = analytics.r2(stt.fmean(ls.results[s].net - ps.results[s].net for s in cc)) if len(cc) >= 5 else None
            kpi["common_n"] = len(cc)
        if last.has_expected_list:
            parts = db.execute(select(ExamParticipant.status).where(ExamParticipant.exam_id == last.id)).scalars().all()
            kpi["participation_rate"] = analytics.r2(100 * sum(1 for p in parts if p == "attended") / len(parts), 1) if parts else None
        else:
            kpi["participation_rate"] = None
    summ = analytics.bulk_student_summaries(db, list(visible), et.id)
    kpi["improving"] = sum(1 for s in summ.values() if s["trend"] == "up")
    kpi["declining"] = sum(1 for s in summ.values() if s["trend"] == "down")
    alerts = db.execute(select(Alert).where(Alert.is_active.is_(True), Alert.exam_type_id == et.id, Alert.student_id.in_(visible or {"-"}))).scalars().all()
    follow = {a.student_id for a in alerts if a.level in ("red", "orange") and not a.reviewed}
    kpi["follow_up"] = len(follow)
    names = {s.id: s for s in db.execute(select(Student).where(Student.id.in_(visible or {"-"}))).scalars()}

    def person(sid, **extra):
        st = names.get(sid)
        return {"student_id": sid, "full_name": st.full_name if st else "—", **extra}

    top10 = []
    if last:
        ranked = sorted([(sid, r) for sid, r in stats[last.id].results.items() if sid in visible and r.net is not None], key=lambda x: -(x[1].score or x[1].net))
        top10 = [person(sid, net=r.net, score=r.score) for sid, r in ranked[:10]]
    changes = [(sid, s["change"]) for sid, s in summ.items() if s["change"] is not None]
    improvers = [person(sid, change=c, last_net=summ[sid]["last_net"]) for sid, c in sorted(changes, key=lambda x: -x[1])[:10] if c > 0]
    decliners = [person(sid, change=c, last_net=summ[sid]["last_net"]) for sid, c in sorted(changes, key=lambda x: x[1])[:10] if c < 0]
    lvl = {}
    for a in alerts:
        if a.level in ("red", "orange") and not a.reviewed:
            cur = lvl.get(a.student_id)
            if not cur or (cur.level == "orange" and a.level == "red"):
                lvl[a.student_id] = a
    guidance = [person(sid, level=a.level, title=a.title) for sid, a in sorted(lvl.items(), key=lambda x: x[1].level != "red")[:15]]

    nets_last = vis_nets(last.id) if last else []
    hist = analytics.histogram(sorted(nets_last), last) if last else []
    bands = analytics.success_bands(nets_last, last) if last else []
    # Merkez karşılaştırması (her merkezin bu türdeki son sınavı ve genel ortalaması)
    by_center: dict[int, list] = {}
    for e in exams:
        by_center.setdefault(e.center_id, []).append(stats[e.id])
    centers = {c.id: c.name for c in db.execute(select(Center)).scalars()}
    center_cmp = [{"center": centers.get(cid, str(cid)), "exams": len(ss), "last_mean": analytics.r2(ss[-1].mean),
                   "mean": analytics.r2(stt.fmean([s.mean for s in ss if s.mean is not None])) if any(s.mean is not None for s in ss) else None,
                   "participants": ss[-1].n} for cid, ss in by_center.items()]
    classes = {c.id: c.name for c in db.execute(select(SchoolClass)).scalars()}
    class_cmp = []
    if last:
        for cid, m in stats[last.id].class_means.items():
            class_cmp.append({"class": classes.get(cid, str(cid)), "mean": analytics.r2(m), "n": sum(1 for r in stats[last.id].results.values() if r.class_id == cid)})
    subjects_last = [{"code": c, "name": v["name"], "percent": analytics.r2(v["percent"]), "net": analytics.r2(v["net"])}
                     for c, v in (stats[last.id].subject_means.items() if last else [])]
    batches = db.execute(select(ImportBatch).where(ImportBatch.status == "committed").order_by(ImportBatch.committed_at.desc()).limit(6)).scalars().all()
    recent = [{"id": b.id, "file_name": b.file_name, "exam_id": b.exam_id, "exam_name": b.exam_meta.get("exam_name"), "date": b.exam_meta.get("exam_date"),
               "results": (b.summary or {}).get("committed_results"), "committed_at": b.committed_at.isoformat() if b.committed_at else None}
              for b in batches if allowed is None or int(b.exam_meta.get("center_id", 0)) in allowed]
    return {"exam_type": {"id": et.id, "code": et.code, "name": et.name, "subjects": [{"code": s.code, "name": s.name} for s in et.subjects]},
            "kpi": kpi, "timeline": timeline, "subjects_last": subjects_last, "histogram": hist, "bands": bands, "center_comparison": center_cmp,
            "class_comparison": sorted(class_cmp, key=lambda x: x["class"]), "top10": top10, "improvers": improvers, "decliners": decliners,
            "guidance": guidance, "recent_imports": recent}
