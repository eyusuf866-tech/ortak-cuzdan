"""Yazdırılabilir A4 PDF raporları (ReportLab + Türkçe karakter destekli DejaVu yazı tipi)."""
from __future__ import annotations

import io
import statistics as stt
from datetime import date, datetime
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.enums import TA_LEFT  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle  # noqa: E402
from reportlab.lib.units import cm  # noqa: E402
from reportlab.pdfbase import pdfmetrics  # noqa: E402
from reportlab.pdfbase.ttfonts import TTFont  # noqa: E402
from reportlab.pdfgen import canvas as rl_canvas  # noqa: E402
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle  # noqa: E402
from sqlalchemy import func, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.models import AIAnalysis, Alert, Center, Exam, ExamResult, ExamType, GuidanceNote, MeetingPeriod, ParentMeeting, SchoolClass, Student, User  # noqa: E402
from app.services import analytics  # noqa: E402
from app.services.ai import SECTION_TITLES  # noqa: E402
from app.services.settings_service import get_setting  # noqa: E402

FONT_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"
pdfmetrics.registerFont(TTFont("DejaVu", str(FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DejaVu-Bold", str(FONT_DIR / "DejaVuSans-Bold.ttf")))
plt.rcParams["font.family"] = "DejaVu Sans"

NAVY = colors.HexColor("#1e2a4a")
INDIGO = colors.HexColor("#4f46e5")
GRAY = colors.HexColor("#6b7280")
LINE = colors.HexColor("#e5e7eb")
GREEN = colors.HexColor("#059669")
RED = colors.HexColor("#dc2626")

S = {
    "title": ParagraphStyle("t", fontName="DejaVu-Bold", fontSize=16, leading=20, textColor=NAVY, spaceAfter=4),
    "sub": ParagraphStyle("s", fontName="DejaVu", fontSize=9, leading=12, textColor=GRAY, spaceAfter=10),
    "h2": ParagraphStyle("h2", fontName="DejaVu-Bold", fontSize=11.5, leading=15, textColor=NAVY, spaceBefore=10, spaceAfter=5),
    "body": ParagraphStyle("b", fontName="DejaVu", fontSize=9, leading=13, alignment=TA_LEFT),
    "small": ParagraphStyle("sm", fontName="DejaVu", fontSize=7.5, leading=10, textColor=GRAY),
    "cell": ParagraphStyle("c", fontName="DejaVu", fontSize=8, leading=10),
}


def tr_num(v, nd=2) -> str:
    if v is None:
        return "—"
    if isinstance(v, int):
        return f"{v:,}".replace(",", ".")
    return f"{v:,.{nd}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def tr_date(d) -> str:
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    months = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]
    return f"{d.day} {months[d.month - 1]} {d.year}"


class NumberedCanvas(rl_canvas.Canvas):
    """'Sayfa X / Y' için iki geçişli tuval."""

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self._saved = []

    def showPage(self):  # noqa: N802
        self._saved.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._saved)
        for st in self._saved:
            self.__dict__.update(st)
            self.setFont("DejaVu", 7.5)
            self.setFillColor(GRAY)
            self.drawRightString(A4[0] - 1.6 * cm, 1.0 * cm, f"Sayfa {self._pageNumber} / {total}")
            super().showPage()
        super().save()


def _table(data, widths=None, header=True, zebra=True, align_right_from=1):
    data = [[Paragraph(str(c), S["cell"]) if isinstance(c, str) and len(c) > 28 else c for c in row] for row in data]
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    style = [
        ("FONTNAME", (0, 0), (-1, -1), "DejaVu"), ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("ALIGN", (align_right_from, 0), (-1, -1), "RIGHT"),
    ]
    if header:
        style += [("FONTNAME", (0, 0), (-1, 0), "DejaVu-Bold"), ("TEXTCOLOR", (0, 0), (-1, 0), NAVY), ("LINEBELOW", (0, 0), (-1, 0), 0.8, NAVY)]
    if zebra:
        for i in range(1, len(data)):
            if i % 2 == 0:
                style.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#f8fafc")))
    t.setStyle(TableStyle(style))
    return t


def _chart_line(series: dict[str, list], labels: list[str], title: str, ylabel: str = "Net", h: float = 6.0) -> Image:
    fig, ax = plt.subplots(figsize=(7.2, 2.7), dpi=160)
    palette = ["#4f46e5", "#94a3b8", "#059669", "#d97706", "#dc2626", "#0891b2"]
    for i, (name, ys) in enumerate(series.items()):
        ax.plot(range(len(ys)), ys, marker="o", lw=2 if i == 0 else 1.4, ms=3.5, color=palette[i % len(palette)], label=name,
                ls="-" if i == 0 else "--")
    ax.set_xticks(range(len(labels)))
    ax.set_xticklabels(labels, fontsize=7, rotation=0)
    ax.set_title(title, fontsize=9, loc="left", color="#1e2a4a")
    ax.set_ylabel(ylabel, fontsize=8)
    ax.tick_params(labelsize=7)
    ax.grid(axis="y", color="#e5e7eb", lw=0.6)
    for sp in ("top", "right"):
        ax.spines[sp].set_visible(False)
    ax.legend(fontsize=7, frameon=False, loc="best")
    fig.tight_layout()
    return _img(fig, h)


def _chart_bar(labels: list[str], values: list[float], title: str, h: float = 5.5, ref: list[float] | None = None, ylabel: str = "%") -> Image:
    fig, ax = plt.subplots(figsize=(7.2, 2.5), dpi=160)
    x = range(len(labels))
    w = 0.38 if ref else 0.6
    ax.bar([i - (w / 2 if ref else 0) for i in x], values, width=w, color="#4f46e5", label="Öğrenci" if ref else None)
    if ref:
        ax.bar([i + w / 2 for i in x], ref, width=w, color="#cbd5e1", label="Kurum ortalaması")
        ax.legend(fontsize=7, frameon=False)
    ax.set_xticks(list(x))
    ax.set_xticklabels(labels, fontsize=7)
    ax.set_title(title, fontsize=9, loc="left", color="#1e2a4a")
    ax.set_ylabel(ylabel, fontsize=8)
    ax.tick_params(labelsize=7)
    ax.grid(axis="y", color="#e5e7eb", lw=0.6)
    for sp in ("top", "right"):
        ax.spines[sp].set_visible(False)
    fig.tight_layout()
    return _img(fig, h)


def _img(fig, h_cm: float) -> Image:
    buf = io.BytesIO()
    fig.savefig(buf, format="png")
    plt.close(fig)
    buf.seek(0)
    img = Image(buf, width=17.5 * cm, height=h_cm * cm)
    return img


def _build(path: Path, story: list, db: Session, title: str, subtitle: str) -> Path:
    inst = get_setting(db, "institution")

    def on_page(c, _doc):
        c.saveState()
        y = A4[1] - 1.2 * cm
        x = 1.6 * cm
        logo = inst.get("logo_path")
        if logo and Path(logo).exists():
            c.drawImage(logo, x, y - 0.75 * cm, width=1.1 * cm, height=1.1 * cm, preserveAspectRatio=True, mask="auto")
            x += 1.35 * cm
        c.setFont("DejaVu-Bold", 9)
        c.setFillColor(NAVY)
        c.drawString(x, y - 0.25 * cm, inst.get("name") or "")
        c.setFont("DejaVu", 7.5)
        c.setFillColor(GRAY)
        c.drawString(x, y - 0.65 * cm, (inst.get("subtitle") or "") + "  ·  PUSULA Akademik Gelişim ve Rehberlik Sistemi")
        c.drawRightString(A4[0] - 1.6 * cm, y - 0.25 * cm, tr_date(date.today()))
        c.setStrokeColor(LINE)
        c.line(1.6 * cm, y - 0.95 * cm, A4[0] - 1.6 * cm, y - 0.95 * cm)
        c.drawString(1.6 * cm, 1.0 * cm, "Kurum içi kullanım içindir. Yüzdelikler yalnızca kurumdaki katılımcılar arasındaki konumu gösterir.")
        c.restoreState()

    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=1.6 * cm, rightMargin=1.6 * cm, topMargin=2.6 * cm, bottomMargin=1.8 * cm,
                            title=title, author="PUSULA")
    doc.build([Paragraph(title, S["title"]), Paragraph(subtitle, S["sub"])] + story, onFirstPage=on_page, onLaterPages=on_page, canvasmaker=NumberedCanvas)
    return path


