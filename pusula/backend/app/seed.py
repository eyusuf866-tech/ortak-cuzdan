"""Temel tanımları oluşturur. Tekrar çalıştırılabilir (idempotent). Öğrenci verisi OLUŞTURMAZ."""
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.permissions import PERMISSIONS, ROLES
from app.core.security import hash_password
from app.models import AcademicYear, Center, ExamType, Group, Permission, Role, Subject, User
from app.parsers.subjects import DEFAULT_SUBJECTS, WRONG_DIVISOR

CENTERS = ["Özgecan Aslan Kültür Merkezi", "Zübeyde Ana Sosyal Yaşam Merkezi"]
GROUPS = [("8. sınıf LGS", "LGS"), ("12. sınıf YKS", "YKS"), ("Mezun YKS", "YKS"), ("Deneme Kulübü", "LGS"), ("Ders Grubu", "YKS")]
EXAM_TYPES = [("LGS", "LGS", "LGS"), ("TYT", "TYT", "YKS"), ("AYT", "AYT", "YKS"), ("YDT", "YDT", "YKS"), ("BRANS", "Branş denemesi", "ANY")]
BRANS_SUBJECTS = [("turkce", "Türkçe", 20), ("matematik", "Matematik", 20), ("fen", "Fen Bilimleri", 20), ("sosyal", "Sosyal Bilgiler", 20), ("ingilizce", "İngilizce", 20)]

# Eski sürümde tek kalem tanımlanan dersler. Hiç sonuç kaydı yoksa kaldırılır; varsa geçmiş veri bozulmasın diye kalır.
LEGACY_SUBJECTS = {"TYT": ["sosyal", "fen"]}
SUBJECT_REF_TABLES = ("exam_subjects", "subject_results", "student_goals", "learning_outcomes")


def _subject_in_use(db: Session, subject_id: int) -> bool:
    from sqlalchemy import text as sqltext
    for tbl in SUBJECT_REF_TABLES:
        if db.execute(sqltext(f"SELECT 1 FROM {tbl} WHERE subject_id = :i LIMIT 1"), {"i": subject_id}).first():
            return True
    return False


def seed(db: Session, with_admin: bool = True) -> None:
    perms = {p.code: p for p in db.execute(select(Permission)).scalars()}
    for code, name in PERMISSIONS.items():
        if code not in perms:
            perms[code] = Permission(code=code, name=name)
            db.add(perms[code])
    db.flush()
    for code, spec in ROLES.items():
        role = db.execute(select(Role).where(Role.code == code)).scalar_one_or_none()
        if not role:
            role = Role(code=code, name=spec["name"], scope=spec["scope"])
            db.add(role)
        role.permissions = [perms[p] for p in sorted(spec["perms"])]
    db.flush()
    for name in CENTERS:
        if not db.execute(select(Center).where(Center.name == name)).scalar_one_or_none():
            db.add(Center(name=name, short_name=name.split()[0]))
    today = date.today()
    start_year = today.year if today.month >= 8 else today.year - 1
    for y in (start_year - 1, start_year):
        nm = f"{y}-{y + 1}"
        ay = db.execute(select(AcademicYear).where(AcademicYear.name == nm)).scalar_one_or_none()
        if not ay:
            db.add(AcademicYear(name=nm, start_date=date(y, 9, 1), end_date=date(y + 1, 6, 30), is_current=(y == start_year)))
    for name, fam in GROUPS:
        if not db.execute(select(Group).where(Group.name == name)).scalar_one_or_none():
            db.add(Group(name=name, exam_family=fam))
    for code, name, fam in EXAM_TYPES:
        et = db.execute(select(ExamType).where(ExamType.code == code)).scalar_one_or_none()
        if not et:
            et = ExamType(code=code, name=name, family=fam, wrong_divisor=WRONG_DIVISOR.get(code, 4))
            db.add(et)
            db.flush()
        defs = DEFAULT_SUBJECTS.get(code)
        items = [(d.code, d.name, d.question_count) for d in defs] if defs else BRANS_SUBJECTS
        current = {s.code: s for s in db.execute(select(Subject).where(Subject.exam_type_id == et.id)).scalars()}
        if code in LEGACY_SUBJECTS:
            for old_code in LEGACY_SUBJECTS[code]:
                old = current.get(old_code)
                if old is not None and not _subject_in_use(db, old.id):
                    db.delete(old)
                    del current[old_code]
            db.flush()
        for i, (scode, sname, q) in enumerate(items):
            if scode not in current:
                db.add(Subject(exam_type_id=et.id, code=scode, name=sname, default_question_count=q, display_order=i))
            elif defs:
                current[scode].display_order = i
    if with_admin:
        s = get_settings()
        if not db.execute(select(User).where(User.email == s.admin_email)).scalar_one_or_none():
            admin_role = db.execute(select(Role).where(Role.code == "admin")).scalar_one()
            db.add(User(email=s.admin_email, full_name="Sistem Yöneticisi", password_hash=hash_password(s.admin_password), role_id=admin_role.id))
    db.commit()


if __name__ == "__main__":
    with SessionLocal() as db:
        seed(db)
    print("Temel tanımlar hazır.")
