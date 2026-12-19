"""Uçtan uca API akışı (tamamen sentetik verilerle, ayrı test veritabanında).

Senaryo: PDF yükleme → önizleme → kararlar → kaydetme → ikinci ve üçüncü sınav → eşleştirme →
grafik/metrik güncellemesi → mükerrer dosya → geri alma → aynı isimli öğrenciler → Türkçe arama →
girilmeyen sınavın 0 sayılmaması → anahtarsız AI → rol izolasyonu → PDF/Excel çıktıları.
"""
from __future__ import annotations

import io
import json
from decimal import Decimal

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import get_settings
from app.core.db import Base, SessionLocal, engine
from app.main import app
from app.seed import seed
from tests.fixtures.synthetic_pdf import build_pdf, make_students

S = {}


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    assert engine.url.database == "pusula_test", "API testleri yalnızca test veritabanında çalışır"
    Base.metadata.drop_all(engine)
    with engine.begin() as c:
        c.execute(text("DROP TABLE IF EXISTS alembic_version"))
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        seed(db)
    d = tmp_path_factory.mktemp("pdf")
    first = make_students(86, seed=7)
    names = [s["name"] for s in first]
    # 2. sınav: aynı öğrencilerden 80'i (son 6 öğrenci girmedi), biraz daha yüksek başarı
    second = make_students(80, seed=11, ability_shift=0.05, names=names[:80])
    for a, b in zip(first[:80], second):
        b["no"], b["group"] = a["no"], a["group"]
    # 3. sınav: farklı seed, aynı isimler
    third = make_students(80, seed=13, ability_shift=0.08, names=names[:80])
    for a, b in zip(first[:80], third):
        b["no"], b["group"] = a["no"], a["group"]
    S["truth1"], S["truth2"], S["truth3"] = first, second, third
    S["pdf1"] = build_pdf(d / "s1.pdf", first).read_bytes()
    S["pdf2"] = build_pdf(d / "s2.pdf", second, title="SENTETİK KURUM - 2. DENEME").read_bytes()
    S["pdf3"] = build_pdf(d / "s3.pdf", third, title="SENTETİK KURUM - 3. DENEME").read_bytes()
    with TestClient(app) as c:
        r = c.post("/api/auth/login", json={"email": get_settings().admin_email, "password": get_settings().admin_password})
        assert r.status_code == 200, r.text
        c.headers["Authorization"] = f"Bearer {r.json()['token']}"
        meta = c.get("/api/meta").json()
        S["meta"] = meta
        S["lgs"] = next(t for t in meta["exam_types"] if t["code"] == "LGS")
        S["year"] = next(y for y in meta["academic_years"] if y["is_current"])
        S["center"] = meta["centers"][0]
        S["center2"] = meta["centers"][1]
        yield c


def _meta(name, date, center=None):
    return {"exam_type_id": S["lgs"]["id"], "center_id": (center or S["center"])["id"], "academic_year_id": S["year"]["id"],
            "exam_name": name, "exam_date": date, "publisher": "Sentetik Yayın"}


def _upload(client, content, meta, name="sinav.pdf"):
    return client.post("/api/imports", files={"file": (name, content, "application/pdf")}, data={"meta": json.dumps(meta)})


def _decide_all_new_or_match(client, bid):
    b = client.get(f"/api/imports/{bid}").json()
    pending_new = [r["id"] for r in b["rows"] if r["decision"] == "pending" and r["match_status"] in ("new",)]
    if pending_new:
        r = client.post(f"/api/imports/{bid}/bulk-decision", json={"row_ids": pending_new, "decision": "new"})
        assert r.status_code == 200, r.text
    b = client.get(f"/api/imports/{bid}").json()
    for row in b["rows"]:
        if row["decision"] == "pending":
            assert row["candidates"], row
            r = client.post(f"/api/imports/{bid}/rows/{row['id']}/decision", json={"decision": "match", "student_id": row["candidates"][0]["student_id"]})
            assert r.status_code == 200, r.text
    return client.get(f"/api/imports/{bid}").json()


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_requires_auth():
    with TestClient(app) as c:
        assert c.get("/api/students").status_code == 401


def test_upload_preview(client):
    r = _upload(client, S["pdf1"], _meta("Deneme 1", "2026-10-10"))
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["status"] == "parsed" and b["page_count"] == 4
    S["b1"] = b["id"]
    full = client.get(f"/api/imports/{b['id']}").json()
    assert len(full["rows"]) == 86
    assert [sum(1 for r in full["rows"] if r["page"] == p) for p in (1, 2, 3, 4)] == [27, 27, 27, 5]
    assert all(r["status"] != "error" for r in full["rows"])
    assert all(r["match_status"] == "new" for r in full["rows"])
    # PDF'deki net ve puanlar kayıpsız
    t = S["truth1"][0]
    row = full["rows"][0]
    assert Decimal(str(row["data"]["total_net"])) == t["total"]
    assert Decimal(str(row["data"]["score"])) == t["score"]
    # sayfa görüntüsü
    img = client.get(f"/api/imports/{b['id']}/pages/1.png?highlight=10,10,100,20")
    assert img.status_code == 200 and img.content[:4] == b"\x89PNG"


