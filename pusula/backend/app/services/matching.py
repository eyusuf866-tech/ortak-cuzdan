"""Akıllı öğrenci eşleştirme.

Öncelik:
1. Geçerli ve doğrulanmış öğrenci numarası
2. Daha önce kullanıcı tarafından onaylanmış isim (alias) eşleşmesi
3. Merkez + eğitim yılı içinde benzersiz tam isim
4. Normalleştirilmiş isim benzerliği (yalnızca ÖNERİ; asla otomatik birleştirilmez)
5. Manuel kullanıcı onayı
"""
from __future__ import annotations

from dataclasses import dataclass, field

from rapidfuzz import fuzz
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Student, StudentAlias, StudentEnrollment
from app.parsers.validation import is_placeholder_no
from app.services.textnorm import compact_name, normalize_name

SUGGEST_THRESHOLD = 82.0


@dataclass
class MatchResult:
    status: str  # matched | suspect | new
    student_id: str | None = None
    method: str | None = None
    candidates: list[dict] = field(default_factory=list)
    note: str | None = None


@dataclass
class StudentIndex:
    """Bir aktarım için öğrenci havuzunu bellekte tutar (yüzlerce satırda tekrar sorgu yapmamak için)."""

    students: dict[str, Student]
    by_no: dict[str, list[str]]
    by_alias: dict[str, set[str]]
    by_name_scope: dict[str, list[str]]  # merkez+yıl içindeki tam isimler
    by_name_all: dict[str, list[str]]
    scope_ids: set[str]

    @classmethod
    def build(cls, db: Session, center_id: int, academic_year_id: int) -> StudentIndex:
        students = {s.id: s for s in db.execute(select(Student).where(Student.deleted_at.is_(None))).scalars()}
        scope_ids = set(db.execute(select(StudentEnrollment.student_id).where(
            StudentEnrollment.center_id == center_id, StudentEnrollment.academic_year_id == academic_year_id)).scalars())
        by_no: dict[str, list[str]] = {}
        by_name_all: dict[str, list[str]] = {}
        by_name_scope: dict[str, list[str]] = {}
        for s in students.values():
            if s.student_no and not is_placeholder_no(s.student_no):
                by_no.setdefault(s.student_no.strip(), []).append(s.id)
            by_name_all.setdefault(s.normalized_name, []).append(s.id)
            if s.id in scope_ids:
                by_name_scope.setdefault(s.normalized_name, []).append(s.id)
        by_alias: dict[str, set[str]] = {}
        for a in db.execute(select(StudentAlias)).scalars():
            if a.student_id in students:
                by_alias.setdefault(a.alias_normalized, set()).add(a.student_id)
        return cls(students, by_no, by_alias, by_name_scope, by_name_all, scope_ids)

    def add(self, s: Student, in_scope: bool = True) -> None:
        self.students[s.id] = s
        self.by_name_all.setdefault(s.normalized_name, []).append(s.id)
        if in_scope:
            self.scope_ids.add(s.id)
            self.by_name_scope.setdefault(s.normalized_name, []).append(s.id)

    def cand(self, sid: str, score: float, method: str) -> dict:
        s = self.students[sid]
        enr = sorted(s.enrollments, key=lambda e: e.academic_year_id, reverse=True)
        e = enr[0] if enr else None
        return {
            "student_id": sid, "full_name": s.full_name, "student_no": s.student_no, "score": round(score, 1), "method": method,
            "center": e.center.name if e else None, "group": e.group.name if e else None,
            "class": e.school_class.name if e and e.school_class else None, "in_scope": sid in self.scope_ids,
        }


def match_row(index: StudentIndex, name: str | None, student_no: str | None) -> MatchResult:
    if not name:
        return MatchResult("new", note="İsim yok")
    norm = normalize_name(name)
    comp = compact_name(name)

    # 1. Doğrulanmış öğrenci numarası
    if student_no and not is_placeholder_no(student_no):
        ids = index.by_no.get(student_no.strip(), [])
        verified = [i for i in ids if index.students[i].student_no_verified]
        if len(verified) == 1:
            s = index.students[verified[0]]
            sim = fuzz.token_sort_ratio(norm, s.normalized_name)
            if sim >= 70:
                return MatchResult("matched", s.id, "student_no", [index.cand(s.id, 100, "Öğrenci numarası")])
            return MatchResult("suspect", None, None, [index.cand(s.id, sim, "Numara aynı, isim farklı")],
                               note="Öğrenci numarası eşleşti ancak isim belirgin şekilde farklı.")
        if ids:
            cands = [index.cand(i, fuzz.token_sort_ratio(norm, index.students[i].normalized_name), "Öğrenci numarası (doğrulanmamış)") for i in ids]
            best = max(cands, key=lambda c: c["score"])
            if len(ids) == 1 and best["score"] >= 95:
                return MatchResult("matched", best["student_id"], "student_no+name", cands)

    # 2. Onaylanmış isim alternatifi
    alias_ids = index.by_alias.get(norm, set())
    if len(alias_ids) == 1:
        sid = next(iter(alias_ids))
        return MatchResult("matched", sid, "alias", [index.cand(sid, 100, "Onaylanmış isim eşleşmesi")])
    if len(alias_ids) > 1:
        return MatchResult("suspect", None, None, [index.cand(i, 100, "Onaylanmış isim (birden çok öğrenci)") for i in alias_ids],
                           note="Bu isim birden fazla öğrenci için onaylanmış.")

    # 3. Merkez + yıl içinde benzersiz tam isim
    scope_same = index.by_name_scope.get(norm, [])
    if len(scope_same) == 1:
        return MatchResult("matched", scope_same[0], "exact_name", [index.cand(scope_same[0], 100, "Tam isim (merkez ve yıl içinde benzersiz)")])
    if len(scope_same) > 1:
        return MatchResult("suspect", None, None, [index.cand(i, 100, "Aynı isimde birden çok öğrenci") for i in scope_same],
                           note="Bu merkezde aynı isimde birden fazla öğrenci var. Doğru öğrenciyi seçin.")

    # 4. Benzerlik (öneri)
    cands: list[dict] = []
    for sid, s in index.students.items():
        sc = max(fuzz.token_sort_ratio(norm, s.normalized_name), fuzz.ratio(comp, s.normalized_name.replace(" ", "")))
        if sc >= SUGGEST_THRESHOLD:
            method = "Tam isim (başka merkez/yıl)" if s.normalized_name == norm else "İsim benzerliği"
            cands.append(index.cand(sid, sc, method))
    cands.sort(key=lambda c: (-c["score"], not c["in_scope"]))
    if cands:
        return MatchResult("suspect", None, None, cands[:5], note="Benzer isimli kayıt(lar) bulundu. Eşleştirmeyi onaylayın veya yeni öğrenci oluşturun.")
    return MatchResult("new")
