"""PDF aktarım iş akışı: yükle -> ayrıştır -> doğrula/eşleştir -> kullanıcı kontrolü -> transaction ile kaydet -> geri al."""
from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

import pymupdf as fitz
from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import sha256_bytes
from app.models import (
    Alert,
    Exam,
    ExamParticipant,
    ExamResult,
    ExamSubject,
    ExamType,
    Group,
    ImportBatch,
    ImportRow,
    MatchingReview,
    Publisher,
    Student,
    StudentAlias,
    StudentEnrollment,
    SubjectResult,
)
from app.parsers import generic_table_parser, parser_registry
from app.parsers.base_parser import ParseContext, ParsedRow, ParsedSubject, SubjectDef, UnrecognizedFormat
from app.parsers.numbers import parse_decimal, parse_int
from app.parsers.subjects import DEFAULT_SUBJECTS, LEGACY_SUBJECTS
from app.parsers.validation import row_status, validate_row
from app.services.matching import StudentIndex, match_row
from app.services.textnorm import normalize_name, search_key, split_name, tr_title

PDF_MAGIC = b"%PDF-"


def build_context(db: Session, exam_type: ExamType, meta: dict, mapping: dict | None = None) -> ParseContext:
    alias_src = {d.code: d.aliases for d in DEFAULT_SUBJECTS.get(exam_type.code, [])}
    qc = meta.get("question_counts") or {}
    # Eski sürümün tek kalem dersleri (TYT Fen/Sosyal) geçmiş sınavlarda kullanıldığı için silinemediyse bile,
    # yeni yüklemelerde aranmaz: PDF bunları ayrı ders olarak verir.
    legacy = set(LEGACY_SUBJECTS.get(exam_type.code, []))
    subjects = [SubjectDef(s.code, s.name, int(qc.get(s.code, s.default_question_count)), alias_src.get(s.code, []))
                for s in exam_type.subjects if s.code not in legacy]
    selected = meta.get("subject_codes")
    if selected:
        subjects = [s for s in subjects if s.code in selected]
    divisor = int(meta.get("wrong_divisor") or exam_type.wrong_divisor)
    return ParseContext(subjects=subjects, wrong_divisor=divisor, exam_family=exam_type.family if exam_type.family != "ANY" else exam_type.code, column_mapping=mapping)


def _row_from_data(data: dict, ctx: ParseContext) -> ParsedRow:
    subs = {}
    for sd in ctx.subjects:
        s = (data.get("subjects") or {}).get(sd.code) or {}
        subs[sd.code] = ParsedSubject(sd.code, int(s.get("question_count") or sd.question_count), parse_int(s.get("correct")), parse_int(s.get("wrong")),
                                      parse_decimal(s.get("net")), parse_decimal(s.get("percent")))
    return ParsedRow(data.get("page", 0), data.get("line_no", 0), data.get("bbox") or [], data.get("raw_text", ""), (data.get("name") or "").strip() or None,
                     (data.get("student_no") or None), data.get("group_label"), parse_decimal(data.get("total_net")), parse_decimal(data.get("score")), subs, [])


def _evaluate(row_model: ImportRow, ctx: ParseContext, parser_issues: list[dict] | None = None) -> None:
    pr = _row_from_data(row_model.data, ctx)
    if parser_issues:
        pr.issues.extend(i for i in parser_issues if i["code"] in ("name_wrapped", "merged_values", "ocr", "cell_conflict", "column_count"))
    computed = validate_row(pr, ctx)
    data = dict(row_model.data)
    data["computed"] = computed
    row_model.data = data
    row_model.issues = pr.issues


def meta_group_ids(meta: dict) -> list[int]:
    """Sınava giren gruplar. Mezun ve 12. sınıf aynı sınava girebilir: birden çok grup seçilebilir."""
    ids = [int(g) for g in (meta.get("group_ids") or []) if g]
    if not ids and meta.get("group_id"):
        ids = [int(meta["group_id"])]
    return ids


def _index_for(db: Session, meta: dict) -> StudentIndex:
    return StudentIndex.build(db, int(meta["center_id"]), int(meta["academic_year_id"]), meta_group_ids(meta))


