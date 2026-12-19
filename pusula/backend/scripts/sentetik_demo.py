"""GELİŞTİRME AMAÇLI tamamen sentetik demo verisi.

Gerçek öğrenci verisi içermez. Sentetik PDF'ler üretip normal aktarım akışından
(ayrıştırma → eşleştirme → kayıt) geçirir. Üretim ortamında çalışmayı reddeder.

Kullanım:  python -m scripts.sentetik_demo
"""
from __future__ import annotations

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.db import SessionLocal  # noqa: E402
from app.models import AcademicYear, Center, Exam, ExamType, ImportRow, User  # noqa: E402
from app.services import alerts, importer  # noqa: E402
from tests.fixtures.synthetic_pdf import build_pdf, make_students  # noqa: E402


def main() -> None:
    if get_settings().environment == "production":
        raise SystemExit("Üretim ortamında demo verisi oluşturulamaz.")
    tmp = Path(tempfile.mkdtemp())
    with SessionLocal() as db:
        admin = db.execute(select(User).where(User.email == get_settings().admin_email)).scalar_one()
        lgs = db.execute(select(ExamType).where(ExamType.code == "LGS")).scalar_one()
        year = db.execute(select(AcademicYear).where(AcademicYear.is_current.is_(True))).scalar_one()
        centers = db.execute(select(Center).order_by(Center.id)).scalars().all()
        base = make_students(86, seed=7)
        names = [s["name"] for s in base]
        plan = [("SENTETİK Deneme 1", "2026-10-10", 7, 0.0, 86), ("SENTETİK Deneme 2", "2026-10-31", 11, 0.03, 82),
                ("SENTETİK Deneme 3", "2026-11-21", 13, 0.05, 84), ("SENTETİK Deneme 4", "2026-12-12", 17, 0.06, 80)]
        affected: set[str] = set()
        for name, d, seed, shift, n in plan:
            st = make_students(n, seed=seed, ability_shift=shift, names=names[:n])
            for a, b in zip(base, st, strict=False):
                b["no"], b["group"] = a["no"], a["group"]
            if db.execute(select(Exam).where(Exam.name == name, Exam.deleted_at.is_(None))).first():
                print(f"Zaten var: {name}")
                continue
            pdf = build_pdf(tmp / f"{seed}.pdf", st, title=f"SENTETİK KURUM - {name}").read_bytes()
            meta = {"exam_type_id": lgs.id, "center_id": centers[0].id, "academic_year_id": year.id, "exam_name": name, "exam_date": d, "publisher": "Sentetik Yayın"}
            try:
                b = importer.create_batch(db, content=pdf, file_name=f"{name}.pdf", meta=meta, user_id=admin.id)
            except Exception as e:  # noqa: BLE001
                print(f"Atlandı ({name}): {getattr(e, 'detail', e)}")
                continue
            for r in db.execute(select(ImportRow).where(ImportRow.batch_id == b.id, ImportRow.decision == "pending")).scalars():
                if r.candidates:
                    importer.set_decision(db, b, r, "match", r.candidates[0]["student_id"], admin.id)
                else:
                    importer.set_decision(db, b, r, "new", None, admin.id)
            res = importer.commit_batch(db, b, admin.id)
            db.commit()
            affected |= set(res["affected_students"])
            print(f"{name}: {res['results']} sonuç")
        if len(centers) > 1 and not db.execute(select(Exam).where(Exam.name == "SENTETİK Merkez 2 Deneme")).first():
            st = make_students(30, seed=21, real_numbers=0)
            pdf = build_pdf(tmp / "c2.pdf", st, title="SENTETİK MERKEZ 2").read_bytes()
            meta = {"exam_type_id": lgs.id, "center_id": centers[1].id, "academic_year_id": year.id, "exam_name": "SENTETİK Merkez 2 Deneme", "exam_date": "2026-11-22"}
            try:
                b = importer.create_batch(db, content=pdf, file_name="merkez2.pdf", meta=meta, user_id=admin.id)
                # Başka merkezdeki benzer isimler otomatik eşleştirilmez: demo için yeni öğrenci kabul edilir
                for r in db.execute(select(ImportRow).where(ImportRow.batch_id == b.id, ImportRow.decision == "pending")).scalars():
                    importer.set_decision(db, b, r, "new", None, admin.id)
                res = importer.commit_batch(db, b, admin.id)
                db.commit()
                affected |= set(res["affected_students"])
            except Exception as e:  # noqa: BLE001
                print(f"Atlandı (merkez 2): {getattr(e, 'detail', e)}")
        alerts.run_for_students(db, list(affected))
        db.commit()
    print("Sentetik demo verisi hazır.")


if __name__ == "__main__":
    main()
