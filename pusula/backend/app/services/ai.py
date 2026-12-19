"""Yapay zekâ destekli değerlendirme.

- Yapay zekâya yalnızca backend'in hesapladığı, kimlik bilgisinden arındırılmış istatistikler gönderilir.
  Ad, soyad, öğrenci numarası, telefon, veli bilgisi ve PDF ASLA gönderilmez.
- Sağlayıcı değiştirilebilir: anthropic | openai | rules (API anahtarı yoksa istatistik tabanlı kural motoru).
- Aynı girdi için tekrar API çağrısı yapılmaz (input_hash önbelleği).
- Aylık çağrı limiti yönetici ayarından okunur.
"""
from __future__ import annotations

import hashlib
import json
import logging
from datetime import UTC, datetime

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import AIAnalysis, Alert, Exam, ExamType, Student
from app.services import analytics
from app.services.settings_service import get_setting

log = logging.getLogger("pusula.ai")

STUDENT_SECTIONS = [
    ("genel", "Genel akademik değerlendirme"),
    ("guclu_dersler", "Güçlü dersler"),
    ("gelistirilecek_dersler", "Geliştirilmesi gereken dersler"),
    ("son_sinav", "Son sınav performansı"),
    ("uzun_vade", "Uzun vadeli gelişim"),
    ("kurum_konumu", "Kurum ortalamasına göre durum"),
    ("istikrar", "Performans istikrarı"),
    ("dikkat", "Dikkat edilmesi gereken değişimler"),
    ("calisma_onerileri", "Çalışma önerileri"),
    ("sonraki_hedef", "Bir sonraki sınav için gerçekçi hedef"),
    ("danisman_onerileri", "Danışman öğretmene öneriler"),
    ("motivasyon", "Öğrenciye motivasyon mesajı"),
    ("veli", "Veliye yönelik kısa değerlendirme"),
]
KIND_SECTIONS = {
    "detailed": [k for k, _ in STUDENT_SECTIONS],
    "short": ["genel", "guclu_dersler", "gelistirilecek_dersler", "sonraki_hedef"],
    "parent_summary": ["veli", "son_sinav", "uzun_vade", "calisma_onerileri"],
    "study_plan": ["gelistirilecek_dersler", "calisma_onerileri", "sonraki_hedef", "motivasyon"],
    "advisor": ["genel", "dikkat", "istikrar", "danisman_onerileri"],
}
KIND_LABELS = {
    "short": "Kısa analiz", "detailed": "Detaylı akademik analiz", "parent_summary": "Veli görüşme özeti",
    "study_plan": "Öğrenciye özel çalışma önerisi", "advisor": "Danışman öğretmen değerlendirmesi",
    "class": "Sınıf analizi", "center": "Kurum analizi", "branch": "Branş öğretmeni raporu",
}
GROUP_SECTIONS = [("genel", "Genel değerlendirme"), ("dersler", "Ders bazında durum"), ("dagilim", "Başarı dağılımı"),
                  ("dikkat", "Dikkat edilmesi gerekenler"), ("oneriler", "Öneriler")]
SECTION_TITLES = dict(STUDENT_SECTIONS) | dict(GROUP_SECTIONS)

SYSTEM_PROMPT = """Sen bir eğitim kurumunda YKS/LGS hazırlık kursu için çalışan deneyimli bir rehber öğretmen ve ölçme-değerlendirme uzmanısın.
Sana bir öğrencinin (veya bir grubun) backend tarafından hesaplanmış, kimliksizleştirilmiş deneme sınavı istatistikleri verilecek.

Kurallar:
- Yalnızca verilen verilere dayan. Veride olmayan konu, kazanım veya soru bilgisi uydurma.
- Hesaplama yapma; verilen hesaplanmış değerleri kullan. Sayıları değiştirme.
- Sınavların zorluğu farklı olabilir: ham net değişimini kurum ortalaması ve z-değeri (göreli konum) değişimiyle birlikte yorumla.
- "Kurum içi yüzdelik" yalnızca bu kurumdaki katılımcılar arasındaki konumdur; Türkiye geneli sıralama gibi sunma.
- Öğrencinin motivasyonu, psikolojisi veya ailesi hakkında kesin çıkarım ve teşhis yapma.
- "Tembel", "başarısız", "yetersiz" gibi damgalayıcı ifadeler kullanma. Destekleyici, saygılı, profesyonel bir eğitim dili kullan.
- Veri yetersizse (ör. tek sınav) bunu açıkça belirt ve kesin yorumdan kaçın.
- Somut ve uygulanabilir öneriler ver; genel, uzun ve süslü cümlelerden kaçın. Her bölüm 2-5 cümle olsun.
- Türkçe yaz. Öğrenciden "öğrenci" diye bahset; isim kullanma."""


