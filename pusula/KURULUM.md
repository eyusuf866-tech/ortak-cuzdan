# PUSULA – Kiralık sunucuya kurulum

Bu not, PUSULA'yı kiralık bir sanal sunucuya (VPS) kurup internetten HTTPS ile erişilir hâle getirmek için
adım adım yol gösterir. Yaklaşık 5 kullanıcılık küçük bir kullanım için hazırlanmıştır.

Toplam süre: ilk kez yapan biri için 1–2 saat.

---

## Kısa yol: tek komutla kurulum

Sunucuya `ssh root@IP` ile bağlandıktan sonra:

```bash
curl -fsSLo kur.sh https://raw.githubusercontent.com/eyusuf866-tech/ortak-cuzdan/claude/stoic-babbage-j6s7qt/pusula/deploy/kur.sh
bash kur.sh
```

Betik aşağıdaki 3–9. adımların hepsini yapar; yalnızca alan adını (yoksa Enter) ve yönetici e-postasını sorar.
Sonunda giriş adresini ve yönetici parolasını yazar. Alan adı yoksa `IP-ADRESİ.sslip.io` biçiminde geçici bir adres
kullanılır; sonradan kendi alan adınıza geçmek için `.env` içindeki `PUSULA_DOMAIN` ve `PUSULA_PUBLIC_URL`
satırlarını değiştirip `docker compose up -d` çalıştırmanız yeterlidir.

**Güncelleme:** sunucuda `bash /opt/pusula/deploy/kur.sh` çalıştırın. Sitenin sol alt köşesinde ve giriş
sayfasının altında **Alfa v0.N** yazar; her güncellemede bu numara artar.

## 0. Başlamadan önce

**Öğrenci verisi hakkında.** Sisteme yükleyeceğiniz sınav sonuçları ve öğrenci bilgileri kişisel veridir ve kurumun
(belediyenin) sorumluluğundadır. Gerçek öğrenci verisini kişisel olarak kiraladığınız bir sunucuya koymadan önce
kurumunuzdan yazılı ya da en azından açık bir onay almanızı öneririm. Onay yoksa sistemi yalnızca sentetik/deneme
verisiyle kullanın.

**Gerekenler**

| Ne | Öneri | Aylık maliyet (yaklaşık) |
|---|---|---|
| Sanal sunucu (VPS) | Türkiye lokasyonlu, **Ubuntu 24.04**, 2 çekirdek, **4 GB RAM**, 40 GB+ SSD | 250–450 TL |
| Alan adı | Örn. `pusula-ornek.com.tr` veya bir alt alan adı (`pusula.siteniz.com`) | Yıllık birkaç yüz TL |
| Bilgisayarınızda terminal | Windows: PowerShell, Mac: Terminal | – |

> 2 GB RAM'li paketler daha ucuzdur ama uygulamayı derlerken bellek yetmeyebilir. 4 GB ile başlayın.

---

## 1. Sunucuyu kiralayın

1. Sağlayıcının panelinden VPS satın alırken işletim sistemi olarak **Ubuntu 24.04** seçin.
2. Mümkünse **SSH anahtarı** ile giriş seçin; değilse size verilen root parolasını güvenli bir yerde saklayın.
3. Size verilen **IP adresini** not edin (örn. `203.0.113.10`).

## 2. Alan adını sunucuya yönlendirin

Alan adı aldığınız firmanın DNS panelinde bir **A kaydı** ekleyin:

| Tür | Ad | Değer |
|---|---|---|
| A | `pusula` (alt alan adı için) veya `@` (ana alan adı için) | Sunucunun IP adresi |

Kaydın yayılması birkaç dakika ile birkaç saat sürebilir. Kontrol: bilgisayarınızda `ping pusula.siteniz.com`
komutu sunucunun IP adresini göstermelidir.

## 3. Sunucuya bağlanın ve temel güvenliği kurun