def _approved_ai(db: Session, student_id: str, kinds: list[str]) -> AIAnalysis | None:
    return db.execute(select(AIAnalysis).where(AIAnalysis.scope == "student", AIAnalysis.scope_ref == student_id, AIAnalysis.kind.in_(kinds),
                                               AIAnalysis.status == "approved").order_by(AIAnalysis.approved_at.desc())).scalars().first()


def _ai_story(a: AIAnalysis | None, only: list[str] | None = None) -> list:
    if not a:
        return []
    out = a.edited_output or a.output
    story = [Paragraph("Onaylanmış değerlendirme", S["h2"])]
    for k, v in out.items():
        if k.startswith("_") or k == "veri_yeterliligi" or (only and k not in only):
            continue
        story.append(Paragraph(f"<b>{SECTION_TITLES.get(k, k)}</b>", S["body"]))
        story.append(Paragraph(str(v), S["body"]))
        story.append(Spacer(1, 4))
    story.append(Paragraph(f"Öğretmen onayı: {tr_date(a.approved_at.date()) if a.approved_at else '—'}", S["small"]))
    return story


def _student_head(db: Session, st: Student) -> list:
    enr = sorted(st.enrollments, key=lambda e: e.academic_year_id, reverse=True)
    e = enr[0] if enr else None
    rows = [["Öğrenci", st.full_name, "Merkez", e.center.name if e else "—"],
            ["Öğrenci no", st.student_no or "—", "Grup / Sınıf", f"{e.group.name if e else '—'} / {e.school_class.name if e and e.school_class else '—'}"],
            ["Danışman", st.advisor.full_name if st.advisor else "—", "Hedef", st.target_school or "—"]]
    t = Table(rows, colWidths=[2.6 * cm, 6 * cm, 2.6 * cm, 6.3 * cm])
    t.setStyle(TableStyle([("FONTNAME", (0, 0), (-1, -1), "DejaVu"), ("FONTSIZE", (0, 0), (-1, -1), 8.5), ("TEXTCOLOR", (0, 0), (0, -1), GRAY),
                           ("TEXTCOLOR", (2, 0), (2, -1), GRAY), ("BOX", (0, 0), (-1, -1), 0.5, LINE), ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f8fafc")),
                           ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
    return [t, Spacer(1, 6)]


def student_report(db: Session, path: Path, st: Student, exam_type: ExamType, teacher_note: str | None = None, parent: bool = False,
                   allowed_subjects: set[str] | None = None) -> Path:
    series = analytics.student_series(db, st.id, exam_type.id)
    m = analytics.student_metrics(db, st, exam_type.id, series=series)
    story = _student_head(db, st)
    if not series:
        story.append(Paragraph("Bu sınav türünde kayıtlı sonuç bulunmuyor.", S["body"]))
        return _build(path, story, db, "Veli Bilgilendirme Raporu" if parent else "Bireysel Gelişim Raporu", exam_type.name)
    kpis = [["Son net", "Ortalama net", "En yüksek", "İlk sınava göre", "Son değişim", "Kurum içi yüzdelik"],
            [tr_num(m["last_net"]), tr_num(m["mean_net"]), tr_num(m["max_net"]), tr_num(m["change_first_last"]), tr_num(m["change_last"]),
             tr_num(m["last_percentile"], 1)]]
    story.append(_table(kpis, [2.9 * cm] * 6, align_right_from=0))
    labels = [f"{i + 1}. {s['exam_date'][5:].replace('-', '.')}" for i, s in enumerate(series)]
    story.append(Spacer(1, 6))
    story.append(_chart_line({"Öğrenci neti": [s["net"] for s in series], "Kurum ortalaması": [s["exam_mean"] for s in series]}, labels, "Toplam net gelişimi"))
    last = series[-1]
    subs = [(c, v) for c, v in last["subjects"].items() if allowed_subjects is None or c in allowed_subjects]
    story.append(_chart_bar([v["name"] for _, v in subs], [v["percent"] or 0 for _, v in subs], "Son sınav ders başarı yüzdeleri",
                            ref=[v["exam_mean_percent"] or 0 for _, v in subs]))
    story.append(Paragraph("Sınav geçmişi", S["h2"]))
    rows = [["Tarih", "Sınav", "Net", "Puan", "Kurum ort.", "Fark", "Sıra"]]
    for s in series:
        rows.append([tr_date(s["exam_date"]), s["exam_name"][:38], tr_num(s["net"]), tr_num(s["score"], 2), tr_num(s["exam_mean"]),
                     tr_num(s["diff_from_mean"]), f"{s['rank']}/{s['exam_n']}" if s["rank"] else "—"])
    story.append(_table(rows, [2.6 * cm, 5.6 * cm, 1.6 * cm, 1.9 * cm, 1.9 * cm, 1.6 * cm, 2.2 * cm], align_right_from=2))
    if not parent:
        last3 = series[-3:]
        story.append(Paragraph("Ders karşılaştırması (son sınavlar)", S["h2"]))
        head = ["Ders"] + [tr_date(s["exam_date"]) for s in last3] + ["Ortalama", "Değişim"]
        rows = [head]
        for code, v in subs:
            vals = [s["subjects"].get(code, {}).get("net") for s in last3]
            clean = [x for x in vals if x is not None]
            rows.append([v["name"]] + [tr_num(x) for x in vals] + [tr_num(stt.fmean(clean)) if clean else "—",
                                                                   tr_num(clean[-1] - clean[0]) if len(clean) >= 2 else "—"])
        story.append(_table(rows))
        story.append(Paragraph("Göstergeler", S["h2"]))
        rows = [["Gösterge", "Değer", "Açıklama"],
                ["Son 3 sınav ortalaması", tr_num(m["ma3"]), "Hareketli ortalama"],
                ["Standart sapma", tr_num(m["std"]), f"İstikrar: {m['stability'] or 'yetersiz veri'}"],
                ["Eğilim", tr_num(m["trend_slope"]), "Sınav başına ortalama net değişimi (doğrusal)"],
                ["Göreli konum (z)", tr_num(m["last_z"]), "Kurum ortalamasına göre standart sapma cinsinden"],
                ["Göreli değişim", tr_num(m["z_change_last"]), "Son iki sınav arasında z değişimi"],
                ["Boş oranı", tr_num((m["blank_ratio"] or 0) * 100, 1) + " %" if m["blank_ratio"] is not None else "—", "Son sınav"],
                ["Doğruluk oranı", tr_num((m["accuracy"] or 0) * 100, 1) + " %" if m["accuracy"] is not None else "—", "Cevaplanan sorular içinde"],
                ["Hedefe kalan net", tr_num(m["goal_gap_net"]), "Tanımlı hedef varsa"]]
        story.append(_table(rows, [5 * cm, 3 * cm, 9.5 * cm], align_right_from=1))
    if teacher_note:
        story.append(KeepTogether([Paragraph("Öğretmen değerlendirmesi", S["h2"]), Paragraph(teacher_note, S["body"])]))
    story += _ai_story(_approved_ai(db, st.id, ["parent_summary", "detailed", "short"] if parent else ["detailed", "advisor", "short"]),
                       only=["veli", "son_sinav", "uzun_vade", "calisma_onerileri"] if parent else None)
    return _build(path, story, db, "Veli Bilgilendirme Raporu" if parent else "Bireysel Öğrenci Gelişim Raporu", f"{exam_type.name} · {len(series)} sınav")


def exam_report(db: Session, path: Path, exam: Exam, visible_ids: set[str] | None, class_id: int | None = None) -> Path:
    d = analytics.exam_detail_stats(db, exam, visible_ids)
    ranking = [r for r in d["ranking"] if class_id is None or r["class_id"] == class_id]
    names = {s.id: s.full_name for s in db.execute(select(Student).where(Student.id.in_([r["student_id"] for r in ranking]))).scalars()}
    story = []
    kp = [["Katılımcı", "Ortalama", "Medyan", "Std. sapma", "En yüksek", "En düşük", "Puan ort."],
          [tr_num(d["n"]), tr_num(d["mean"]), tr_num(d["median"]), tr_num(d["std"]), tr_num(d["max_net"]), tr_num(d["min_net"]), tr_num(d["score_mean"])]]
    story.append(_table(kp, [2.5 * cm] * 7, align_right_from=0))
    story.append(Spacer(1, 6))
    story.append(_chart_bar([s["name"] for s in d["subjects"]], [s["percent"] or 0 for s in d["subjects"]], "Ders bazında başarı yüzdeleri"))
    story.append(_chart_bar([h["label"] for h in d["histogram"]], [h["count"] for h in d["histogram"]], "Net dağılımı", ylabel="Öğrenci"))
    rows = [["Ders", "Soru", "Ort. D", "Ort. Y", "Ort. B", "Ort. net", "Başarı %"]]
    for s in d["subjects"]:
        rows.append([s["name"], s["q"], tr_num(s["correct"]), tr_num(s["wrong"]), tr_num(s["blank"]), tr_num(s["net"]), tr_num(s["percent"])])
    story.append(Paragraph("Ders istatistikleri", S["h2"]))
    story.append(_table(rows))
    story.append(Paragraph("Öğrenci sıralaması" + (" (sınıf)" if class_id else ""), S["h2"]))
    rows = [["Sıra", "Öğrenci", "Net", "Puan", "Yüzdelik"]]
    for r in ranking:
        rows.append([r["rank"], names.get(r["student_id"], "—"), tr_num(r["net"]), tr_num(r["score"], 4), tr_num(r["percentile"], 1)])
    story.append(_table(rows, [1.4 * cm, 8 * cm, 2.4 * cm, 3 * cm, 2.6 * cm], align_right_from=2))
    title = "Sınıf Başarı Raporu" if class_id else "Sınav Değerlendirme Raporu"
    return _build(path, story, db, title, f"{exam.name} · {exam.center.name} · {tr_date(exam.exam_date)}")


def branch_report(db: Session, path: Path, exam_type: ExamType, subject_code: str, center_id: int | None, academic_year_id: int | None,
                  visible_ids: set[str] | None) -> Path:
    from app.api.branch import branch_analysis  # döngüsel içe aktarımı önlemek için

    d = branch_analysis(db, exam_type.id, subject_code, center_id, academic_year_id, visible_ids)
    story = []
    if d["timeline"]:
        story.append(_chart_line({"Ortalama başarı %": [t["percent"] for t in d["timeline"]]}, [t["date"][5:] for t in d["timeline"]],
                                 f"{d['subject_name']} – zaman içinde başarı", ylabel="%"))
        rows = [["Tarih", "Sınav", "Katılımcı", "Ort. net", "Başarı %", "Ort. boş"]]
        for t in d["timeline"]:
            rows.append([tr_date(t["date"]), t["exam_name"][:40], t["n"], tr_num(t["net"]), tr_num(t["percent"]), tr_num(t["blank"])])
        story.append(_table(rows, [2.6 * cm, 6.4 * cm, 2 * cm, 2 * cm, 2.2 * cm, 2.3 * cm]))
    for key, title in (("improvers", "En fazla gelişenler"), ("decliners", "En fazla gerileyenler"), ("high_blank", "Yüksek boş bırakanlar"),
                       ("support", "Desteğe ihtiyaç duyabilecek öğrenciler")):
        story.append(Paragraph(title, S["h2"]))
        items = d[key]
        if not items:
            story.append(Paragraph("Yeterli veri yok.", S["small"]))
            continue
        rows = [["Öğrenci", "Son net", "Değişim", "Boş"]] + [[i["full_name"], tr_num(i.get("last_net")), tr_num(i.get("change")), i.get("blank", "—")] for i in items]
        story.append(_table(rows, [8 * cm, 3 * cm, 3 * cm, 3.5 * cm]))
    return _build(path, story, db, "Branş Başarı Raporu", f"{d['subject_name']} · {exam_type.name}")


def center_compare_report(db: Session, path: Path, exam_type: ExamType, academic_year_id: int | None) -> Path:
    q = select(Exam).where(Exam.exam_type_id == exam_type.id, Exam.deleted_at.is_(None))
    if academic_year_id:
        q = q.where(Exam.academic_year_id == academic_year_id)
    exams = db.execute(q.order_by(Exam.exam_date)).scalars().all()
    stats = analytics.load_exam_stats(db, [e.id for e in exams])
    by_center: dict[str, list] = {}
    for e in exams:
        s = stats[e.id]
        by_center.setdefault(e.center.name, []).append(s)
    rows = [["Merkez", "Sınav", "Toplam katılım", "Ortalama net", "En yüksek ort.", "Son sınav ort."]]
    for c, ss in by_center.items():
        means = [s.mean for s in ss if s.mean is not None]
        rows.append([c, len(ss), sum(s.n for s in ss), tr_num(stt.fmean(means)) if means else "—", tr_num(max(means)) if means else "—", tr_num(ss[-1].mean)])
    story = [_table(rows, [6 * cm, 1.6 * cm, 2.6 * cm, 2.4 * cm, 2.4 * cm, 2.5 * cm])]
    if by_center:
        fig, ax = plt.subplots(figsize=(7.2, 2.7), dpi=160)
        for c, ss in by_center.items():
            ax.plot([s.date for s in ss], [s.mean for s in ss], marker="o", label=c, lw=1.6, ms=3)
        ax.set_title("Merkezlere göre ortalama net", fontsize=9, loc="left")
        ax.legend(fontsize=7, frameon=False)
        ax.tick_params(labelsize=7)
        ax.grid(axis="y", color="#e5e7eb", lw=0.6)
        fig.autofmt_xdate()
        fig.tight_layout()
        story.append(Spacer(1, 6))
        story.append(_img(fig, 6))
    story.append(Paragraph("Not: Merkezlerde katılımcı grupları farklı olabileceğinden ortalamalar doğrudan başarı karşılaştırması olarak yorumlanmamalıdır.", S["small"]))
    return _build(path, story, db, "Merkez Karşılaştırma Raporu", exam_type.name)


def guidance_report(db: Session, path: Path, period: MeetingPeriod | None, date_from: date | None, date_to: date | None, visible_ids: set[str] | None) -> Path:
    if period:
        date_from, date_to = period.start_date, period.end_date
    q = select(ParentMeeting)
    if date_from:
        q = q.where(ParentMeeting.meeting_date >= date_from)
    if date_to:
        q = q.where(ParentMeeting.meeting_date <= date_to)
    meetings = [m for m in db.execute(q).scalars() if visible_ids is None or m.student_id in visible_ids]
    by_teacher: dict[str, dict] = {}
    for m in meetings:
        t = m.teacher.full_name if m.teacher else "—"
        d = by_teacher.setdefault(t, {"total": 0, "done": 0, "unreachable": 0})
        d["total"] += 1
        d["done"] += m.status in ("gorusuldu", "tamamlandi")
        d["unreachable"] += m.status == "ulasilamadi"
    rows = [["Öğretmen", "Kayıt", "Görüşüldü/Tamamlandı", "Ulaşılamadı"]] + [[k, v["total"], v["done"], v["unreachable"]] for k, v in by_teacher.items()]
    story = [Paragraph("Görüşmeler", S["h2"]), _table(rows, [7 * cm, 2.5 * cm, 4.5 * cm, 3.5 * cm])]
    aq = select(Alert.level, func.count()).where(Alert.is_active.is_(True)).group_by(Alert.level)
    counts = dict(db.execute(aq).all())
    from app.services.alerts import LEVEL_LABEL

    story.append(Paragraph("Aktif uyarılar", S["h2"]))
    story.append(_table([["Seviye", "Sayı"]] + [[LEVEL_LABEL[k], counts.get(k, 0)] for k in ("red", "orange", "yellow", "green")], [8 * cm, 3 * cm]))
    open_alerts = db.execute(select(Alert, Student).join(Student, Student.id == Alert.student_id).where(
        Alert.is_active.is_(True), Alert.reviewed.is_(False), Alert.level.in_(["red", "orange"])).order_by(Alert.level, Alert.created_at.desc())).all()
    rows = [["Öğrenci", "Uyarı", "Seviye"]] + [[s.full_name, a.title, LEVEL_LABEL[a.level]] for a, s in open_alerts if visible_ids is None or s.id in visible_ids][:80]
    story.append(Paragraph("İncelenmemiş öncelikli uyarılar", S["h2"]))
    story.append(_table(rows, [6 * cm, 8 * cm, 3.5 * cm]))
    sub = f"{tr_date(date_from)} – {tr_date(date_to)}" if date_from and date_to else "Tüm zamanlar"
    return _build(path, story, db, "Rehberlik Takip Raporu", (period.name + " · " if period else "") + sub)


def monthly_report(db: Session, path: Path, year: int, month: int, visible_ids: set[str] | None) -> Path:
    start = date(year, month, 1)
    end = date(year + (month == 12), month % 12 + 1, 1)
    exams = db.execute(select(Exam).where(Exam.exam_date >= start, Exam.exam_date < end, Exam.deleted_at.is_(None)).order_by(Exam.exam_date)).scalars().all()
    stats = analytics.load_exam_stats(db, [e.id for e in exams])
    rows = [["Tarih", "Sınav", "Tür", "Merkez", "Katılımcı", "Ort. net"]]
    for e in exams:
        rows.append([tr_date(e.exam_date), e.name[:30], e.exam_type.code, e.center.name[:22], stats[e.id].n, tr_num(stats[e.id].mean)])
    story = [Paragraph("Ay içindeki sınavlar", S["h2"]), _table(rows, [2.6 * cm, 5 * cm, 1.4 * cm, 4.4 * cm, 1.8 * cm, 2.3 * cm])]
    alerts = db.execute(select(Alert.level, func.count()).where(Alert.created_at >= start, Alert.created_at < end).group_by(Alert.level)).all()
    meetings = db.execute(select(func.count()).select_from(ParentMeeting).where(ParentMeeting.meeting_date >= start, ParentMeeting.meeting_date < end)).scalar()
    new_students = db.execute(select(func.count()).select_from(Student).where(Student.created_at >= start, Student.created_at < end)).scalar()
    from app.services.alerts import LEVEL_LABEL

    story.append(Paragraph("Özet", S["h2"]))
    story.append(_table([["Gösterge", "Değer"], ["Yüklenen sınav", len(exams)], ["Yeni öğrenci kaydı", new_students], ["Görüşme kaydı", meetings]]
                        + [[f"Uyarı – {LEVEL_LABEL[k]}", v] for k, v in alerts], [9 * cm, 3 * cm]))
    _ = visible_ids
    return _build(path, story, db, "Aylık Yönetici Raporu", f"{['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'][month - 1]} {year}")


def term_report(db: Session, path: Path, exam_type: ExamType, academic_year_id: int, center_id: int | None, visible_ids: set[str] | None) -> Path:
    q = select(Exam.id).where(Exam.exam_type_id == exam_type.id, Exam.academic_year_id == academic_year_id, Exam.deleted_at.is_(None))
    if center_id:
        q = q.where(Exam.center_id == center_id)
    exam_ids = list(db.execute(q).scalars())
    sids = set(db.execute(select(ExamResult.student_id).where(ExamResult.exam_id.in_(exam_ids))).scalars()) if exam_ids else set()
    if visible_ids is not None:
        sids &= visible_ids
    students = db.execute(select(Student).where(Student.id.in_(sids), Student.deleted_at.is_(None))).scalars().all()
    summ = analytics.bulk_student_summaries(db, [s.id for s in students], exam_type.id)
    rows = [["Öğrenci", "Sınav", "Ortalama", "En yüksek", "Son", "Toplam değişim"]]
    for s in sorted(students, key=lambda s: -(summ[s.id]["mean_net"] or 0)):
        x = summ[s.id]
        rows.append([s.full_name, x["exam_count"], tr_num(x["mean_net"]), tr_num(x["max_net"]), tr_num(x["last_net"]), tr_num(x["change_total"])])
    story = [Paragraph(f"{len(exam_ids)} sınav · {len(students)} öğrenci", S["body"]), Spacer(1, 4), _table(rows, [6.5 * cm, 1.6 * cm, 2.3 * cm, 2.3 * cm, 2.2 * cm, 2.6 * cm])]
    story.append(Paragraph("Not: Katılmadığı sınavlar ortalamaya sıfır olarak katılmamıştır.", S["small"]))
    _ = Center, SchoolClass, User, GuidanceNote, datetime
    return _build(path, story, db, "Dönem Sonu Akademik Gelişim Raporu", exam_type.name)