def rematch(db: Session, batch: ImportBatch) -> None:
    """Grup seçimi değişince karar verilmemiş / otomatik satırları yeniden eşleştirir. Elle verilen kararlar korunur."""
    index = _index_for(db, batch.exam_meta)
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id)).scalars().all()
    manual = set(db.execute(select(MatchingReview.import_row_id).where(MatchingReview.import_row_id.in_([r.id for r in rows]))).scalars())
    for r in rows:
        if r.id not in manual and r.decision in ("pending", "new", "match"):
            _apply_match(r, index)
    _mark_duplicates(rows)
    batch.summary = summarize(db, batch)


def _apply_match(row_model: ImportRow, index: StudentIndex) -> None:
    m = match_row(index, row_model.data.get("name"), row_model.data.get("student_no"))
    row_model.candidates = m.candidates
    if row_status(row_model.issues) == "error":
        row_model.match_status = "error"
    else:
        row_model.match_status = m.status
    data = dict(row_model.data)
    data["match_note"] = m.note
    data["match_method"] = m.method
    row_model.data = data
    if row_model.decision in (None, "pending", "match", "new"):
        if m.status == "matched":
            row_model.decision, row_model.student_id = "match", m.student_id
        elif m.status == "new":
            row_model.decision, row_model.student_id = "new", None
        else:
            row_model.decision, row_model.student_id = "pending", None
    if row_model.match_status == "error" and row_model.decision != "skip":
        row_model.decision = "pending"


def _mark_duplicates(rows: list[ImportRow]) -> None:
    seen: dict[str, list[ImportRow]] = {}
    for r in rows:
        if r.decision == "skip":
            continue
        n = normalize_name(r.data.get("name") or "")
        if n:
            seen.setdefault(n, []).append(r)
    for group in seen.values():
        for r in group:
            r.issues = [i for i in r.issues if i["code"] != "duplicate_in_file"]
            if len(group) > 1:
                r.issues = r.issues + [{"level": "warning", "code": "duplicate_in_file", "field": "name",
                                        "message": f"Bu isim dosyada {len(group)} kez geçiyor. Farklı öğrenciler olabilir; kontrol edin."}]
                if r.match_status in ("matched", "new"):
                    r.match_status = "duplicate"
    by_student: dict[str, list[ImportRow]] = {}
    for r in rows:
        if r.decision == "match" and r.student_id:
            by_student.setdefault(r.student_id, []).append(r)
    for group in by_student.values():
        if len(group) > 1:
            for r in group[1:]:
                r.decision, r.student_id, r.match_status = "pending", None, "suspect"
                r.issues = r.issues + [{"level": "warning", "code": "same_student_twice", "field": "name",
                                        "message": "Bu öğrenci dosyadaki başka bir satırla zaten eşleşti. Bir öğrencinin aynı sınavda iki sonucu olamaz."}]


def summarize(db: Session, batch: ImportBatch) -> dict:
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id)).scalars().all()
    s = {"total": len(rows), "matched": 0, "new": 0, "suspect": 0, "error": 0, "duplicate": 0, "missing_info": 0,
         "warnings": 0, "pending": 0, "skip": 0, "later": 0, "edited": 0}
    for r in rows:
        s[r.match_status] = s.get(r.match_status, 0) + 1
        if any(i["code"] in ("missing_subject", "missing_net", "missing_total", "missing_score", "missing_name") for i in r.issues):
            s["missing_info"] += 1
        if row_status(r.issues) == "warning":
            s["warnings"] += 1
        if r.decision in ("pending", "skip", "later"):
            s[r.decision] += 1
        s["edited"] += int(r.edited)
    s["ready_to_commit"] = s["pending"] == 0 and s["total"] > 0
    return s


