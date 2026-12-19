"""İstatistik motoru. Tüm sayısal hesaplamalar burada yapılır (yapay zekâ hesap yapmaz).

İlkeler:
- Farklı sınav türleri (LGS/TYT/AYT...) asla birlikte ortalanmaz.
- Girilmeyen sınav sıfır net sayılmaz; seride hiç yer almaz.
- Ham net değişimi ile göreli (z-score) değişim ayrı raporlanır.
- 'Kurum içi yüzdelik' yalnızca bu sınava katılanlar arasındaki konumdur; Türkiye geneli değildir.
- Yeterli veri yoksa değer None döner, tahmin üretilmez.
"""
from __future__ import annotations

import statistics as st
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Exam, ExamParticipant, ExamResult, ExamSubject, StudentGoal, SubjectResult
from app.services.settings_service import get_setting


def f(x) -> float | None:
    return float(x) if x is not None else None


def r2(x: float | None, nd: int = 2) -> float | None:
    return round(x, nd) if x is not None else None


@dataclass
class SubjectVal:
    code: str
    name: str
    q: int
    correct: int | None
    wrong: int | None
    blank: int | None
    net: float | None
    percent: float | None


@dataclass
class ResultRow:
    exam_id: str
    student_id: str
    net: float | None
    score: float | None
    class_id: int | None
    group_id: int | None
    center_id: int | None
    subjects: dict[str, SubjectVal] = field(default_factory=dict)


@dataclass
class ExamStat:
    exam_id: str
    name: str
    date: date
    exam_type_id: int
    center_id: int
    n: int
    mean: float | None
    std: float | None
    median: float | None
    score_mean: float | None
    score_std: float | None
    min_net: float | None
    max_net: float | None
    subject_means: dict[str, dict]
    nets_sorted: list[float]
    scores_sorted: list[float]
    class_means: dict[int, float]
    results: dict[str, ResultRow]


def _net(er: ExamResult) -> float | None:
    v = er.raw_total_net if er.raw_total_net is not None else er.calc_total_net
    return f(v)


def _subject_net(sr: SubjectResult) -> float | None:
    return f(sr.raw_net if sr.raw_net is not None else sr.calc_net)


def _subject_pct(sr: SubjectResult) -> float | None:
    return f(sr.raw_percent if sr.raw_percent is not None else sr.calc_percent)


def load_exam_stats(db: Session, exam_ids: list[str]) -> dict[str, ExamStat]:
    if not exam_ids:
        return {}
    exams = {e.id: e for e in db.execute(select(Exam).where(Exam.id.in_(exam_ids))).scalars()}
    results = db.execute(select(ExamResult).where(ExamResult.exam_id.in_(exam_ids))).scalars().all()
    by_exam: dict[str, list[ExamResult]] = defaultdict(list)
    for r in results:
        by_exam[r.exam_id].append(r)
    out = {}
    for eid, e in exams.items():
        rows: dict[str, ResultRow] = {}
        subj: dict[str, list[SubjectVal]] = defaultdict(list)
        for er in by_exam.get(eid, []):
            rr = ResultRow(eid, er.student_id, _net(er), f(er.raw_score), er.class_id, er.group_id, er.center_id)
            for sr in er.subjects:
                sv = SubjectVal(sr.subject.code, sr.subject.name, sr.question_count, sr.correct, sr.wrong, sr.blank, _subject_net(sr), _subject_pct(sr))
                rr.subjects[sv.code] = sv
                subj[sv.code].append(sv)
            rows[er.student_id] = rr
        nets = sorted(r.net for r in rows.values() if r.net is not None)
        scores = sorted(r.score for r in rows.values() if r.score is not None)
        sm = {}
        order = {es.subject.code: es.display_order for es in e.subjects}
        for code, vals in subj.items():
            def avg(attr):
                xs = [getattr(v, attr) for v in vals if getattr(v, attr) is not None]
                return st.fmean(xs) if xs else None
            sm[code] = {"code": code, "name": vals[0].name, "q": vals[0].q, "order": order.get(code, 99), "net": avg("net"), "percent": avg("percent"),
                        "correct": avg("correct"), "wrong": avg("wrong"), "blank": avg("blank"),
                        "std": st.pstdev([v.net for v in vals if v.net is not None]) if len(vals) > 1 else None}
        cm: dict[int, list[float]] = defaultdict(list)
        for r in rows.values():
            if r.class_id and r.net is not None:
                cm[r.class_id].append(r.net)
        out[eid] = ExamStat(eid, e.name, e.exam_date, e.exam_type_id, e.center_id, len(rows),
                            st.fmean(nets) if nets else None, st.pstdev(nets) if len(nets) > 1 else None, st.median(nets) if nets else None,
                            st.fmean(scores) if scores else None, st.pstdev(scores) if len(scores) > 1 else None,
                            nets[0] if nets else None, nets[-1] if nets else None, dict(sorted(sm.items(), key=lambda kv: kv[1]["order"])),
                            nets, scores, {k: st.fmean(v) for k, v in cm.items()}, rows)
    return out


