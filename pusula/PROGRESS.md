# PUSULA – Geliştirme durumu

Son güncelleme: 19 Aralık 2026

## Tamamlananlar

### Arka uç (FastAPI + PostgreSQL)
- [x] 35 tablolu şema, Alembic göçü, temel tanımlar (roller, sınav türleri, dersler, merkezler) için idempotent seed
- [x] Crystal Reports LGS "Genel" okuyucu: PyMuPDF koordinatları, `Decimal` ile Türkçe ondalık, çok kelimeli isimler,
      başlık/sayfa no/ORTALAMALAR ayıklama, eksik sütunda kayma olmaması, kaynak sayfa/satır ve ham metin
- [x] Satır doğrulama: PDF neti korunur, hesaplanan değer ayrı tutulur; fark varsa uyarı. Negatif netin sıfıra
      çekilmesi kuralı genelleştirilmedi; yalnızca gözlenen durum işaretlenir. Hiçbir değer sessizce değiştirilmez.
- [x] Genel tablo okuyucu + sütun eşleştirme ekranı, OCR okuyucu (Tesseract varsa), modüler okuyucu kaydı
- [x] Aktarım: SHA-256 ile mükerrer dosya engeli, olası mükerrer sınav uyarısı, tek işlemde kayıt, geri alma ve iptal
- [x] Eşleştirme: UUID, doğrulanmış numara → onaylı takma ad → merkez+yılda tek tam ad → benzer isim önerisi → elle.
      Türkçe normalleştirme. Benzer isimler asla otomatik birleşmez. Birleştirme, ayırma, Excel ile toplu öğrenci aktarımı
- [x] İstatistik: ortalama, medyan, std, z, kurum içi yüzdelik, ortak katılımcı karşılaştırması, ham ve göreli değişim;
      girilmeyen sınav 0 sayılmaz
- [x] Erken uyarı: 4 seviye, düzenlenebilir eşikler, devamsızlık yalnızca beklenen liste varsa
- [x] Rehberlik: notlar, görüşmeler, arama dönemleri ve ilerleme, öğretmen istatistikleri, WhatsApp metni (gönderim yok)
- [x] Yapay zekâ: anonimleştirilmiş girdi, Anthropic/OpenAI seçimi, önbellek, güncel değil işareti, aylık sınır,
      anahtar yoksa kural tabanlı değerlendirme, düzenleme ve onay
- [x] 9 PDF rapor türü (ReportLab, DejaVu yazı tipi, logo, sayfa numarası, A4) ve Excel çıktıları
- [x] 6 rol, 19 yetki; merkez/sınıf/danışman kapsamı sunucuda süzülür
- [x] İşlem geçmişi (audit), pg_dump yedekleme/geri yükleme, KVKK saklama süreleri
- [x] Üretimde varsayılan gizli anahtar veya varsayılan yönetici parolasıyla başlatmayı reddetme

### Ön uç (Next.js + TypeScript + Tailwind)
- [x] Giriş, daraltılabilir kenar çubuğu, üst çubuk (arama, yıl, merkez, sınav türü, bildirimler, tema, profil, "Yeni sınav yükle")
- [x] Genel bakış, öğrenci listesi, 9 sekmeli öğrenci profili
- [x] 4 adımlı sınav yükleme sihirbazı (düzenlenebilir önizleme, PDF sayfa görüntüsü, satır paneli, toplu kararlar, onay, geri alma)
- [x] Sınav listesi ve detayı, iki sınav karşılaştırma, aktarım geçmişi
- [x] Erken uyarılar, rehberlik ve görüşmeler, branş analizi, raporlar
- [x] Ayarlar (kurum/logo, yapı, dersler, kullanıcılar ve roller, eşikler, yapay zekâ, saklama, yedekleme, işlem geçmişi), profil
- [x] Açık ve koyu tema, boş durumlar, iskeletler, bildirimler, klavye ile kullanım (Ctrl+K arama, Enter/Escape)
- [x] Yetkiler arayüzde de uygulanır: menü, düğmeler ve sayfalar role göre gizlenir/kapanır

### Kurulum ve belgeler
- [x] Docker Compose (db, backend, frontend), `.env.example`, `requirements.txt`, Türkçe README

## Test durumu (son çalıştırma)