def _possible_duplicate_exam(db: Session, batch: ImportBatch, exam_type: ExamType) -> list[dict]:
    meta = batch.exam_meta
    out = []
    d = date.fromisoformat(meta["exam_date"]) if meta.get("exam_date") else None
    if d:
        q = select(Exam).where(Exam.deleted_at.is_(None), Exam.exam_type_id == exam_type.id, Exam.exam_date == d)
        if meta.get("center_id"):
            q = q.where(Exam.center_id == int(meta["center_id"]))
        for e in db.execute(q).scalars():
            out.append({"exam_id": e.id, "name": e.name, "reason": "Aynı tarih ve sınav türünde kayıtlı sınav var."})
    # Sonuç benzerliği: eşleşen öğrencilerin toplam netleri başka bir sınavla aynı mı?
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id, ImportRow.decision == "match")).scalars().all()
    pairs = {r.student_id: parse_decimal(r.data.get("total_net")) for r in rows if r.student_id}
    if len(pairs) >= 5:
        res = db.execute(select(ExamResult.exam_id, ExamResult.student_id, ExamResult.raw_total_net).join(Exam).where(
            ExamResult.student_id.in_(pairs.keys()), Exam.deleted_at.is_(None))).all()
        per_exam: dict[str, list[bool]] = {}
        for exam_id, sid, net in res:
            per_exam.setdefault(exam_id, []).append(net is not None and pairs.get(sid) == net)
        for exam_id, flags in per_exam.items():
            if len(flags) >= 5 and sum(flags) / len(flags) >= 0.8:
                e = db.get(Exam, exam_id)
                out.append({"exam_id": exam_id, "name": e.name if e else exam_id,
                            "reason": f"Eşleşen {len(flags)} öğrencinin %{round(100 * sum(flags) / len(flags))}'inde toplam netler birebir aynı."})
    return out


def create_batch(db: Session, *, content: bytes, file_name: str, meta: dict, user_id: str) -> ImportBatch:
    s = get_settings()
    if not content.startswith(PDF_MAGIC):
        raise HTTPException(400, "Dosya geçerli bir PDF değil.")
    if len(content) > s.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"Dosya {s.max_upload_mb} MB sınırını aşıyor.")
    file_hash = sha256_bytes(content)
    existing = db.execute(select(ImportBatch).where(ImportBatch.file_hash == file_hash, ImportBatch.status.not_in(["rolled_back", "discarded"]))).scalar_one_or_none()
    if existing:
        raise HTTPException(409, {"message": "Bu PDF daha önce yüklenmiş.", "batch_id": existing.id, "status": existing.status,
                                  "created_at": existing.created_at.isoformat() if existing.created_at else None})
    exam_type = db.get(ExamType, int(meta["exam_type_id"]))
    if not exam_type:
        raise HTTPException(400, "Sınav türü bulunamadı.")
    try:
        doc = fitz.open(stream=content, filetype="pdf")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, "PDF açılamadı; dosya bozuk olabilir.") from e
    if doc.needs_pass:
        raise HTTPException(400, "Parola korumalı PDF'ler desteklenmiyor.")
    storage = s.storage_dir / "imports"
    storage.mkdir(parents=True, exist_ok=True)
    path = storage / f"{file_hash}.pdf"
    path.write_bytes(content)
    batch = ImportBatch(file_name=Path(file_name).name[:300], file_hash=file_hash, file_size=len(content), page_count=doc.page_count,
                        exam_meta=meta, storage_path=str(path), created_by=user_id)
    db.add(batch)
    db.flush()
    ctx = build_context(db, exam_type, meta)
    try:
        result = parser_registry.parse_auto(doc, ctx)
    except UnrecognizedFormat as e:
        batch.status = "needs_mapping"
        batch.parse_report = {"error": str(e), "preview": generic_table_parser.preview(doc), "detect": parser_registry.detect(doc, ctx)}
        db.commit()
        return batch
    _store_rows(db, batch, result, ctx)
    db.commit()
    return batch


def apply_mapping(db: Session, batch: ImportBatch, mapping: list[str]) -> ImportBatch:
    exam_type = db.get(ExamType, int(batch.exam_meta["exam_type_id"]))
    ctx = build_context(db, exam_type, batch.exam_meta, {"columns": mapping})
    errs = generic_table_parser.validate_mapping(mapping, [s.code for s in ctx.subjects])
    if errs:
        raise HTTPException(400, {"message": "Sütun eşleştirmesi eksik.", "errors": errs})
    doc = fitz.open(batch.storage_path)
    try:
        result = parser_registry.get("generic_table").parse(doc, ctx)
    except UnrecognizedFormat as e:
        raise HTTPException(400, str(e)) from e
    db.execute(delete(ImportRow).where(ImportRow.batch_id == batch.id))
    batch.status = "parsed"
    _store_rows(db, batch, result, ctx)
    db.commit()
    return batch