def test_new_rows_default_and_meta_required(client):
    b = client.get(f"/api/imports/{S['b1']}").json()
    assert b["summary"]["ready_to_commit"] is True
    assert all(r["decision"] == "new" for r in b["rows"])
    # sınav adı olmadan kaydedilemez
    client.put(f"/api/imports/{S['b1']}/meta", json={"meta": {"exam_name": ""}})
    assert client.post(f"/api/imports/{S['b1']}/commit").status_code == 400
    client.put(f"/api/imports/{S['b1']}/meta", json={"meta": {"exam_name": "Deneme 1"}})


def test_commit_first(client):
    _decide_all_new_or_match(client, S["b1"])
    r = client.post(f"/api/imports/{S['b1']}/commit")
    assert r.status_code == 200, r.text
    res = r.json()
    S["exam1"] = res["exam_id"]
    lst = client.get("/api/students").json()
    assert len(lst["students"]) == 86


def test_duplicate_hash_rejected(client):
    r = _upload(client, S["pdf1"], _meta("Deneme 1 tekrar", "2026-10-10"))
    assert r.status_code == 409


def test_second_exam_matches_existing(client):
    r = _upload(client, S["pdf2"], _meta("Deneme 2", "2026-11-07"))
    assert r.status_code == 200, r.text
    bid = r.json()["id"]
    full = client.get(f"/api/imports/{bid}").json()
    statuses = [x["match_status"] for x in full["rows"]]
    assert statuses.count("matched") == 80, statuses
    _decide_all_new_or_match(client, bid)
    r = client.post(f"/api/imports/{bid}/commit")
    assert r.status_code == 200, r.text
    S["exam2"] = r.json()["exam_id"]
    assert len(client.get("/api/students").json()["students"]) == 86  # yeni öğrenci yok


def test_metrics_and_missing_exam_not_zero(client):
    lst = client.get("/api/students").json()["students"]
    by_name = {s["full_name"].upper(): s for s in lst}
    absent_name = S["truth1"][85]["name"]
    # İsimler kaydedilirken Türkçe başlık biçimine çevrilir; arama ile bul
    r = client.get("/api/students/search", params={"q": absent_name.split()[-1].lower()}).json()
    assert r
    first_two = client.get(f"/api/students/{lst[0]['id']}").json()
    assert len(first_two["series"]) in (1, 2)
    # 86. öğrenci 2. sınava girmedi: serisinde tek sınav olmalı, 0 net ile ikinci nokta eklenmemeli
    target = None
    for s in lst:
        if s["full_name"].upper().replace("İ", "I") == absent_name.upper().replace("İ", "I"):
            target = s
    if target is None:  # isim başlık biçiminde; normalize ile eşleştir
        from app.services.textnorm import normalize_name
        target = next(s for s in lst if normalize_name(s["full_name"]) == normalize_name(absent_name))
    d = client.get(f"/api/students/{target['id']}").json()
    assert len(d["series"]) == 1
    assert d["metrics"]["exam_count"] == 1 and d["metrics"]["insufficient_data"] is True
    assert d["metrics"]["participation"]["rate"] is None  # beklenen liste yokken devamsızlık uydurulmaz
    # 2 sınava giren öğrenci: değişim hesaplanmış
    from app.services.textnorm import normalize_name
    s0 = next(s for s in lst if normalize_name(s["full_name"]) == normalize_name(S["truth1"][0]["name"]))
    d0 = client.get(f"/api/students/{s0['id']}").json()
    assert len(d0["series"]) == 2
    expected = S["truth2"][0]["total"] - S["truth1"][0]["total"]
    assert Decimal(str(d0["metrics"]["change_last"])) == expected
    S["student0"] = s0["id"]
    S["absent"] = target["id"]
    assert by_name or True


def test_turkish_search(client):
    from app.services.textnorm import fold
    t = S["truth1"][0]["name"]
    last = t.split()[-1]
    q = fold(last).lower()  # ı/i, ş/s vb. farkları yok sayılmalı
    res = client.get("/api/students/search", params={"q": q}).json()
    assert any(r["id"] == S["student0"] for r in res), (q, res[:3])


