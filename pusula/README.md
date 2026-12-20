# PUSULA – Akademik Gelişim ve Rehberlik Sistemi

Beylikdüzü Belediyesi YKS ve LGS hazırlık kursları için deneme sınavı sonuçlarını PDF'ten okuyan,
öğrencileri sınavlar boyunca eşleştiren, gelişimi ve erken uyarıları izleyen, rehberlik ve veli
görüşmelerini kayda alan ve PDF/Excel raporlar üreten web uygulaması.

> Gerçek öğrenci verileri ve sınav PDF'leri **depoya eklenmez**. `.gitignore` tüm `*.pdf`, `*.xlsx`,
> `storage/`, `backups/`, `samples/*` ve `.env` dosyalarını dışarıda tutar.

## İçindekiler

- [Özellikler](#özellikler)
- [Hızlı kurulum (Docker)](#hızlı-kurulum-docker)
- [Geliştirme ortamı](#geliştirme-ortamı)
- [Testler](#testler)
- [PDF formatları](#pdf-formatları)
- [Güvenlik ve KVKK](#güvenlik-ve-kvkk)
- [Roller](#roller)
- [Proje yapısı](#proje-yapısı)

## Özellikler

| Alan | Ne yapar |
|---|---|
| Sınav yükleme | 4 adımlı sihirbaz: sınav bilgisi → PDF sürükle-bırak (ilerleme çubuğu) → Excel benzeri düzenlenebilir önizleme ve PDF sayfa görüntüsü → onay, özet ve geri alma. Aynı dosya (SHA-256) ikinci kez yüklenemez; benzer sınavlar uyarılır; kayıt tek işlemde (transaction) yapılır. |
| PDF okuma | Crystal Reports LGS "Genel" listesi PyMuPDF koordinatlarıyla okunur. Türkçe ondalıklar `Decimal` ile kayıpsız işlenir. Başlıklar, sayfa numaraları ve ORTALAMALAR satırı ayıklanır; her satırın kaynak sayfa/satırı ve ham metni saklanır. PDF'teki netler korunur, hesaplanan değerler ayrıca tutulur, farklar uyarı olarak gösterilir. |
| Bilinmeyen format | Sütun eşleştirme ekranı (genel tablo okuyucu). Metin katmanı olmayan PDF'ler için OCR (sunucuda Tesseract varsa). |
| Eşleştirme | Her öğrenciye UUID. Sıra: doğrulanmış numara → onaylı takma ad → aynı merkez+yılda tek tam ad → benzer isim **önerisi** → elle. Benzer isimler asla otomatik birleştirilmez. Satır bazında: eşleştir / yeni / sonra / atla / adı düzelt. Birleştirme, yanlış birleştirmeyi ayırma, Excel ile toplu öğrenci aktarımı. |
| Genel bakış | KPI kartları, sınavlara göre ortalama ve medyan, başarı dağılımı, ders yüzdeleri, takip listeleri. LGS/TYT/AYT asla karıştırılmaz. |
| Öğrenciler | Türkçe karakterden bağımsız anlık arama, filtreler, mini trend grafiği, sıralanabilir/gizlenebilir sütunlar, Excel çıktısı. |
| Öğrenci profili | 9 sekme: genel gelişim (net/puan/z/yüzdelik), dersler, sınav geçmişi (renkli değişim, hücre ayrıntısı), uyarılar, hedefler, rehberlik notları, veli görüşmeleri, yapay zekâ analizi, kayıt bilgileri. |
| İstatistik | Ham ve göreli (z) değişim, ortak katılımcı analizi, kurum içi yüzdelik (ulusal değil). Girmediği sınav 0 sayılmaz. |
| Erken uyarı | 4 seviye, düzenlenebilir eşikler. Devamsızlık uyarısı yalnızca beklenen katılımcı listesi olan sınavlarda üretilir. Psikolojik tanı içermez. |
| Rehberlik | Notlar, görüşme kayıtları (önceki görüşmeden bu yana değişim), arama dönemleri ve öğretmen istatistikleri, WhatsApp için **yalnızca kopyalanacak metin** (otomatik gönderim yok). |
| Branş analizi | Ders bazında zaman serisi, sınıf karşılaştırması, yükselen/düşen/çok boş bırakan/destek gereken öğrenciler. |
| Raporlar | 9 PDF rapor türü (öğrenci, veli, sınıf, branş, sınav, merkez karşılaştırma, rehberlik, aylık, dönem sonu): logo, Türkçe yazı tipi, sayfa numarası, A4. Excel dışa aktarımı. |
| Ayarlar | Kurum ve logo, merkez/yıl/grup/sınıf, dersler, kullanıcılar ve roller, uyarı eşikleri, yapay zekâ, yedekleme (pg_dump), işlem geçmişi, KVKK saklama süreleri. |

## Hızlı kurulum (Docker)

Gereksinim: Docker ve Docker Compose.

```bash
cd pusula
cp .env.example .env
# .env içinde en az şunları doldurun:
#   POSTGRES_PASSWORD, PUSULA_SECRET_KEY (≥32 karakter), PUSULA_ADMIN_EMAIL, PUSULA_ADMIN_PASSWORD
docker compose up -d --build
```

Uygulama `http://localhost:3000` adresinde açılır. Kiralık sunucuya HTTPS ile kurulum için adım adım rehber: [KURULUM.md](KURULUM.md). İlk girişte `.env` içindeki yönetici
bilgilerini kullanın ve parolayı **Profilim** sayfasından değiştirin.

- `PUSULA_ENVIRONMENT=production` iken uygulama varsayılan gizli anahtar veya varsayılan yönetici
  parolasıyla başlamayı reddeder ve oturum çerezini yalnızca HTTPS üzerinden gönderir. İnternete
  açılacaksa önüne HTTPS sonlandıran bir ters vekil (nginx, Caddy vb.) koyun.
- Veritabanı, yüklenen dosyalar ve yedekler Docker birimlerinde (`pgdata`, `storage`, `backups`) tutulur.
- Arka uç imajında `pg_dump` (yedekleme) ve Türkçe dil paketli Tesseract (OCR) kuruludur.

## Geliştirme ortamı

Gereksinimler: Python 3.11+, Node.js 20+, PostgreSQL 16.

```bash
# Veritabanı
createuser -P pusula            # parola: pusula
createdb -O pusula pusula
createdb -O pusula pusula_test  # testler için

# Arka uç
cd pusula/backend
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed                 # roller, sınav türleri, dersler, yönetici
.venv/bin/python scripts/sentetik_demo.py    # İSTEĞE BAĞLI: tamamen sentetik demo verisi (yalnızca geliştirme)
.venv/bin/uvicorn app.main:app --reload --port 8000

# Ön uç (ayrı terminal)
cd pusula/frontend
npm install
npm run dev                                   # http://localhost:3000
```

Ön uç `/api/*` isteklerini `PUSULA_API_URL` (varsayılan `http://localhost:8000`) adresine yönlendirir;
tarayıcı yalnızca ön uçla konuşur ve oturum çerezi (httpOnly) aynı kökende kalır.

`scripts/sentetik_demo.py` rastgele üretilmiş isimlerle "SENTETİK" etiketli sınavlar oluşturur.
**Üretim ortamında çalıştırmayın**; gerçek öğrenci verisi demo olarak kullanılmaz.

## Testler

```bash
# Arka uç: birim + API entegrasyon testleri (pusula_test veritabanı)
cd pusula/backend
.venv/bin/pytest -q
.venv/bin/ruff check app tests

# Ön uç: tip, lint, üretim derlemesi
cd pusula/frontend
npx tsc --noEmit && npm run lint && npm run build

# Uçtan uca (Playwright) – arka uç ve ön uç çalışırken, SENTETİK demo verisi yüklü geliştirme veritabanında
npx playwright test --trace off
```

### Gerçek PDF ile doğrulama

Gerçek örnek dosya depoda yoktur. Referans testlerini (86 öğrenci, 4 sayfa, ortalama net 36,24,
ortalama puan 248,46, ders ortalamaları vb.) çalıştırmak için dosyayı yerel olarak koyun:

```
pusula/samples/Ozgecan Aslan strateji LGS Genel.pdf
```

veya `PUSULA_SAMPLE_PDF=/tam/yol/dosya.pdf` tanımlayın, ardından:

```bash
cd pusula/backend && .venv/bin/pytest tests/test_real_pdf.py -v
```

Dosya yoksa bu testler **atlanır** (başarılı sayılmaz). Referans değerler yalnızca bu testte bulunur,
uygulama kodunda sabit olarak yer almaz.

## PDF formatları

| Format | Durum |
|---|---|
| Crystal Reports, LGS "Genel" listesi (Adı Soyadı, Öğrenci No, Grup, 6 ders D/Y/N/P, Toplam Net, LGS Puanı) | Destekleniyor. Sentetik PDF'lerle test edildi; gerçek dosyayla doğrulama için yukarıdaki teste bakın. |
| Diğer tablo biçimli metin PDF'leri | Sütun eşleştirme ekranıyla elle tanımlanarak okunabilir. Otomatik tanıma **yoktur**. |
| Taranmış (görüntü) PDF | Sunucuda Tesseract + Türkçe paket varsa OCR ile okunur; sonuçlar mutlaka kontrol edilmelidir. |
| Diğer yayınevlerinin özel formatları, TYT/AYT PDF'leri | Örnek dosya olmadığı için **desteklendiği iddia edilmez**. Yeni bir okuyucu `backend/app/parsers/` altına eklenip `parser_registry.py` ile kaydedilir. |

Kazanım/soru bazında veri: veritabanı altyapısı (kazanım ve soru tabloları) hazırdır, ancak mevcut
PDF formatı bu bilgiyi içermediği için arayüzde bu analiz gösterilmez.

## Güvenlik ve KVKK

- Yetkiler hem arayüzde hem sunucuda (her API ucu) uygulanır; merkez/sınıf/danışman kapsamı sunucuda süzülür.
- Parolalar bcrypt ile saklanır; oturum httpOnly çerezdeki JWT ile yürür; rol veya parola değişince eski oturumlar geçersizleşir.
- API anahtarları yalnızca sunucudaki `.env` dosyasında tutulur, arayüze ve loglara yazılmaz.
- Yapay zekâ servisine yalnızca **anonim sayısal veriler** gönderilir: ad, soyad, telefon, öğrenci numarası, veli bilgisi ve orijinal PDF gönderilmez. Anahtar yoksa kural tabanlı değerlendirme üretilir ve bu durum belirtilir.
- İstek gövdeleri ve kişisel veriler loglanmaz; işlem geçmişi (audit) parolaları içermez.
- Saklama süreleri (yüklenen PDF, işlem geçmişi, silinmiş öğrenciler) Ayarlar'dan belirlenir ve yönetici onayıyla uygulanır.

## Roller

| Rol | Kapsam | Özet |
|---|---|---|
| Sistem yöneticisi | Tüm merkezler | Her şey (kullanıcılar, ayarlar, yedekleme dahil) |
| Eğitim koordinatörü | Tüm merkezler | Kullanıcı/ayar/yedek ve kalıcı silme hariç her şey |
| Merkez sorumlusu | Atandığı merkezler | Aktarım, sınav, öğrenci, rehberlik, rapor |
| Rehber öğretmen | Atandığı merkezler | Öğrenci, rehberlik, görüşme dönemleri, uyarılar, AI, rapor, branş |
| Danışman öğretmen | Danışmanı olduğu öğrenciler | Görüntüleme, not/görüşme, uyarı, AI, rapor |
| Branş öğretmeni | Atandığı sınıf/ders | Öğrenci görüntüleme, kendi dersinin branş analizi, rapor |

Tam yetki tablosu: **Ayarlar → Kullanıcılar ve roller**.

## Proje yapısı

```
pusula/
├── docker-compose.yml, .env.example
├── backend/            FastAPI + SQLAlchemy + Alembic
│   ├── app/api/        REST uçları (/api/...)
│   ├── app/parsers/    PDF okuyucular (Crystal Reports LGS, genel tablo, OCR) + doğrulama
│   ├── app/services/   eşleştirme, aktarım, analiz, uyarılar, AI, raporlar, Excel, yedek, audit
│   ├── app/models/     35 tablo
│   ├── alembic/        şema göçleri
│   ├── scripts/        sentetik demo verisi (yalnızca geliştirme)
│   └── tests/          birim/entegrasyon testleri ve sentetik PDF üreticisi
├── frontend/           Next.js + TypeScript + Tailwind + Recharts + TanStack Table
│   ├── src/app/        sayfalar
│   ├── src/components/ arayüz bileşenleri
│   └── e2e/            Playwright testleri
└── samples/            yerel gerçek PDF için (Git dışında)
```

Geliştirme durumu, alınan kararlar ve bilinen eksikler: [PROGRESS.md](PROGRESS.md).
