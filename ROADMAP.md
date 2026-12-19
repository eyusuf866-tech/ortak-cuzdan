# Ortak Cüzdan — yol haritası

Durum: ✅ tamamlandı · ⏳ kısmen · ❌ yapılmadı (neden yazılı)

## Aşama 1 — Temel ve hata düzeltmeleri ✅
- ✅ Türkçe tutar ayrıştırma ("1.850" = bin sekiz yüz elli TL, "1.850,50", "1850,5", "2 bin"); hatalı girişte kayıt yapılmaz
- ✅ Tüm tutarlar tam sayı kuruş; eski TL kayıtlar okunurken çevrilir (veri dönüştürülmez)
- ✅ Mükerrer kayıt engeli: form kimliği, çift dokunuş kilidi, benzer kayıt uyarısı, deterministik kimlikler (fatura, tekrarlayan, alışveriş)
- ✅ Çevrimdışı kuyruk, eşitleme göstergesi (Eşitlendi / Gönderiliyor / Çevrimdışı)
- ✅ Eş zamanlı düzenleme: kısmi güncelleme + sürüm (rev) çakışma uyarısı
- ✅ Gizli kayıtlar ayrı koleksiyonda (`users/{uid}/tx`), kurallarla korunur
- ✅ Güçlendirilmiş Firestore kuralları + emülatör testleri

## Aşama 2 — Arayüz ✅
- ✅ Kırmızı marka rengi, açık/koyu/otomatik tema, iPhone güvenli alanları
- ✅ Alt gezinme: Ana Sayfa | Finans | + | Alışveriş | Analiz; sağ üstte ayarlar, bildirim, tutar gizleme
- ✅ + menüsü: akıllı yazılı/sesli giriş, 6 hızlı işlem, favoriler
- ✅ Ana sayfa kartları sıralanabilir/gizlenebilir

## Aşama 3 — Finans ✅
- ✅ Gelir/gider, alt kategori, ödeyen, yöntem, kart/taksit, hesap, görünürlük, paylaşım, etiket, tekrarlama, favori, kopyalama, iade
- ✅ Kategoriler (evcil hayvan alt kategorileri dahil), ekleme/düzenleme/arşiv, renk ve simge
- ✅ Bütçe: aylık, kategori, kişi, haftalık görünüm, maaş günü dönemi, devreden bütçe, ay sonu tahmini (yeterli veri varsa), renk eşikleri
- ✅ Ortak kasa ve hesaplaşma (tamamen ortak / yarı yarıya / gelire oranlı / özel)
- ✅ Kredi kartları, taksitler, 12 aylık ödeme planı (kart numarası/CVV istenmez)
- ✅ Faturalar ve abonelikler
- ✅ Birikim hedefleri

## Aşama 4 — Alışveriş ✅
- ✅ Çoklu liste, reyon gruplama, birim/miktar, tahmini fiyat, mükerrer ürün uyarısı
- ✅ Alışveriş modu ve "ALIŞVERİŞİ TAMAMLA" (tek gider kaydı + fiyat geçmişi + stok artışı)
- ✅ Ürün fiyat takibi (birim fiyat, market karşılaştırması)
- ✅ Ev stoğu, azalınca listeye otomatik ekleme, SKT uyarısı

## Aşama 5 — Analiz ve öneriler ✅
- ✅ Dönemler (bugün … yıl, özel aralık), eşit gün sayısıyla karşılaştırma
- ✅ Kategori/kişi/market/gün/ay grafikleri, sabit-değişken, zorunlu-isteğe bağlı, evcil hayvan, ısı haritası
- ✅ CSV (Excel uyumlu) ve yazdırılabilir rapor (PDF olarak kaydedilebilir)
- ✅ Kural tabanlı öneriler (yetersiz veride öneri üretilmez)

## Aşama 6 — Güvenlik ve veri ✅ / ⏳
- ✅ Değişiklik geçmişi, 30 günlük çöp kutusu, JSON yedek ve önizlemeli geri yükleme (mevcut kayıtları ezmez)
- ✅ Uygulama içi bildirim merkezi ve kişi bazlı tercihler
- ❌ Uygulama kapalıyken anlık (push) bildirim: Firebase Cloud Messaging + Cloud Functions gerekir; bunlar ücretli Blaze planını ister. Onay verilirse eklenebilir.
- ⏳ Sesli giriş: tarayıcının konuşma tanıma desteğine bağlı; iPhone'da ana ekran uygulamasında çalışmayabilir (bu durumda düğme gösterilmez, klavyedeki mikrofon kullanılabilir).

## Sonraki adımlar (öneri)
- Push bildirimleri (Blaze planı onayıyla)
- Fiş fotoğrafından tutar okuma (ücretli OCR servisi gerektirebilir, onay gerekir)