def percentile_in(sorted_vals: list[float], v: float) -> float | None:
    if not sorted_vals or v is None:
        return None
    below = sum(1 for x in sorted_vals if x < v)
    equal = sum(1 for x in sorted_vals if x == v)
    return 100.0 * (below + 0.5 * equal) / len(sorted_vals)


def rank_in(stat: ExamStat, student_id: str) -> int | None:
    r = stat.results.get(student_id)
    if not r:
        return None
    if r.score is not None and len(stat.scores_sorted) == stat.n:
        return 1 + sum(1 for x in stat.results.values() if x.score is not None and x.score > r.score)
    if r.net is None:
        return None
    return 1 + sum(1 for x in stat.results.values() if x.net is not None and x.net > r.net)


def zscore(stat: ExamStat, v: float | None, min_n: int) -> float | None:
    if v is None or stat.mean is None or not stat.std or stat.n < min_n:
        return None
    return (v - stat.mean) / stat.std


def slope(ys: list[float]) -> float | None:
    if len(ys) < 3:
        return None
    xs = list(range(len(ys)))
    mx, my = st.fmean(xs), st.fmean(ys)
    den = sum((x - mx) ** 2 for x in xs)
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True)) / den if den else None


def student_exam_ids(db: Session, student_id: str, exam_type_id: int | None) -> list[str]:
    q = select(Exam.id).join(ExamResult, ExamResult.exam_id == Exam.id).where(ExamResult.student_id == student_id, Exam.deleted_at.is_(None))
    if exam_type_id:
        q = q.where(Exam.exam_type_id == exam_type_id)
    return list(db.execute(q.order_by(Exam.exam_date, Exam.created_at)).scalars())


def student_series(db: Session, student_id: str, exam_type_id: int, stats: dict[str, ExamStat] | None = None,
                   date_from: date | None = None, date_to: date | None = None) -> list[dict]:
    ids = student_exam_ids(db, student_id, exam_type_id)
    stats = stats if stats is not None else load_exam_stats(db, ids)
    min_n = get_setting(db, "alert_thresholds")["min_participants_for_z"]
    series = []
    for eid in ids:
        s = stats.get(eid)
        if not s:
            continue
        if date_from and s.date < date_from or date_to and s.date > date_to:
            continue
        r = s.results.get(student_id)
        if not r:
            continue
        cls_mean = s.class_means.get(r.class_id) if r.class_id else None
        series.append({
            "exam_id": eid, "exam_name": s.name, "exam_date": s.date.isoformat(), "net": r.net, "score": r.score,
            "exam_mean": r2(s.mean), "exam_std": r2(s.std), "exam_n": s.n, "class_mean": r2(cls_mean),
            "z": r2(zscore(s, r.net, min_n), 3), "rank": rank_in(s, student_id),
            "percentile": r2(percentile_in(s.nets_sorted, r.net), 1),
            "diff_from_mean": r2(r.net - s.mean) if r.net is not None and s.mean is not None else None,
            "diff_from_class": r2(r.net - cls_mean) if r.net is not None and cls_mean is not None else None,
            "subjects": {code: {"name": v.name, "q": v.q, "correct": v.correct, "wrong": v.wrong, "blank": v.blank, "net": v.net, "percent": v.percent,
                                "exam_mean_net": r2(s.subject_means.get(code, {}).get("net")),
                                "exam_mean_percent": r2(s.subject_means.get(code, {}).get("percent"))}
                         for code, v in r.subjects.items()},
        })
    return series