def _store_rows(db: Session, batch: ImportBatch, result, ctx: ParseContext) -> None:
    meta = batch.exam_meta
    index = _index_for(db, meta)
    models = []
    for i, pr in enumerate(result.rows):
        js = pr.to_json()
        parser_issues = js.pop("issues")
        rm = ImportRow(batch_id=batch.id, row_index=i, page=pr.page, line_no=pr.line_no, bbox=pr.bbox, raw_text=pr.raw_text,
                       parsed=js, data=dict(js), issues=[])
        _evaluate(rm, ctx, parser_issues)
        _apply_match(rm, index)
        models.append(rm)
    _mark_duplicates(models)
    db.add_all(models)
    batch.parser_name = result.parser_name
    batch.page_count = result.page_count
    batch.parse_report = {
        "parser": result.parser_name, "confidence": result.confidence, "page_row_counts": result.page_row_counts,
        "averages_row": result.averages_row, "warnings": result.warnings, "layout": result.layout,
        "subjects": [{"code": s.code, "name": s.name, "question_count": s.question_count} for s in ctx.subjects],
        "wrong_divisor": ctx.wrong_divisor,
    }
    batch.parse_report = {**batch.parse_report, "averages_check": _averages_check(result, ctx)}
    db.flush()
    batch.summary = summarize(db, batch)


def _averages_check(result, ctx: ParseContext) -> list[dict]:
    """PDF'deki ORTALAMALAR satırını okunan satırlardan hesaplananla karşılaştırır."""
    avg = result.averages_row
    if not avg or not result.rows:
        return []
    out = []
    n = len(result.rows)

    def mean(vals):
        vals = [v for v in vals if v is not None]
        return (sum(vals) / len(vals)).quantize(Decimal("0.01")) if vals else None

    pairs = [("Toplam net", avg.get("total_net"), mean([r.total_net for r in result.rows])),
             ("Puan", avg.get("score"), mean([r.score for r in result.rows]))]
    for sd in ctx.subjects:
        a = (avg.get("subjects") or {}).get(sd.code) or {}
        pairs.append((f"{sd.name} net", a.get("net"), mean([r.subjects[sd.code].net for r in result.rows])))
        pairs.append((f"{sd.name} %", a.get("percent"), mean([r.subjects[sd.code].percent for r in result.rows])))
    for label, pdf_val, calc in pairs:
        if pdf_val is None or calc is None:
            continue
        diff = abs(Decimal(pdf_val) - calc)
        out.append({"label": label, "pdf": pdf_val, "calculated": str(calc), "ok": diff <= Decimal("0.02"), "n": n})
    return out


def rows_ctx(db: Session, batch: ImportBatch) -> ParseContext:
    exam_type = db.get(ExamType, int(batch.exam_meta["exam_type_id"]))
    ctx = build_context(db, exam_type, batch.exam_meta)
    qc = {s["code"]: s["question_count"] for s in (batch.parse_report or {}).get("subjects", [])}
    for s in ctx.subjects:
        if s.code in qc:
            s.question_count = qc[s.code]
    if (batch.parse_report or {}).get("wrong_divisor") is not None:
        ctx.wrong_divisor = batch.parse_report["wrong_divisor"]
    return ctx


EDITABLE = {"name", "student_no", "group_label", "total_net", "score"}


