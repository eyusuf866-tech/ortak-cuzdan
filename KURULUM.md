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
