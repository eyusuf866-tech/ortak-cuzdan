# Ortak Cüzdan — kurulum

Uygulama iki parçadan oluşur:
- **Firebase** (Google, ücretsiz): e-posta/şifre girişi ve ortak veriler.
- **GitHub Pages** (ücretsiz): uygulama dosyalarının yayınlandığı adres.

## 1. Firebase projesi (bilgisayardan, ~10 dk)

1. https://console.firebase.google.com adresine Google hesabınızla girin, **Proje oluştur** deyin (ad: `ortak-cuzdan`). Google Analytics'i kapatabilirsiniz.
2. **Authentication** > **Başlayın** > **Oturum açma yöntemi** > **E-posta/Şifre**'yi etkinleştirin.
3. **Authentication** > **Kullanıcılar** > **Kullanıcı ekle**: kendi e-postanız ve şifreniz, sonra eşinizinki. (Uygulamada "kayıt ol" yok; hesapları yalnızca buradan siz açarsınız.)
4. **Firestore Database** > **Veritabanı oluştur** > konum olarak `eur3 (europe-west)` > **üretim modunda başlat**.
5. Firestore > **Kurallar** sekmesine `firestore.rules` dosyasının içeriğini yapıştırın, içindeki iki örnek e-postayı kendi adreslerinizle değiştirin, **Yayınla** deyin.
6. **Proje ayarları** (dişli) > **Genel** > **Uygulamalarınız** > web simgesi `</>` > takma ad verin > **Uygulamayı kaydet**. Gösterilen `firebaseConfig` bloğunu `config.js` dosyasına yapıştırın.

## 2. Yayınlama (GitHub Pages)

1. Bu klasördeki dosyaları bir GitHub deposuna yükleyin.
2. Depo > **Settings** > **Pages** > Source: `Deploy from a branch`, Branch: `main` / `(root)` > **Save**.
3. Birkaç dakika sonra adres hazır olur: `https://KULLANICIADI.github.io/DEPOADI/`
4. Firebase > Authentication > **Ayarlar** > **Yetkili alanlar** > `KULLANICIADI.github.io` ekleyin.

## 3. iPhone'a ekleme (ikiniz de)

1. **Safari**'de yukarıdaki adresi açın.
2. **Paylaş** (yukarı ok olan kare) > **Ana Ekrana Ekle** > **Ekle**.
3. Ana ekrandaki **Cüzdan** simgesinden açın ve e-posta/şifrenizle giriş yapın.
   Önemli: girişi Safari'de değil, ana ekrandaki simgeden açtığınız uygulamada yapın; iPhone bu ikisinin oturumunu ayrı tutar.

"Çıkış yap"a basmadığınız sürece oturum açık kalır. İnternet yokken girilen harcamalar bağlantı gelince gönderilir.

## Notlar
- `config.js` içindeki bilgiler gizli değildir; verileri yalnızca kurallardaki iki e-posta okuyup yazabilir.
- `lib/` klasöründeki dosyalar Firebase JS SDK 13.5.0'dır (Apache 2.0 lisansı).
- Uygulama güncellendiğinde, iPhone'da uygulamayı kapatıp açmak yeni sürümü yükler.

## 4. Sürüm 2.0'a geçiş (bir kez)

Yeni sürüm yeni bölümler (kartlar, faturalar, birikim, stok, gizli kayıtlar, değişiklik geçmişi…) kullanır. Bu bölümler için **kuralların güncellenmesi şarttır**; aksi halde yeni kayıtlar "izin yok" hatası verir.

1. Firebase Console > Firestore Database > **Kurallar**.
2. Mevcut kurallardaki iki e-posta adresini bir kenara not edin.
3. `firestore.rules` dosyasının tamamını yapıştırın; `members()` satırındaki iki örnek adresi kendi adreslerinizle değiştirin (küçük harfle) ve **Yayınla** deyin.
4. Ardından yeni sürüm yayınlanır (GitHub `main` dalı). Eski kayıtlarınız (harcamalar, alışveriş listesi, isimler) olduğu gibi kalır ve yeni sürümde görünür; herhangi bir veri dönüştürmesi yapılmaz.

Geri dönüş: `yedek-v1` dalında 1.0 sürümü durur. Sorun çıkarsa o dalın dosyaları `main`'e geri alınabilir; veriler etkilenmez.

## Testler (geliştirici için)

- Birim testleri: `node --test tests/finance.test.mjs tests/parser.test.mjs`
- Kural testleri (Firebase Emulator, Java gerekir):
  `npm i -D firebase@12 @firebase/rules-unit-testing firebase-tools`
  `npx firebase emulators:exec --only firestore --project demo-cuzdan "node --test tests/rules.test.mjs"`
- Uygulamayı emülatörle denemek: emülatörleri (firestore 8085, auth 9099) başlatıp `http://localhost:8080/?emu=1` adresini açın. Bu bağlantı yalnız yerel adreste çalışır, canlı sitede devre dışıdır.