def update_row(db: Session, batch: ImportBatch, row: ImportRow, changes: dict) -> ImportRow:
    if batch.status != "parsed":
        raise HTTPException(409, "Bu aktarım artık düzenlenemez.")
    data = dict(row.data)
    for k, v in changes.items():
        if k in EDITABLE:
            data[k] = v
        elif k == "subjects":
            subs = {**data.get("subjects", {})}
            for code, vals in (v or {}).items():
                if code in subs:
                    subs[code] = {**subs[code], **{kk: vv for kk, vv in vals.items() if kk in ("correct", "wrong", "net", "percent")}}
            data["subjects"] = subs
    for k in ("total_net", "score"):
        if data.get(k) not in (None, "") and parse_decimal(str(data[k])) is None:
            raise HTTPException(400, f"Geçersiz sayı: {data[k]}")
        if data.get(k) not in (None, ""):
            data[k] = str(parse_decimal(str(data[k])))
    row.data = data
    row.edited = True
    ctx = rows_ctx(db, batch)
    _evaluate(row, ctx)
    if "name" in changes or "student_no" in changes:
        if row.decision != "skip":
            row.decision = "pending"
        index = _index_for(db, batch.exam_meta)
        _apply_match(row, index)
    elif row_status(row.issues) == "error":
        row.match_status = "error"
        if row.decision != "skip":
            row.decision = "pending"
    elif row.match_status == "error":
        index = _index_for(db, batch.exam_meta)
        row.decision = "pending"
        _apply_match(row, index)
    all_rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id)).scalars().all()
    _mark_duplicates(all_rows)
    db.flush()
    batch.summary = summarize(db, batch)
    db.commit()
    return row


def set_decision(db: Session, batch: ImportBatch, row: ImportRow, decision: str, student_id: str | None, user_id: str) -> ImportRow:
    if batch.status != "parsed":
        raise HTTPException(409, "Bu aktarım artık düzenlenemez.")
    if decision not in ("match", "new", "later", "skip"):
        raise HTTPException(400, "Geçersiz karar.")
    if decision in ("match", "new") and row_status(row.issues) == "error":
        raise HTTPException(400, "Hatalı satır önce düzeltilmeli veya atlanmalı.")
    if decision == "match":
        st = db.get(Student, student_id) if student_id else None
        if not st or st.deleted_at:
            raise HTTPException(400, "Eşleştirilecek öğrenci bulunamadı.")
        clash = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id, ImportRow.id != row.id,
                                                   ImportRow.decision == "match", ImportRow.student_id == student_id)).scalar_one_or_none()
        if clash:
            raise HTTPException(409, f"Bu öğrenci zaten {clash.row_index + 1}. satırla eşleştirildi.")
        row.student_id = student_id
    else:
        row.student_id = None
    row.decision = decision
    db.add(MatchingReview(import_row_id=row.id, student_id=row.student_id, raw_name=row.data.get("name") or "", decision=decision, reviewed_by=user_id,
                          method="manual"))
    db.flush()
    batch.summary = summarize(db, batch)
    db.commit()
    return row


def _snapshot_enrollment(db: Session, student_id: str, meta: dict) -> StudentEnrollment | None:
    return db.execute(select(StudentEnrollment).where(StudentEnrollment.student_id == student_id, StudentEnrollment.academic_year_id == int(meta["academic_year_id"]),
                                                      StudentEnrollment.center_id == int(meta["center_id"]))).scalars().first()