def common_participant_change(stats: dict[str, ExamStat], prev_id: str, last_id: str, student_id: str) -> dict | None:
    a, b = stats.get(prev_id), stats.get(last_id)
    if not a or not b:
        return None
    common = [sid for sid in a.results if sid in b.results and a.results[sid].net is not None and b.results[sid].net is not None]
    if len(common) < 5:
        return {"n_common": len(common), "mean_change": None, "relative_change": None}
    mean_change = st.fmean(b.results[s].net - a.results[s].net for s in common)
    sa, sb = a.results.get(student_id), b.results.get(student_id)
    own = sb.net - sa.net if sa and sb and sa.net is not None and sb.net is not None else None
    return {"n_common": len(common), "mean_change": r2(mean_change), "relative_change": r2(own - mean_change) if own is not None else None}


def participation(db: Session, student_id: str, exam_type_id: int) -> dict:
    rows = db.execute(select(ExamParticipant.status).join(Exam, Exam.id == ExamParticipant.exam_id).where(
        ExamParticipant.student_id == student_id, Exam.exam_type_id == exam_type_id, Exam.has_expected_list.is_(True), Exam.deleted_at.is_(None))).scalars().all()
    if not rows:
        return {"rate": None, "expected": 0, "attended": 0, "note": "Beklenen katılımcı listesi olan sınav yok; katılım oranı hesaplanamaz."}
    att = sum(1 for s in rows if s == "attended")
    return {"rate": r2(100 * att / len(rows), 1), "expected": len(rows), "attended": att, "note": None}


def active_goal(db: Session, student, exam_type_id: int) -> dict:
    g = db.execute(select(StudentGoal).where(StudentGoal.student_id == student.id, StudentGoal.exam_type_id == exam_type_id,
                                             StudentGoal.status == "active", StudentGoal.subject_id.is_(None)).order_by(StudentGoal.created_at.desc())).scalars().first()
    if g:
        return {"target_net": f(g.target_net), "target_score": f(g.target_score), "target_date": g.target_date.isoformat() if g.target_date else None, "goal_id": g.id}
    return {"target_net": f(student.target_net), "target_score": f(student.target_score), "target_date": None, "goal_id": None}