Bilgisayarınızın terminalinde:

```bash
ssh root@203.0.113.10
```

Sunucuda (her satırı sırayla çalıştırın):

```bash
# Sistem güncellemesi
apt update && apt -y upgrade

# Güvenlik duvarı: yalnızca SSH, HTTP ve HTTPS açık
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# Otomatik güvenlik güncellemeleri
apt -y install unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades
```

## 4. Docker'ı kurun

```bash
curl -fsSL https://get.docker.com | sh
docker --version
docker compose version
```

İkisi de bir sürüm numarası yazdırmalıdır.

## 5. PUSULA'yı indirin

Proje GitHub'daki depoda, `pusula` klasöründedir. Depo özelse sunucunun okuma izni olmalı. En kolay yol:
GitHub'da **Settings → Developer settings → Personal access tokens → Fine-grained tokens** bölümünden yalnızca bu
depoya **salt okuma** (Contents: Read-only) izni olan bir token oluşturmak.

```bash
cd /opt
git clone --branch claude/stoic-babbage-j6s7qt https://github.com/eyusuf866-tech/ortak-cuzdan.git
# Kullanıcı adı sorulunca GitHub kullanıcı adınızı, parola sorulunca token'ı yapıştırın.
ln -s /opt/ortak-cuzdan/pusula /opt/pusula
cd /opt/pusula
```

> Dal (`claude/stoic-babbage-j6s7qt`) ana dala birleştirildiyse `--branch` kısmını kaldırabilirsiniz.

## 6. Ayar dosyasını (.env) hazırlayın

```bash
cp .env.example .env
# Güçlü rastgele değerler üretin:
openssl rand -base64 48   # → PUSULA_SECRET_KEY için
openssl rand -base64 24   # → POSTGRES_PASSWORD için
nano .env
```

`nano` içinde şu satırları doldurun (kaydetmek için Ctrl+O, Enter, çıkmak için Ctrl+X):

```ini
POSTGRES_PASSWORD=<ürettiğiniz ikinci değer>
PUSULA_ENVIRONMENT=production
PUSULA_SECRET_KEY=<ürettiğiniz ilk değer>
PUSULA_PUBLIC_URL=https://pusula.siteniz.com
PUSULA_DOMAIN=pusula.siteniz.com
PUSULA_ADMIN_EMAIL=sizin@epostaniz.com
PUSULA_ADMIN_PASSWORD=<en az 10 karakter, büyük/küçük harf ve rakam>
PUSULA_AI_PROVIDER=none
```

- Yapay zekâ analizi istiyorsanız `PUSULA_AI_PROVIDER=anthropic` ve `PUSULA_ANTHROPIC_API_KEY=...` yazın.
  Anahtar yalnızca bu dosyada durur; başka hiçbir yere yazmayın, kimseyle paylaşmayın.
- `.env` dosyasının izinlerini kısıtlayın: `chmod 600 .env`

## 7. Başlatın

```bash
cd /opt/pusula
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

İlk derleme 5–10 dakika sürer. Durumu görmek için:

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml ps
```

`db`, `backend`, `frontend` ve `caddy` satırlarının hepsi `Up` (backend ve db için `healthy`) olmalıdır.

Tarayıcıda `https://pusula.siteniz.com` adresini açın. Kilit simgesi görünmeli ve giriş sayfası gelmelidir.
`.env` dosyasındaki yönetici e-postası ve parolasıyla girin.

> Kolaylık için bir kısayol tanımlayabilirsiniz:
> `echo "alias pusula='docker compose -f /opt/pusula/docker-compose.yml -f /opt/pusula/docker-compose.https.yml --project-directory /opt/pusula'" >> ~/.bashrc && source ~/.bashrc`
> Sonra `pusula ps`, `pusula logs -f backend` gibi kullanabilirsiniz.

## 8. İlk ayarlar (tarayıcıdan)