def commit_batch(db: Session, batch: ImportBatch, user_id: str) -> dict:
    """Onaylanan satırları TEK transaction içinde kaydeder. Herhangi bir hata olursa hiçbir şey yazılmaz."""
    if batch.status != "parsed":
        raise HTTPException(409, "Bu aktarım kaydedilmeye uygun değil.")
    summary = summarize(db, batch)
    if summary["pending"]:
        raise HTTPException(400, f"Karar verilmemiş {summary['pending']} satır var.")
    meta = batch.exam_meta
    for req in ("exam_name", "exam_date", "center_id", "academic_year_id", "exam_type_id"):
        if not meta.get(req):
            raise HTTPException(400, f"Sınav bilgisi eksik: {req}")
    ctx = rows_ctx(db, batch)
    exam_type = db.get(ExamType, int(meta["exam_type_id"]))
    subj_by_code = {s.code: s for s in exam_type.subjects}
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id).order_by(ImportRow.row_index)).scalars().all()
    created_students: list[str] = []
    created_aliases: list[int] = []
    created_enrollments: list[int] = []
    try:
        publisher_id = None
        if meta.get("publisher"):
            pub = db.execute(select(Publisher).where(func.lower(Publisher.name) == meta["publisher"].strip().lower())).scalar_one_or_none()
            if not pub:
                pub = Publisher(name=meta["publisher"].strip())
                db.add(pub)
                db.flush()
            publisher_id = pub.id
        exam = Exam(name=meta["exam_name"], exam_type_id=exam_type.id, publisher_id=publisher_id, academic_year_id=int(meta["academic_year_id"]),
                    center_id=int(meta["center_id"]), group_id=int(meta["group_id"]) if meta.get("group_id") else None,
                    class_id=int(meta["class_id"]) if meta.get("class_id") else None, grade_label=meta.get("grade_label"),
                    exam_date=date.fromisoformat(meta["exam_date"]), description=meta.get("description"), wrong_divisor=ctx.wrong_divisor,
                    clamp_negative_subject_net=bool((batch.parse_report or {}).get("clamped_detected")), created_by=user_id)
        db.add(exam)
        db.flush()
        for i, sd in enumerate(ctx.subjects):
            db.add(ExamSubject(exam_id=exam.id, subject_id=subj_by_code[sd.code].id, question_count=sd.question_count, display_order=i))
        clamped_any = False
        attended: set[str] = set()
        # Kayıt (merkez/yıl/grup) olmayan öğrenci için grup: sınav bilgisinde seçilen grup, yoksa sınav türünün ailesindeki ilk aktif grup
        gids = meta_group_ids(meta)
        default_group_id = int(meta["new_student_group_id"]) if meta.get("new_student_group_id") else gids[0] if gids else db.execute(
            select(Group.id).where(Group.exam_family == exam_type.family, Group.is_active.is_(True)).order_by(Group.id)).scalars().first() or db.execute(
            select(Group.id).where(Group.is_active.is_(True)).order_by(Group.id)).scalars().first()
        for r in rows:
            if r.decision not in ("match", "new"):
                continue
            d = r.data
            if r.decision == "new":
                full = tr_title(" ".join((d.get("name") or "").split()))
                first, last = split_name(full)
                st = Student(first_name=first, last_name=last, full_name=full, normalized_name=normalize_name(full),
                             search_text=search_key(full), student_no=None)
                db.add(st)
                db.flush()
                created_students.append(st.id)
                r.student_id = st.id
            else:
                st = db.get(Student, r.student_id)
                if st is None or st.deleted_at:
                    raise HTTPException(400, f"{r.row_index + 1}. satırın öğrencisi bulunamadı.")
                norm = normalize_name(d.get("name") or "")
                if norm and norm != st.normalized_name and not any(a.alias_normalized == norm for a in st.aliases):
                    al = StudentAlias(student_id=st.id, alias_raw=d.get("name"), alias_normalized=norm, source="import", confirmed_by=user_id)
                    db.add(al)
                    db.flush()
                    created_aliases.append(al.id)
            if st.id in attended:
                raise HTTPException(409, f"'{st.full_name}' bu sınavda birden fazla satırla eşleşiyor.")
            attended.add(st.id)
            enr = _snapshot_enrollment(db, st.id, meta)
            if enr is None and default_group_id:
                enr = StudentEnrollment(student_id=st.id, academic_year_id=int(meta["academic_year_id"]), center_id=int(meta["center_id"]),
                                        group_id=default_group_id, class_id=int(meta["class_id"]) if meta.get("class_id") else None,
                                        start_date=exam.exam_date)
                db.add(enr)
                db.flush()
                created_enrollments.append(enr.id)
            comp = d.get("computed") or {}
            er = ExamResult(exam_id=exam.id, student_id=st.id, raw_name=d.get("name") or "", raw_student_no=d.get("student_no"),
                            raw_group_label=d.get("group_label"), raw_total_net=parse_decimal(d.get("total_net")), raw_score=parse_decimal(d.get("score")),
                            calc_total_net=parse_decimal(comp.get("total_net")), center_id=exam.center_id,
                            group_id=enr.group_id if enr else exam.group_id, class_id=enr.class_id if enr else exam.class_id, field=enr.field if enr else None,
                            source_page=r.page, source_line=r.line_no, import_row_id=r.id,
                            validation={"status": row_status(r.issues), "issues": r.issues, "edited": r.edited})
            db.add(er)
            db.flush()
            for sd in ctx.subjects:
                sv = (d.get("subjects") or {}).get(sd.code) or {}
                cv = (comp.get("subjects") or {}).get(sd.code) or {}
                clamped_any = clamped_any or bool(cv.get("clamped_negative"))
                db.add(SubjectResult(exam_result_id=er.id, subject_id=subj_by_code[sd.code].id, question_count=sd.question_count,
                                     correct=parse_int(sv.get("correct")), wrong=parse_int(sv.get("wrong")), blank=cv.get("blank"),
                                     raw_net=parse_decimal(sv.get("net")), calc_net=parse_decimal(cv.get("net")),
                                     raw_percent=parse_decimal(sv.get("percent")), calc_percent=parse_decimal(cv.get("percent"))))
        exam.clamp_negative_subject_net = clamped_any
        if meta.get("expected_from_roster") and gids:
            roster = db.execute(select(StudentEnrollment.student_id).where(
                StudentEnrollment.academic_year_id == exam.academic_year_id, StudentEnrollment.center_id == exam.center_id,
                StudentEnrollment.group_id.in_(gids), StudentEnrollment.is_active.is_(True),
                *( [StudentEnrollment.class_id == exam.class_id] if exam.class_id else []))).scalars().all()
            for sid in set(roster) | attended:
                db.add(ExamParticipant(exam_id=exam.id, student_id=sid, status="attended" if sid in attended else "absent"))
            exam.has_expected_list = True
        else:
            for sid in attended:
                db.add(ExamParticipant(exam_id=exam.id, student_id=sid, status="attended"))
        batch.status = "committed"
        batch.exam_id = exam.id
        batch.committed_at = datetime.now(UTC)
        batch.summary = {**summary, "committed_results": len(attended), "created_students": created_students, "created_aliases": created_aliases,
                         "created_enrollments": created_enrollments, "skipped": summary.get("skip", 0) + summary.get("later", 0)}
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"exam_id": exam.id, "results": len(attended), "new_students": len(created_students), "skipped": batch.summary["skipped"],
            "affected_students": sorted(attended)}


