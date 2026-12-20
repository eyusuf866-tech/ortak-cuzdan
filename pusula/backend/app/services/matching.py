"""Akıllı öğrenci eşleştirme.

Öncelik (öğrenci numarası kullanılmaz):
1. Daha önce kullanıcı tarafından onaylanmış isim (alias) eşleşmesi
2. Merkez + eğitim yılı (+ seçilen gruplar) içinde benzersiz tam isim
3. İsim benzerliği: en iyi aday %80 ve üzeri, ikinciden belirgin önde ve kayıtlı öğrencilerdendeyse otomatik eşleşir;
   değilse öneri olarak gösterilir
4. Manuel kullanıcı onayı
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from rapidfuzz import fuzz
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Student, StudentAlias, StudentEnrollment
from app.parsers.validation import is_placeholder_no
from app.services.textnorm import fold, normalize_name

SUGGEST_THRESHOLD = 85.0
# Bu benzerliğin üzerindeki tek ve belirgin aday (bu merkezin kayıtlı öğrencisiyse) otomatik eşleştirilir (kullanıcı isteği). Sonradan değiştirilebilir.
AUTO_MATCH_THRESHOLD = 80.0
AUTO_MATCH_MARGIN = 5.0
# Yoklama listesindeki (merkez + yıl [+ grup]) öğrenciler için daha düşük eşik: optik form kaynaklı bozuk isimlerde
# bile doğru kişi aday olarak gösterilsin. Bu yalnızca ÖNERİDİR; karar her zaman kullanıcıdadır.
SCOPE_SUGGEST_THRESHOLD = 70.0


def _form_tokens(raw: str) -> list[str]:
    """Optik formdan gelen ismi parçalar; okunamayan kutu işaretini (*) korur."""
    s = fold(raw or "")
    s = re.sub(r"[^A-Z0-9* ]+", " ", s)
    return [t for t in s.split() if t]


def _token_weight(e: str, t: str) -> float:
    """Bir form parçasının hedef isim parçasına uyma derecesi (0-1)."""
    if e == t:
        return 1.0
    if "*" in e:
        pat = "".join(".{0,2}" if ch == "*" else re.escape(ch) for ch in e)
        return 0.9 if len(e.replace("*", "")) >= 2 and re.fullmatch(pat, t) else 0.0
    if len(e) >= 3 and t.startswith(e):
        return 0.9  # kutu sınırı yüzünden kesilmiş: KILIN → KILINÇ
    if len(e) == 1 and t.startswith(e):
        return 0.6  # baş harf: F → FATMA
    # Yazım farkı: aynı harfle başlayan, neredeyse aynı parça (AHMET/MEHMET gibi farklı isimler sayılmaz)
    if len(e) >= 4 and e[0] == t[0] and fuzz.ratio(e, t) >= 88:
        return 0.7
    return 0.0


def form_name_score(raw: str, target_norm: str) -> float:
    """Optik form hatalarına dayanıklı, ama farklı kişileri benzer saymayan isim benzerliği (0-100).

    Sınav sonuç belgelerindeki isimler optik formdan gelir ve şu hataları içerebilir:
    - kutu sınırı yüzünden kesilmiş soyad: 'ZEYNEP YAREN KILIN' ↔ 'ZEYNEP YAREN KILINÇ'
    - baş harfe indirgenmiş ad: 'F BETÜL ARVAS' ↔ 'FATMA BETÜL ARVAS'
    - boş bırakılmış ad: 'RECEPOĞLU' ↔ 'AHMET RECEPOĞLU' (yalnızca öneri)
    - bitişik yazılmış iki ad: 'KADİRSALİH KANBAK' ↔ 'KADİR SALİH KANBAK'
    - okunamayan kutu: 'EFE * LÇOK'

    Kurallar: parçalar sırayla eşleştirilir; SOYAD eşleşmezse benzerlik düşük kalır. Formdaki fazla parçalar
    (ör. hedefte olmayan bir ad) puanı düşürür. Yalnızca ad ya da yalnızca soyad aynı olan iki kişi benzer sayılmaz.
    """
    norm = normalize_name(raw)
    if not norm or not target_norm:
        return 0.0
    comp, tcomp = norm.replace(" ", ""), target_norm.replace(" ", "")
    if comp == tcomp:
        return 100.0
    # Tek başına duran okunamayan kutu (*) sonraki parçanın başına eklenir: 'EFE * LÇOK' → EFE, *LÇOK
    etoks: list[str] = []
    pending = ""
    for t in _form_tokens(raw):
        if not t.strip("*"):
            pending += t
            continue
        etoks.append(pending + t)
        pending = ""
    ttoks = target_norm.split()
    if not etoks or not ttoks:
        return 0.0
    # Sıralı hizalama (dinamik programlama): her form parçası en fazla bir hedef parçasıyla
    n, m = len(etoks), len(ttoks)
    best = [[0.0] * (m + 1) for _ in range(n + 1)]
    surname_ok = [[False] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            cands = [(best[i + 1][j], surname_ok[i + 1][j]), (best[i][j + 1], surname_ok[i][j + 1])]
            w = _token_weight(etoks[i], ttoks[j])
            if w > 0:
                cands.append((best[i + 1][j + 1] + w * len(ttoks[j]), surname_ok[i + 1][j + 1] or j == m - 1))
            best[i][j], surname_ok[i][j] = max(cands)
    matched, surname = best[0][0], surname_ok[0][0]
    exam_chars = sum(len(t.replace("*", "")) + t.count("*") for t in etoks)
    score = 100.0 * matched / max(len(tcomp), exam_chars)
    if not surname:
        return round(min(score, 40.0), 1)
    # Formda ad tamamen boş, yalnızca soyad var ve birebir aynı: zayıf öneri
    if n == 1 and _token_weight(etoks[0], ttoks[-1]) == 1.0:
        score = max(score, 72.0)
    return round(min(score, 99.0), 1)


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
    def build(cls, db: Session, center_id: int, academic_year_id: int, group_ids: list[int] | None = None) -> StudentIndex:
        students = {s.id: s for s in db.execute(select(Student).where(Student.deleted_at.is_(None))).scalars()}
        q = select(StudentEnrollment.student_id).where(
            StudentEnrollment.center_id == center_id, StudentEnrollment.academic_year_id == academic_year_id, StudentEnrollment.is_active.is_(True))
        if group_ids:
            q = q.where(StudentEnrollment.group_id.in_(group_ids))
        scope_ids = set(db.execute(q).scalars()) & set(students)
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

    # Öğrenci numarası kullanılmaz: kurumda numara sistemi yok, sonuç belgelerinde de çoğunlukla 00000 yazar.
    _ = student_no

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

    # 4. Benzerlik (öneri). Yoklamadaki öğrenciler optik form hatalarına dayanıklı ölçüyle, daha düşük eşikle aranır.
    cands: list[dict] = []
    for sid, s in index.students.items():
        in_scope = sid in index.scope_ids
        sc = form_name_score(name, s.normalized_name)
        if sc >= (SCOPE_SUGGEST_THRESHOLD if in_scope else SUGGEST_THRESHOLD):
            if s.normalized_name == norm:
                method = "Tam isim (başka merkez/yıl)"
            else:
                method = "Kayıtlı öğrenciye benzer isim" if in_scope else "İsim benzerliği"
            cands.append(index.cand(sid, sc, method))
    # Yoklamadakiler öne; aynı puanda yoklamadaki önce
    cands.sort(key=lambda c: (-(c["score"] + (8 if c["in_scope"] else 0)), not c["in_scope"]))
    if cands:
        top = cands[0]
        second = cands[1]["score"] if len(cands) > 1 else 0.0
        # Yalnızca bu merkez/yıl (ve seçilen gruplar) içindeki kayıtlı öğrenciyle otomatik eşleşir; başka merkezdeki
        # aynı/benzer isim farklı bir kişi olabilir, orada yalnızca öneri yapılır.
        if top["score"] >= AUTO_MATCH_THRESHOLD and top["score"] - second >= AUTO_MATCH_MARGIN and top["in_scope"]:
            return MatchResult("matched", top["student_id"], "similar_name", cands[:5],
                               note=f"İsim birebir aynı değil; %{top['score']:.0f} benzerlikle {top['full_name']} ile otomatik eşleştirildi. Yanlışsa değiştirin.")
        note = "Benzer isimli kayıt(lar) bulundu. Eşleştirmeyi onaylayın veya yeni öğrenci oluşturun."
        if index.scope_ids and cands[0]["in_scope"]:
            note = f"Kayıtlı öğrencilerde birebir aynı isim yok. En olası kişi: {cands[0]['full_name']}. Onaylayın veya başka birini seçin."
        return MatchResult("suspect", None, None, cands[:5], note=note)
    if index.scope_ids:
        return MatchResult("suspect", None, None, [], note="Bu merkezin kayıtlı öğrencileri arasında bu isme benzeyen yok. Yeni öğrenci olarak ekleyin, atlayın veya sonra inceleyin.")
    return MatchResult("new")
