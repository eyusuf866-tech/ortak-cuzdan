"""Uçtan uca test için TAMAMEN SENTETİK bir Crystal Reports LGS PDF'i üretir.

Gerçek öğrenci verisi kullanılmaz. İsimler geliştirme ortamındaki sentetik demo verisiyle
(scripts/sentetik_demo.py, merkez 1) aynı listeden gelir, böylece eşleştirme adımı sınanır.
Kullanım: backend/.venv/bin/python e2e/make_pdf.py <çıktı.pdf>
"""
import json
import sys
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(BACKEND))

from tests.fixtures.synthetic_pdf import build_pdf, make_students  # noqa: E402

out = Path(sys.argv[1])
names = [s["name"] for s in make_students(86, seed=7)][:83]
names[5] = names[5][:-1] + ("a" if names[5][-1] != "a" else "e")  # bilinçli yazım hatası -> şüpheli eşleşme
students = make_students(83, seed=int(time.time()) % 997 + 101, real_numbers=0, names=names)
# Başlıktaki zaman damgası dosya özetini (hash) her çalıştırmada farklı kılar.
build_pdf(out, students, title=f"SENTETİK E2E DENEMESİ {int(time.time())}", missing_cells={(10, "matematik.D")})
# Test, eksik bırakılan hücreyi doğru değerle düzeltebilsin diye yan dosyaya yazılır.
out.with_suffix(".json").write_text(json.dumps({"missing_row": 10, "matematik_correct": students[10]["subjects"]["matematik"]["correct"]}))
print(out)