def student_metrics(db: Session, student, exam_type_id: int, series: list[dict] | None = None, stats: dict[str, ExamStat] | None = None) -> dict:
    ids = student_exam_ids(db, student.id, exam_type_id)
    stats = stats if stats is not None else load_exam_stats(db, ids)
    series = series if series is not None else student_series(db, student.id, exam_type_id, stats)
    nets = [s["net"] for s in series if s["net"] is not None]
    n = len(nets)
    m: dict = {"exam_count": n, "insufficient_data": n < 2}
    m["last_net"] = nets[-1] if n else None
    m["last_score"] = series[-1]["score"] if series else None
    m["first_net"] = nets[0] if n else None
    m["max_net"] = max(nets) if n else None
    m["min_net"] = min(nets) if n else None
    m["mean_net"] = r2(st.fmean(nets)) if n else None
    m["change_first_last"] = r2(nets[-1] - nets[0]) if n >= 2 else None
    m["change_last"] = r2(nets[-1] - nets[-2]) if n >= 2 else None
    m["ma3"] = r2(st.fmean(nets[-3:])) if n >= 3 else None
    m["ma5"] = r2(st.fmean(nets[-5:])) if n >= 5 else None
    m["std"] = r2(st.pstdev(nets)) if n >= 3 else None
    last5 = nets[-5:]
    m["volatility_last5"] = r2(st.pstdev(last5)) if len(last5) >= 3 else None
    if m["volatility_last5"] is None:
        m["stability"] = None
    else:
        m["stability"] = "istikrarlı" if m["volatility_last5"] < 5 else ("orta" if m["volatility_last5"] < 10 else "dalgalı")
    m["trend_slope"] = r2(slope(nets))
    zs = [s["z"] for s in series if s["z"] is not None]
    m["last_z"] = series[-1]["z"] if series else None
    m["z_change_last"] = r2(series[-1]["z"] - series[-2]["z"], 3) if len(series) >= 2 and series[-1]["z"] is not None and series[-2]["z"] is not None else None
    m["mean_z"] = r2(st.fmean(zs), 3) if zs else None
    m["last_rank"] = series[-1]["rank"] if series else None
    m["last_exam_n"] = series[-1]["exam_n"] if series else None
    m["last_percentile"] = series[-1]["percentile"] if series else None
    m["diff_from_mean"] = series[-1]["diff_from_mean"] if series else None
    m["diff_from_class"] = series[-1]["diff_from_class"] if series else None
    m["common_change"] = common_participant_change(stats, series[-2]["exam_id"], series[-1]["exam_id"], student.id) if len(series) >= 2 else None
    # boş / doğruluk oranları (son sınav)
    if series:
        subs = series[-1]["subjects"].values()
        q = sum(s["q"] for s in subs)
        blank = sum(s["blank"] or 0 for s in subs)
        corr = sum(s["correct"] or 0 for s in subs)
        wrong = sum(s["wrong"] or 0 for s in subs)
        m["blank_ratio"] = r2(blank / q, 3) if q else None
        m["accuracy"] = r2(corr / (corr + wrong), 3) if corr + wrong else None
        m["wrong_ratio"] = r2(wrong / (corr + wrong), 3) if corr + wrong else None
    else:
        m["blank_ratio"] = m["accuracy"] = m["wrong_ratio"] = None
    # ders bazında değişim
    subj_changes = {}
    if len(series) >= 2:
        a, b = series[-2]["subjects"], series[-1]["subjects"]
        for code, v in b.items():
            if code in a and v["net"] is not None and a[code]["net"] is not None:
                subj_changes[code] = {"name": v["name"], "change": r2(v["net"] - a[code]["net"]), "last": v["net"]}
    m["subject_changes"] = subj_changes
    subj_avgs = defaultdict(list)
    for s in series:
        for code, v in s["subjects"].items():
            if v["percent"] is not None:
                subj_avgs[code].append((v["name"], v["percent"]))
    m["subject_mean_percent"] = {c: {"name": v[0][0], "percent": r2(st.fmean(x[1] for x in v))} for c, v in subj_avgs.items()}
    goal = active_goal(db, student, exam_type_id)
    m["goal"] = goal
    m["goal_gap_net"] = r2(goal["target_net"] - nets[-1]) if goal["target_net"] is not None and n else None
    m["goal_gap_score"] = r2(goal["target_score"] - m["last_score"]) if goal["target_score"] is not None and m["last_score"] is not None else None
    m["participation"] = participation(db, student.id, exam_type_id)
    m["last_exam_id"] = series[-1]["exam_id"] if series else None
    m["sparkline"] = nets[-10:]
    return m