def _hash(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()


def student_payload(db: Session, student: Student, exam_type: ExamType) -> dict:
    series = analytics.student_series(db, student.id, exam_type.id)
    m = analytics.student_metrics(db, student, exam_type.id, series=series)
    alerts = db.execute(select(Alert).where(Alert.student_id == student.id, Alert.exam_type_id == exam_type.id, Alert.is_active.is_(True))).scalars().all()
    # Kimlik içermeyen alanlar
    return {
        "sinav_turu": exam_type.code,
        "sinav_sayisi": len(series),
        "sinavlar": [{
            "sira": i + 1, "tarih": s["exam_date"], "toplam_net": s["net"], "puan": s["score"], "kurum_ortalamasi": s["exam_mean"],
            "kurum_std": s["exam_std"], "katilimci": s["exam_n"], "z": s["z"], "kurum_ici_yuzdelik": s["percentile"], "sira_no": s["rank"],
            "sinif_ortalamasi": s["class_mean"],
            "dersler": {v["name"]: {"soru": v["q"], "dogru": v["correct"], "yanlis": v["wrong"], "bos": v["blank"], "net": v["net"],
                                    "basari_yuzdesi": v["percent"], "kurum_ders_net_ort": v["exam_mean_net"]} for v in s["subjects"].values()},
        } for i, s in enumerate(series)],
        "metrikler": {k: m.get(k) for k in ("change_first_last", "change_last", "ma3", "ma5", "std", "stability", "trend_slope", "last_z", "z_change_last",
                                            "last_percentile", "diff_from_mean", "diff_from_class", "blank_ratio", "accuracy", "wrong_ratio",
                                            "goal_gap_net", "common_change", "subject_changes", "subject_mean_percent")},
        "hedef": {"hedef_net": m["goal"]["target_net"], "hedef_puan": m["goal"]["target_score"]},
        "katilim": m["participation"],
        "aktif_uyarilar": [{"seviye": a.level, "baslik": a.title, "neden": a.reason} for a in alerts],
        "_last_exam_id": m["last_exam_id"],
    }


def exam_group_payload(db: Session, exam: Exam, class_id: int | None = None) -> dict:
    d = analytics.exam_detail_stats(db, exam, None)
    rows = [r for r in d["ranking"] if class_id is None or r["class_id"] == class_id]
    nets = sorted(r["net"] for r in rows if r["net"] is not None)
    return {
        "sinav_turu": exam.exam_type.code, "tarih": exam.exam_date.isoformat(), "katilimci": len(rows),
        "ortalama_net": d["mean"] if class_id is None else (round(sum(nets) / len(nets), 2) if nets else None),
        "medyan": d["median"], "std": d["std"], "en_yuksek": d["max_net"], "en_dusuk": d["min_net"], "puan_ortalamasi": d["score_mean"],
        "dersler": d["subjects"], "net_dagilimi": d["histogram"], "basari_dilimleri": analytics.success_bands(nets, exam),
        "kapsam": "sınıf" if class_id else "kurum", "_last_exam_id": exam.id,
    }


def _schema(keys: list[str]) -> dict:
    return {"type": "object", "properties": {k: {"type": "string"} for k in keys} | {"veri_yeterliligi": {"type": "string"}},
            "required": keys + ["veri_yeterliligi"], "additionalProperties": False}


# ---------------- sağlayıcılar ----------------
class ProviderError(Exception):
    pass


def call_anthropic(payload: dict, keys: list[str], kind: str) -> tuple[dict, int, int, str]:
    import anthropic

    s = get_settings()
    if not s.anthropic_api_key:
        raise ProviderError("Anthropic API anahtarı tanımlı değil.")
    client = anthropic.Anthropic(api_key=s.anthropic_api_key, timeout=120)
    user = (f"Analiz türü: {KIND_LABELS.get(kind, kind)}\nİstenen bölümler: "
            + ", ".join(f"{k} ({SECTION_TITLES.get(k, k)})" for k in keys)
            + "\n'veri_yeterliligi' alanında verinin yeterli olup olmadığını tek cümleyle belirt.\n\nVeriler (JSON):\n"
            + json.dumps({k: v for k, v in payload.items() if not k.startswith("_")}, ensure_ascii=False, default=str))
    try:
        resp = client.beta.messages.create(
            model=s.anthropic_model,
            max_tokens=int(get_setting_cached("max_output_tokens", 2500)) * 3,
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": user}],
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": _schema(keys)}},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except anthropic.AuthenticationError as e:
        raise ProviderError("Anthropic API anahtarı geçersiz.") from e
    except anthropic.RateLimitError as e:
        raise ProviderError("Anthropic hız sınırına ulaşıldı.") from e
    except anthropic.APIStatusError as e:
        raise ProviderError(f"Anthropic API hatası ({e.status_code}).") from e
    except anthropic.APIConnectionError as e:
        raise ProviderError("Anthropic API'ye bağlanılamadı.") from e
    if resp.stop_reason == "refusal":
        raise ProviderError("Model isteği yanıtlamadı (refusal).")
    text = next((b.text for b in resp.content if b.type == "text"), None)
    if not text:
        raise ProviderError("Boş yanıt.")
    return json.loads(text), resp.usage.input_tokens, resp.usage.output_tokens, resp.model


def call_openai(payload: dict, keys: list[str], kind: str) -> tuple[dict, int, int, str]:
    s = get_settings()
    if not s.openai_api_key:
        raise ProviderError("OpenAI API anahtarı tanımlı değil.")
    user = (f"Analiz türü: {KIND_LABELS.get(kind, kind)}. Yalnızca şu anahtarlara sahip bir JSON nesnesi döndür: {', '.join(keys + ['veri_yeterliligi'])}.\n"
            + json.dumps({k: v for k, v in payload.items() if not k.startswith("_")}, ensure_ascii=False, default=str))
    try:
        r = httpx.post("https://api.openai.com/v1/chat/completions", timeout=120,
                       headers={"Authorization": f"Bearer {s.openai_api_key}"},
                       json={"model": s.openai_model, "response_format": {"type": "json_object"},
                             "messages": [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": user}]})
    except httpx.HTTPError as e:
        raise ProviderError("OpenAI API'ye bağlanılamadı.") from e
    if r.status_code != 200:
        raise ProviderError(f"OpenAI API hatası ({r.status_code}).")
    js = r.json()
    out = json.loads(js["choices"][0]["message"]["content"])
    u = js.get("usage", {})
    return out, u.get("prompt_tokens", 0), u.get("completion_tokens", 0), s.openai_model


_setting_cache: dict = {}


def get_setting_cached(key, default):
    return _setting_cache.get(key, default)


# ---------------- kural tabanlı değerlendirme (API anahtarı gerekmez) ----------------
def _fmt(x, nd=2):
    return "—" if x is None else f"{x:.{nd}f}".replace(".", ",")


def _sgn(x):
    return "—" if x is None else ("+" if x > 0 else "") + _fmt(x)


def rules_student(payload: dict, keys: list[str]) -> dict:
    ex = payload["sinavlar"]
    m = payload["metrikler"]
    n = len(ex)
    out: dict[str, str] = {}
    if not ex:
        return {k: "Bu sınav türünde kayıtlı sonuç yok." for k in keys} | {"veri_yeterliligi": "Veri yok."}
    last = ex[-1]
    subj_pct = m.get("subject_mean_percent") or {}
    ranked = sorted(subj_pct.values(), key=lambda v: -(v["percent"] or 0))
    strong = [v for v in ranked if (v["percent"] or 0) >= 50][:2] or ranked[:1]
    weak = [v for v in reversed(ranked) if v not in strong][:2]
    z = m.get("last_z")
    pos = None
    if z is not None:
        pos = "kurum ortalamasının belirgin üzerinde" if z >= 1 else "kurum ortalamasının üzerinde" if z >= 0.25 else (
            "kurum ortalaması civarında" if z > -0.25 else "kurum ortalamasının altında" if z > -1 else "kurum ortalamasının belirgin altında")
    out["genel"] = (f"Öğrenci bu sınav türünde {n} denemeye katılmıştır. Son denemede {_fmt(last['toplam_net'])} net"
                    + (f" ve {_fmt(last['puan'], 2)} puan" if last.get("puan") is not None else "") + " elde etmiştir."
                    + (f" Son sınavdaki konumu {pos} (z = {_fmt(z)})." if pos else ""))
    out["guclu_dersler"] = ("Ortalama başarı yüzdesine göre görece güçlü dersler: " + ", ".join(f"{v['name']} (%{_fmt(v['percent'], 1)})" for v in strong) + ".") if strong else "Ders verisi yok."
    out["gelistirilecek_dersler"] = ("Öncelikli destek alanları: " + ", ".join(f"{v['name']} (%{_fmt(v['percent'], 1)})" for v in weak) + ".") if weak else "Belirgin bir zayıf ders görünmüyor."
    out["son_sinav"] = f"Son sınavda kurum ortalaması {_fmt(last['kurum_ortalamasi'])} net, öğrencinin farkı {_fmt(m.get('diff_from_mean'))} net."
    if m.get("change_last") is not None:
        out["son_sinav"] += f" Bir önceki sınava göre ham değişim {_sgn(m['change_last'])} net"
        if m.get("z_change_last") is not None:
            out["son_sinav"] += f"; göreli konum değişimi {_sgn(m['z_change_last'])} standart sapma"
        out["son_sinav"] += "."
        cc = m.get("common_change") or {}
        if cc.get("mean_change") is not None:
            out["son_sinav"] += (f" Her iki sınava da giren {cc['n_common']} öğrencinin ortalama değişimi {_sgn(cc['mean_change'])} net; "
                                     f"öğrencinin bu gruba göre farkı {_sgn(cc['relative_change'])} net.")
    if n >= 3:
        slope = m.get("trend_slope")
        trend = "yükselen" if slope and slope > 0.5 else "düşen" if slope and slope < -0.5 else "yatay"
        out["uzun_vade"] = f"İlk sınava göre değişim {_fmt(m.get('change_first_last'))} net. Genel eğilim {trend} (sınav başına {_fmt(slope)} net). Son 3 sınav ortalaması {_fmt(m.get('ma3'))} net."
    else:
        out["uzun_vade"] = "Uzun vadeli eğilim için en az 3 sınav sonucu gerekir; şu an veri yetersiz."
    out["kurum_konumu"] = (f"Son sınavda kurum içi yüzdelik konumu {_fmt(last.get('kurum_ici_yuzdelik'), 1)} (yalnızca bu kurumdaki katılımcılar arasında), sıralaması {last.get('sira_no')}/{last.get('katilimci')}."
                           if last.get("kurum_ici_yuzdelik") is not None else "Kurum içi konum hesaplanamadı.")
    out["istikrar"] = (f"Son sınavlardaki net standart sapması {_fmt(m.get('std'))}; performans {m.get('stability')} görünüyor." if m.get("stability") else "İstikrar değerlendirmesi için en az 3 sınav gerekir.")
    warns = [a for a in payload.get("aktif_uyarilar", []) if a["seviye"] in ("red", "orange", "yellow")]
    out["dikkat"] = (" ".join(f"{a['baslik']}: {a['neden']}" for a in warns[:3])) if warns else "Şu an aktif bir uyarı bulunmuyor."
    sugg = []
    for v in weak:
        sugg.append(f"{v['name']} için haftalık konu tekrarı ve düzenli soru çözümü planlanabilir.")
    if (m.get("blank_ratio") or 0) >= 0.3:
        sugg.append(f"Boş bırakma oranı %{_fmt((m['blank_ratio'] or 0) * 100, 0)}; süre yönetimi ve bilinen konularda soru deneme cesareti üzerinde çalışılabilir.")
    if (m.get("wrong_ratio") or 0) >= 0.4:
        sugg.append("Yanlış oranı yüksek; emin olunmayan sorularda eleme stratejisi ve hata analizi defteri önerilebilir.")
    out["calisma_onerileri"] = " ".join(sugg) or "Mevcut çalışma düzeninin sürdürülmesi ve denemelerden sonra hata analizi yapılması önerilir."
    base = m.get("ma3") or last["toplam_net"]
    if base is not None:
        tgt = base + max(2.0, (m.get("std") or 4) * 0.5)
        out["sonraki_hedef"] = f"Son sınavlara dayanarak bir sonraki deneme için gerçekçi hedef yaklaşık {_fmt(tgt, 1)} net olabilir."
        if m.get("goal_gap_net") is not None:
            out["sonraki_hedef"] += f" Belirlenen hedefe kalan fark {_fmt(m['goal_gap_net'])} net."
    else:
        out["sonraki_hedef"] = "Hedef önerisi için veri yok."
    out["danisman_onerileri"] = ("Öncelik: " + "; ".join(a["baslik"] for a in warns[:3]) + ". Görüşmede ders bazındaki değişimler birlikte incelenebilir.") if warns else "Düzenli takip yeterli görünüyor; olumlu gelişimler öğrenciyle paylaşılabilir."
    good = strong[0]["name"] if strong else None
    out["motivasyon"] = ("Emeğinin karşılığını görüyorsun; " + (f"özellikle {good} dersindeki başarın güçlü bir temel. " if good else "") +
                         "Küçük ve düzenli adımlarla bir sonraki denemede hedefine biraz daha yaklaşabilirsin.")
    out["veli"] = (f"Öğrenci son denemede {_fmt(last['toplam_net'])} net yapmıştır; kurum ortalaması {_fmt(last['kurum_ortalamasi'])} nettir. "
                   + (f"Güçlü olduğu alan {good}; " if good else "") + (f"desteklenmesi önerilen alan {weak[0]['name']}." if weak else ""))
    res = {k: out.get(k, "") for k in keys}
    res["veri_yeterliligi"] = "Veri yeterli." if n >= 3 else "Sınırlı veri: yorumlar ihtiyatlı değerlendirilmelidir."
    return res


def rules_group(payload: dict, keys: list[str]) -> dict:
    subs = sorted(payload["dersler"], key=lambda s: -(s.get("percent") or 0))
    out = {
        "genel": f"{payload['katilimci']} öğrencinin katıldığı sınavda ortalama {_fmt(payload['ortalama_net'])} net, medyan {_fmt(payload['medyan'])}, standart sapma {_fmt(payload['std'])}.",
        "dersler": " ".join(f"{s['name']}: ortalama net {_fmt(s.get('net'))}, başarı %{_fmt(s.get('percent'), 1)}." for s in subs),
        "dagilim": ", ".join(f"{b['label']}: {b['count']} öğrenci" for b in payload["basari_dilimleri"]) + ".",
        "dikkat": f"En düşük başarı oranı {subs[-1]['name']} dersinde (%{_fmt(subs[-1].get('percent'), 1)})." if subs else "",
        "oneriler": f"{subs[-1]['name']} dersinde ortak eksiklerin belirlenmesi için branş öğretmeniyle değerlendirme yapılabilir." if subs else "",
    }
    return {k: out.get(k, "") for k in keys} | {"veri_yeterliligi": "Tek sınav verisine dayanır."}


# ---------------- ana akış ----------------
def monthly_usage(db: Session) -> dict:
    start = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    q = select(func.count(), func.coalesce(func.sum(AIAnalysis.tokens_in), 0), func.coalesce(func.sum(AIAnalysis.tokens_out), 0)).where(
        AIAnalysis.created_at >= start, AIAnalysis.provider.in_(["anthropic", "openai"]))
    calls, tin, tout = db.execute(q).one()
    cfg = get_setting(db, "ai")
    s = get_settings()
    configured = (s.ai_provider == "anthropic" and bool(s.anthropic_api_key)) or (s.ai_provider == "openai" and bool(s.openai_api_key))
    return {"calls": calls, "tokens_in": int(tin), "tokens_out": int(tout), "limit": cfg["monthly_call_limit"], "enabled": cfg["enabled"],
            "provider": s.ai_provider if configured else "rules", "model": (s.anthropic_model if s.ai_provider == "anthropic" else s.openai_model) if configured else None,
            "configured": configured}


def run_analysis(db: Session, *, scope: str, scope_ref: str, kind: str, payload: dict, user_id: str, force: bool = False) -> AIAnalysis:
    keys = KIND_SECTIONS.get(kind) if scope == "student" else [k for k, _ in GROUP_SECTIONS]
    if not keys:
        raise ValueError("Geçersiz analiz türü")
    usage = monthly_usage(db)
    provider = usage["provider"] if usage["enabled"] else "rules"
    note = None
    if provider != "rules" and usage["calls"] >= usage["limit"]:
        provider, note = "rules", "Aylık yapay zekâ çağrı limiti doldu; istatistik tabanlı değerlendirme üretildi."
    input_hash = _hash({"p": {k: v for k, v in payload.items() if not k.startswith("_")}, "kind": kind, "provider": provider})
    if not force:
        cached = db.execute(select(AIAnalysis).where(AIAnalysis.input_hash == input_hash, AIAnalysis.kind == kind, AIAnalysis.scope_ref == scope_ref)
                            .order_by(AIAnalysis.created_at.desc())).scalars().first()
        if cached:
            return cached
    _setting_cache["max_output_tokens"] = get_setting(db, "ai")["max_output_tokens"]
    tin = tout = 0
    model = None
    try:
        if provider == "anthropic":
            out, tin, tout, model = call_anthropic(payload, keys, kind)
        elif provider == "openai":
            out, tin, tout, model = call_openai(payload, keys, kind)
        else:
            out = rules_student(payload, keys) if scope == "student" else rules_group(payload, keys)
    except (ProviderError, json.JSONDecodeError, KeyError) as e:
        log.warning("AI sağlayıcı hatası: %s", type(e).__name__)
        note = f"Yapay zekâ servisine ulaşılamadı ({e}); istatistik tabanlı değerlendirme üretildi."
        provider = "rules"
        out = rules_student(payload, keys) if scope == "student" else rules_group(payload, keys)
    if note:
        out["_not"] = note
    a = AIAnalysis(scope=scope, scope_ref=scope_ref, kind=kind, provider=provider, model=model, input_hash=input_hash,
                   input_payload={k: v for k, v in payload.items() if not k.startswith("_")}, output=out, latest_exam_id=payload.get("_last_exam_id"),
                   tokens_in=tin, tokens_out=tout, created_by=user_id)
    db.add(a)
    db.commit()
    return a


def serialize(a: AIAnalysis, current_last_exam_id: str | None) -> dict:
    out = a.edited_output or a.output
    keys = [k for k in out if not k.startswith("_") and k != "veri_yeterliligi"]
    return {"id": a.id, "kind": a.kind, "kind_label": KIND_LABELS.get(a.kind, a.kind), "provider": a.provider, "model": a.model, "status": a.status,
            "created_at": a.created_at.isoformat() if a.created_at else None, "approved_at": a.approved_at.isoformat() if a.approved_at else None,
            "sections": [{"key": k, "title": SECTION_TITLES.get(k, k), "content": out[k]} for k in keys],
            "data_sufficiency": out.get("veri_yeterliligi"), "note": out.get("_not"), "edited": a.edited_output is not None,
            "outdated": bool(current_last_exam_id and a.latest_exam_id != current_last_exam_id), "tokens": a.tokens_in + a.tokens_out}