1. **Profilim → Parola değiştir.** `.env` içindeki ilk parolayı hemen değiştirin.
2. **Ayarlar → Kurum ve sistem:** kurum adı ve logo.
3. **Ayarlar → Merkez, yıl ve sınıflar:** merkezleri, eğitim yılını ve sınıfları kontrol edin.
4. **Ayarlar → Kullanıcılar ve roller:** diğer 4 kişiyi ekleyin. Her birine yalnızca ihtiyacı olan rolü verin
   (ör. rehber öğretmen, branş öğretmeni). Parolaları onlara güvenli bir yoldan iletin.

## 9. Otomatik yedek

Her gece veritabanını ve yüklenen dosyaları yedekleyen, 14 günden eski yedekleri silen bir betik hazırdır:

```bash
/opt/pusula/deploy/yedekle.sh          # bir kez elle deneyin
ls -lh /var/backups/pusula             # yedek dosyaları burada
crontab -e                             # açılan dosyanın sonuna şu satırı ekleyin:
15 3 * * * /opt/pusula/deploy/yedekle.sh >> /var/log/pusula-yedek.log 2>&1
```

**Yedekler sunucuyla aynı diskte durduğu için sunucu tamamen kaybolursa yedekler de gider.** Ayda en az bir kez
yedekleri kendi bilgisayarınıza indirin (bilgisayarınızın terminalinde):

```bash
scp -r root@203.0.113.10:/var/backups/pusula ./pusula-yedekleri
```

Ayrıca sağlayıcınız sunucu anlık görüntüsü (snapshot) sunuyorsa küçük bir ücretle açmanızı öneririm.

**Yedekten geri dönme** (gerektiğinde):

```bash
cd /opt/pusula
docker compose exec -T db pg_restore --clean --if-exists --no-owner -U pusula -d pusula < /var/backups/pusula/veritabani-TARIH.dump
docker compose exec -T backend tar -C /data -xzf - < /var/backups/pusula/dosyalar-TARIH.tar.gz
```

## 10. Güncelleme

Projede değişiklik yapıldığında sunucuyu güncellemek için:

```bash
cd /opt/pusula
/opt/pusula/deploy/yedekle.sh          # önce yedek
git pull
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

Veritabanı şeması açılışta otomatik güncellenir.

## 11. Sorun giderme

| Belirti | Bakılacak yer |
|---|---|
| Site açılmıyor | `pusula ps` – hangi servis `Up` değil? Alan adının IP'yi gösterdiğini kontrol edin. |
| Kilit simgesi yok / sertifika hatası | `pusula logs caddy` – çoğunlukla DNS kaydı henüz yayılmamıştır ya da 80/443 portları kapalıdır. |
| Giriş yapılamıyor | HTTPS ile girdiğinizden emin olun (`production` modunda oturum çerezi yalnızca HTTPS'te çalışır). |
| backend başlamıyor | `pusula logs backend` – "varsayılan/zayıf" uyarısı varsa `.env` içindeki gizli anahtar veya yönetici parolası değiştirilmemiştir. |
| Disk doldu | `df -h`, eski yedekleri silin: `ls /var/backups/pusula`, `docker system prune` |

Hata mesajını (parola ve anahtar içermeyen kısmını) Claude'a yapıştırarak birlikte çözebilirsiniz.

## Güvenlik özeti

- Sunucu parolasını, `.env` içeriğini, GitHub token'ını ve API anahtarlarını kimseyle paylaşmayın, sohbetlere yapıştırmayın.
- Dışarıya yalnızca 22 (SSH), 80 ve 443 açık; uygulama ve veritabanı portları dışarıdan erişilemez.
- Kullanıcıları işi bitince **Ayarlar → Kullanıcılar** ekranından pasif yapın.
- **Ayarlar → Veri saklama süreleri** ile eski PDF'lerin ve kayıtların ne kadar tutulacağını belirleyin.