def bulk_student_summaries(db: Session, student_ids: list[str], exam_type_id: int) -> dict[str, dict]:
    """Öğrenci listesi için hafif özet (tek sorgu grubuyla)."""
    if not student_ids:
        return {}
    rows = db.execute(
        select(ExamResult.student_id, ExamResult.exam_id, ExamResult.raw_total_net, ExamResult.calc_total_net, ExamResult.raw_score, Exam.exam_date)
        .join(Exam, Exam.id == ExamResult.exam_id)
        .where(ExamResult.student_id.in_(student_ids), Exam.exam_type_id == exam_type_id, Exam.deleted_at.is_(None))
        .order_by(Exam.exam_date, Exam.created_at)
    ).all()
    per: dict[str, list] = defaultdict(list)
    for sid, eid, raw, calc, score, d in rows:
        per[sid].append((eid, f(raw if raw is not None else calc), f(score), d))
    out = {}
    for sid in student_ids:
        items = per.get(sid, [])
        nets = [x[1] for x in items if x[1] is not None]
        out[sid] = {
            "exam_count": len(items), "last_net": nets[-1] if nets else None, "mean_net": r2(st.fmean(nets)) if nets else None,
            "max_net": max(nets) if nets else None, "last_score": items[-1][2] if items else None,
            "change": r2(nets[-1] - nets[-2]) if len(nets) >= 2 else None, "change_total": r2(nets[-1] - nets[0]) if len(nets) >= 2 else None,
            "trend": None if len(nets) < 2 else ("up" if nets[-1] - nets[-2] >= 1 else ("down" if nets[-1] - nets[-2] <= -1 else "stable")),
            "sparkline": nets[-10:], "last_exam_id": items[-1][0] if items else None, "last_exam_date": items[-1][3].isoformat() if items else None,
        }
    return out


def exam_detail_stats(db: Session, exam: Exam, visible_ids: set[str] | None) -> dict:
    stats = load_exam_stats(db, [exam.id])[exam.id]
    hist = histogram(stats.nets_sorted, exam)
    min_n = get_setting(db, "alert_thresholds")["min_participants_for_z"]
    ranking = []
    for sid, r in stats.results.items():
        if visible_ids is not None and sid not in visible_ids:
            continue
        ranking.append({"student_id": sid, "net": r.net, "score": r.score, "rank": rank_in(stats, sid), "class_id": r.class_id,
                        "percentile": r2(percentile_in(stats.nets_sorted, r.net), 1), "z": r2(zscore(stats, r.net, min_n), 2),
                        "subjects": {c: {"correct": v.correct, "wrong": v.wrong, "blank": v.blank, "net": v.net, "percent": v.percent} for c, v in r.subjects.items()}})
    ranking.sort(key=lambda x: (x["rank"] or 10 ** 6))
    return {
        "n": stats.n, "mean": r2(stats.mean), "median": r2(stats.median), "std": r2(stats.std), "min_net": stats.min_net, "max_net": stats.max_net,
        "score_mean": r2(stats.score_mean), "score_std": r2(stats.score_std),
        "score_min": stats.scores_sorted[0] if stats.scores_sorted else None, "score_max": stats.scores_sorted[-1] if stats.scores_sorted else None,
        "subjects": [{k: (r2(v) if isinstance(v, float) else v) for k, v in s.items()} for s in stats.subject_means.values()],
        "histogram": hist, "class_means": {str(k): r2(v) for k, v in stats.class_means.items()}, "ranking": ranking,
    }


def max_total_questions(exam: Exam) -> int:
    return sum(es.question_count for es in exam.subjects) or 90


def histogram(nets: list[float], exam: Exam, bins: int = 10) -> list[dict]:
    if not nets:
        return []
    top = max_total_questions(exam)
    width = top / bins
    out = []
    for i in range(bins):
        lo, hi = i * width, (i + 1) * width
        cnt = sum(1 for x in nets if (lo <= x < hi) or (i == bins - 1 and x == hi))
        out.append({"from": r2(lo, 1), "to": r2(hi, 1), "label": f"{lo:.0f}-{hi:.0f}", "count": cnt})
    return out


def success_bands(nets: list[float], exam: Exam) -> list[dict]:
    top = max_total_questions(exam)
    bands = [("0-%25", 0, 0.25), ("%25-%50", 0.25, 0.5), ("%50-%75", 0.5, 0.75), ("%75-%100", 0.75, 1.01)]
    return [{"label": lbl, "count": sum(1 for x in nets if lo * top <= x < hi * top)} for lbl, lo, hi in bands]


def decimal_or_none(v) -> Decimal | None:
    return Decimal(str(v)) if v is not None else None


def exam_subject_list(exam: Exam) -> list[dict]:
    return [{"code": es.subject.code, "name": es.subject.name, "question_count": es.question_count} for es in exam.subjects]


_ = ExamSubject