def test_same_name_students_not_merged(client):
    # 2. merkezde, 1. sınavdaki bir isimle aynı isimde öğrenci içeren sentetik sınav
    names = [S["truth1"][0]["name"], "TEST KİŞİ BİR", "TEST KİŞİ İKİ"]
    st = make_students(3, seed=99, names=names, real_numbers=0)
    import pathlib
    import tempfile

    from tests.fixtures.synthetic_pdf import build_pdf as bp
    p = bp(pathlib.Path(tempfile.mkdtemp()) / "c2.pdf", st, title="SENTETİK MERKEZ 2")
    r = _upload(client, p.read_bytes(), _meta("Merkez 2 Deneme", "2026-11-08", S["center2"]))
    assert r.status_code == 200, r.text
    bid = r.json()["id"]
    rows = client.get(f"/api/imports/{bid}").json()["rows"]
    # Başka merkezdeki aynı isim otomatik eşleşmez; en fazla öneri olur
    assert rows[0]["match_status"] != "matched"
    ids = [x["id"] for x in rows]
    client.post(f"/api/imports/{bid}/bulk-decision", json={"row_ids": ids, "decision": "new"})
    assert client.post(f"/api/imports/{bid}/commit").status_code == 200
    from app.services.textnorm import normalize_name
    lst = client.get("/api/students", params={"q": S["truth1"][0]["name"].split()[-1]}).json()["students"]
    same = [s for s in lst if normalize_name(s["full_name"]) == normalize_name(names[0])]
    assert len(same) >= 2
    S["center2_exam_batch"] = bid


def test_third_exam_and_rollback(client):
    r = _upload(client, S["pdf3"], _meta("Deneme 3", "2026-12-05"))
    bid = r.json()["id"]
    _decide_all_new_or_match(client, bid)
    assert client.post(f"/api/imports/{bid}/commit").status_code == 200
    d = client.get(f"/api/students/{S['student0']}").json()
    assert len(d["series"]) == 3
    r = client.post(f"/api/imports/{bid}/rollback")
    assert r.status_code == 200, r.text
    d = client.get(f"/api/students/{S['student0']}").json()
    assert len(d["series"]) == 2
    # geri alınan dosya tekrar yüklenebilir
    r = _upload(client, S["pdf3"], _meta("Deneme 3", "2026-12-05"))
    assert r.status_code == 200
    client.post(f"/api/imports/{r.json()['id']}/discard")


def test_exam_detail_and_compare(client):
    e = client.get(f"/api/exams/{S['exam1']}").json()
    assert e["stats"]["n"] == 86
    cmp = client.get("/api/exams/compare/two", params={"a": S["exam1"], "b": S["exam2"]}).json()
    assert cmp["common"]["n"] == 80
    dash = client.get("/api/dashboard").json()
    assert dash["kpi"]["active_students"] >= 86


def test_alerts_generated(client):
    r = client.post("/api/alerts/run")
    assert r.status_code == 200, r.text
    a = client.get("/api/alerts").json()
    assert "alerts" in a and "counts" in a
    # absence uyarısı beklenen liste yokken üretilmemeli
    assert not any(x["rule_code"] == "absence" for x in a["alerts"])


def test_ai_rules_without_key(client):
    r = client.post(f"/api/ai/students/{S['student0']}", json={"kind": "detailed"})
    assert r.status_code == 200, r.text
    a = r.json()
    assert a["provider"] == "rules"
    payload_text = json.dumps(a.get("input_payload", {}), ensure_ascii=False)
    from app.services.textnorm import normalize_name
    assert normalize_name(S["truth1"][0]["name"]).split()[-1] not in normalize_name(payload_text)
    r2 = client.put(f"/api/ai/analyses/{a['id']}", json={"sections": {}, "approve": True})
    assert r2.status_code == 200 and r2.json()["status"] == "approved"


def test_reports_and_excel(client):
    for kind, extra in [("student", {"student_id": S["student0"]}), ("parent", {"student_id": S["student0"]}), ("exam", {"exam_id": S["exam1"]}),
                        ("branch", {"subject_code": "matematik"}), ("center_compare", {}), ("guidance", {}), ("monthly", {"year": 2026, "month": 11}),
                        ("term", {"academic_year_id": S["year"]["id"]})]:
        r = client.post("/api/reports", json={"kind": kind, **extra})
        assert r.status_code == 200, (kind, r.text)
        f = client.get(r.json()["url"])
        assert f.status_code == 200 and f.content[:4] == b"%PDF", kind
    x = client.get("/api/students/export.xlsx")
    assert x.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(x.content))
    assert wb.active.max_row >= 87
    x2 = client.get(f"/api/exams/{S['exam1']}/export.xlsx")
    assert x2.status_code == 200


