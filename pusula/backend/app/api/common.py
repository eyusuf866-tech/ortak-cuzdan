from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AcademicYear, ExamType, Student


def num(v):
    if isinstance(v, Decimal):
        return float(v)
    return v


def current_year_id(db: Session) -> int | None:
    y = db.execute(select(AcademicYear).where(AcademicYear.is_current.is_(True))).scalars().first()
    return y.id if y else None


def default_exam_type(db: Session, exam_type_id: int | None) -> ExamType:
    if exam_type_id:
        et = db.get(ExamType, exam_type_id)
        if et:
            return et
    return db.execute(select(ExamType).where(ExamType.code == "LGS")).scalar_one()


def enrollment_json(e) -> dict:
    return {"id": e.id, "academic_year_id": e.academic_year_id, "academic_year": e.academic_year.name, "center_id": e.center_id, "center": e.center.name,
            "group_id": e.group_id, "group": e.group.name, "class_id": e.class_id, "class": e.school_class.name if e.school_class else None,
            "field": e.field, "is_active": e.is_active, "start_date": e.start_date.isoformat() if e.start_date else None,
            "end_date": e.end_date.isoformat() if e.end_date else None}


def current_enrollment(st: Student, year_id: int | None = None):
    enr = [e for e in st.enrollments if year_id is None or e.academic_year_id == year_id] or list(st.enrollments)
    enr.sort(key=lambda e: (e.is_active, e.academic_year_id), reverse=True)
    return enr[0] if enr else None


def student_brief(st: Student, year_id: int | None = None) -> dict:
    e = current_enrollment(st, year_id)
    return {"id": st.id, "full_name": st.full_name, "student_no": st.student_no, "is_active": st.is_active,
            "center": e.center.name if e else None, "center_id": e.center_id if e else None, "group": e.group.name if e else None,
            "group_id": e.group_id if e else None, "class": e.school_class.name if e and e.school_class else None, "class_id": e.class_id if e else None,
            "field": e.field if e else None, "advisor": st.advisor.full_name if st.advisor else None, "advisor_id": st.advisor_id,
            "deleted_at": st.deleted_at.isoformat() if st.deleted_at else None}


def student_full(st: Student) -> dict:
    d = student_brief(st)
    d.update({"first_name": st.first_name, "last_name": st.last_name, "student_no_verified": st.student_no_verified, "phone": st.phone,
              "parent_name": st.parent_name, "parent_phone": st.parent_phone, "target_score": num(st.target_score), "target_net": num(st.target_net),
              "target_school": st.target_school, "notes": st.notes, "enrollments": [enrollment_json(e) for e in st.enrollments],
              "aliases": [{"id": a.id, "alias": a.alias_raw, "source": a.source, "created_at": a.created_at.isoformat() if a.created_at else None} for a in st.aliases],
              "created_at": st.created_at.isoformat() if st.created_at else None})
    return d