| Kontrol | Sonuç |
|---|---|
| `pytest -q` (arka uç birim + API entegrasyon) | 29 geçti, 10 atlandı (gerçek PDF testleri: dosya depoda yok) |
| `ruff check app tests` | Temiz |
| `npx tsc --noEmit` | Temiz |
| `npm run lint` | Temiz |
| `npm run build` | Başarılı (16 sayfa) |
| `npx playwright test` (5 e2e testi) | 5 geçti: tüm sayfalar hatasız açılıyor, profil sekmeleri, Türkçe arama, branş öğretmeni yetki kısıtları (arayüz + API 403), sentetik PDF ile yükle → hatalı satırı düzelt → şüpheli eşleşmeyi onayla → kaydet → geri al |
| Docker | İmajlar derlendi, yığın ayağa kalktı: göç + seed + yönetici girişi + boş panel doğrulandı. Not: geliştirme ortamının ağ kısıtı nedeniyle bu denemede apt adımı (pg_dump, Tesseract) atlandı; o satır standart Debian paketleridir. |
| 9 rapor türü | API üzerinden her biri PDF olarak üretildi (200, application/pdf) |
| Yedekleme | Geliştirme veritabanında API ile yedek alındı ve geri yüklendi; kayıt sayıları ve oturum korundu |

## Alınan kararlar

- **Gerçek veri depoda yok.** Tüm PDF/XLSX dosyaları `.gitignore` ile dışarıda. Testler `tests/fixtures/synthetic_pdf.py`
  ile üretilen tamamen sentetik PDF'leri kullanır. Demo verisi (`scripts/sentetik_demo.py`) "SENTETİK" etiketlidir ve yalnızca geliştirme içindir.
- **Referans değerler** (ortalama net 36,24 vb.) yalnızca `tests/test_real_pdf.py` içinde; uygulama kodunda sabit yok.
- **Yüzdelik** kurum içidir; ulusal sıralama iddia edilmez.
- **Yapay zekâ**ya kişisel veri gönderilmez; anahtar yoksa kural tabanlı çıktı açıkça etiketlenir.
- **pdfplumber ve Pandas kullanılmadı:** koordinat tabanlı okuma için PyMuPDF yeterli ve daha hızlı; Excel işleri openpyxl ile.
  Gereksiz bağımlılık eklememek için `requirements.txt` dışında bırakıldı.
- **Rollerin yetkileri sabit** (kodda tanımlı); kullanıcılara rol + merkez/sınıf/ders ataması verilir.
- **Ön uç tek köken:** tarayıcı yalnızca Next.js ile konuşur, `/api` arka uca yönlendirilir; oturum çerezi httpOnly.

## Bilinen eksikler ve sınırlar

- **Gerçek PDF ile doğrulama bu ortamda yapılamadı:** "Ozgecan Aslan strateji LGS Genel.pdf" depoda ve bu çalışma ortamında yok.
  Dosyayı `samples/` klasörüne koyup `pytest tests/test_real_pdf.py -v` çalıştırın. Okuyucu sentetik kopyalarla (aynı düzen,
  4 sayfa 27/27/27/5, ORTALAMALAR satırı, eksik hücreler, sarılmış isimler) test edildi; gerçek dosyada farklı bir yazı tipi
  ölçüsü veya sütun konumu çıkarsa düzeltme gerekebilir.
- **OCR** bu geliştirme ortamında Tesseract kurulu olmadığı için gerçek taranmış belgeyle denenmedi; Docker imajı Tesseract'ı içerir.
- **Diğer yayınevi formatları ve TYT/AYT PDF'leri** örnek olmadığı için desteklenmiyor; sütun eşleştirme ekranıyla elle okunabilir.
- **Kazanım/soru bazında analiz:** veritabanı altyapısı var, ancak mevcut PDF bu veriyi içermediği için arayüzde yok.
- **E-posta/SMS/WhatsApp gönderimi yok** (bilinçli): yalnızca kopyalanacak metin üretilir.
- **Mobil görünüm** duyarlı tasarlandı ancak ayrıntılı olarak yalnızca masaüstü genişliğinde ekran görüntüsüyle denetlendi.

## Sıradaki adımlar (öneri)

1. Gerçek PDF ile `test_real_pdf.py` çalıştırılması ve gerekirse okuyucu ince ayarı
2. İkinci yayınevi/TYT örneği gelince yeni okuyucu eklenmesi
3. Kurum sunucusunda HTTPS ters vekil ve otomatik yedekleme zamanlaması