def test_rbac_isolation(client):
    # Merkez 2 yöneticisi merkez 1 öğrencisini göremez
    r = client.post("/api/users", json={"email": "m2@test.local", "full_name": "Merkez İki", "role": "center_manager", "password": "GucluParola2026",
                                        "assignments": [{"center_id": S["center2"]["id"]}]})
    assert r.status_code == 200, r.text
    with TestClient(app) as c2:
        tok = c2.post("/api/auth/login", json={"email": "m2@test.local", "password": "GucluParola2026"}).json()["token"]
        c2.headers["Authorization"] = f"Bearer {tok}"
        assert c2.get(f"/api/students/{S['student0']}").status_code in (403, 404)
        lst = c2.get("/api/students").json()
        assert len(lst["students"]) == 3
        assert c2.get(f"/api/exams/{S['exam1']}").status_code in (403, 404)
        logs = c2.get("/api/admin/audit").json()
        assert logs and all(x["user"] == "Merkez İki" for x in logs)
        assert c2.get("/api/admin/backups").status_code == 403
        assert c2.put("/api/admin/settings/alert_thresholds", json={"value": {"absence": 1}}).status_code == 403
        assert c2.post("/api/reports", json={"kind": "monthly"}).status_code == 403


def test_login_lockout():
    with TestClient(app) as c:
        for _ in range(5):
            assert c.post("/api/auth/login", json={"email": "m2@test.local", "password": "yanlis"}).status_code == 401
        assert c.post("/api/auth/login", json={"email": "m2@test.local", "password": "GucluParola2026"}).status_code == 429


def test_goal_meeting_whatsapp(client):
    sid = S["student0"]
    r = client.post(f"/api/students/{sid}/goals", json={"exam_type_id": S["lgs"]["id"], "target_net": 95})
    assert r.status_code == 200, r.text
    d = client.get(f"/api/students/{sid}").json()
    assert d["metrics"]["goal"]["target_net"] == 95
    assert client.post(f"/api/students/{sid}/notes", json={"note": "Matematik çalışma planı konuşuldu.", "category": "akademik"}).status_code == 200
    r = client.post(f"/api/students/{sid}/meetings", json={"meeting_date": "2026-12-10", "status": "gorusuldu", "note": "Veli bilgilendirildi."})
    assert r.status_code == 200, r.text
    m = client.get(f"/api/students/{sid}/meetings").json()["meetings"]
    assert m and m[0]["academic_snapshot"]
    w = client.get(f"/api/students/{sid}/whatsapp").json()
    assert "text" in w and "otomatik" not in w["text"].lower()


def test_threshold_settings(client):
    r = client.put("/api/admin/settings/alert_thresholds", json={"value": {"significant_drop_net": 3}})
    assert r.status_code == 200 and r.json()["significant_drop_net"] == 3
    assert client.put("/api/admin/settings/alert_thresholds", json={"value": {"significant_drop_net": "abc"}}).status_code == 400
    assert client.post("/api/alerts/run").status_code == 200


def test_student_excel_import(client):
    tpl = client.get("/api/students/import/template.xlsx")
    assert tpl.status_code == 200
    wb = openpyxl.Workbook()
    ws = wb.active
    from app.services.excel import STUDENT_TEMPLATE
    ws.append(STUDENT_TEMPLATE)
    ws.append(["Deneme Öğrencisi Bir", "", "", "", "", S["center"]["name"], "8. sınıf LGS", "8-C", "", "70", "", ""])
    ws.append(["", "", "", "", "", "Olmayan Merkez", "8. sınıf LGS", "", "", "", "", ""])
    buf = io.BytesIO()
    wb.save(buf)
    files = {"file": ("ogr.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
    p = client.post("/api/students/import/preview", files=files).json()
    assert [r["action"] for r in p["rows"]] == ["create", "skip"]
    c = client.post("/api/students/import/commit", files=files)
    assert c.status_code == 200, c.text
    res = client.get("/api/students/search", params={"q": "deneme ogrencisi"}).json()
    assert len(res) == 1


def test_split_and_merge(client):
    sid = S["student0"]
    results = client.get(f"/api/students/{sid}/results").json()
    assert len(results) == 2
    r = client.post(f"/api/students/{sid}/split", json={"result_ids": [results[-1]["id"]], "new_full_name": "Ayrılmış Kayıt"})
    assert r.status_code == 200, r.text
    new_id = r.json()["new_student_id"]
    assert len(client.get(f"/api/students/{sid}/results").json()) == 1
    r = client.post(f"/api/students/{sid}/merge", json={"source_id": new_id})
    assert r.status_code == 200, r.text
    assert len(client.get(f"/api/students/{sid}/results").json()) == 2