def rollback_batch(db: Session, batch: ImportBatch) -> dict:
    if batch.status != "committed":
        raise HTTPException(409, "Yalnızca kaydedilmiş aktarımlar geri alınabilir.")
    summary = batch.summary or {}
    try:
        exam_id = batch.exam_id
        if exam_id:
            db.execute(delete(Alert).where(Alert.exam_id == exam_id))
            db.execute(delete(ExamParticipant).where(ExamParticipant.exam_id == exam_id))
            db.execute(delete(ExamResult).where(ExamResult.exam_id == exam_id))
            db.execute(delete(ExamSubject).where(ExamSubject.exam_id == exam_id))
            db.execute(delete(Exam).where(Exam.id == exam_id))
        if summary.get("created_aliases"):
            db.execute(delete(StudentAlias).where(StudentAlias.id.in_(summary["created_aliases"])))
        removed = 0
        for sid in summary.get("created_students", []):
            has_other = db.execute(select(func.count()).select_from(ExamResult).where(ExamResult.student_id == sid)).scalar()
            if not has_other:
                st = db.get(Student, sid)
                if st:
                    db.delete(st)
                    removed += 1
        if summary.get("created_enrollments"):
            for eid in summary["created_enrollments"]:
                enr = db.get(StudentEnrollment, eid)
                if enr and not db.execute(select(func.count()).select_from(ExamResult).where(ExamResult.student_id == enr.student_id,
                                                                                           ExamResult.center_id == enr.center_id)).scalar():
                    db.delete(enr)
        for r in db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id, ImportRow.decision == "new")).scalars():
            r.student_id = None
        batch.status = "rolled_back"
        batch.rolled_back_at = datetime.now(UTC)
        batch.exam_id = None
        batch.summary = {**summary, "rollback": {"removed_students": removed}}
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"removed_students": removed}
