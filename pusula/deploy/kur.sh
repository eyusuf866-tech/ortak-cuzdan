#!/usr/bin/env bash
# PUSULA tek komutla kurulum (Ubuntu 22.04 / 24.04, root olarak).
#
#   curl -fsSLo kur.sh https://raw.githubusercontent.com/eyusuf866-tech/ortak-cuzdan/claude/stoic-babbage-j6s7qt/pusula/deploy/kur.sh
#   bash kur.sh
#
# Güncelleme için:  bash /opt/pusula/deploy/kur.sh
#
# Yaptıkları: sistem güncellemesi, güvenlik duvarı, otomatik güvenlik güncellemeleri, Docker,
# PUSULA'nın indirilmesi, .env (rastgele parolalarla), HTTPS ile başlatma, gece yedeği.
# Tekrar çalıştırmak güvenlidir: var olan .env ve veriler korunur, kod güncellenir.
set -euo pipefail

DEPO="https://github.com/eyusuf866-tech/ortak-cuzdan.git"
DAL="${PUSULA_DAL:-claude/stoic-babbage-j6s7qt}"
KOK="/opt/ortak-cuzdan"
UYG="/opt/pusula"

adim() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
hata() { printf '\n\033[1;31mHATA: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || hata "Bu betik root olarak çalıştırılmalı (ssh root@IP ile bağlanın)."
command -v apt-get >/dev/null || hata "Bu betik Ubuntu/Debian içindir."
export DEBIAN_FRONTEND=noninteractive

if [ -z "${PUSULA_GUNCEL_BETIK:-}" ]; then
adim "1/7 Sistem güncelleniyor (birkaç dakika sürebilir)"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade
apt-get -y -q install curl git openssl ufw unattended-upgrades cron

adim "2/7 Güvenlik duvarı (yalnızca SSH, HTTP, HTTPS açık) ve otomatik güvenlik güncellemeleri"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
dpkg-reconfigure -f noninteractive unattended-upgrades
ufw status

adim "3/7 Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
docker --version
docker compose version
fi

adim "4/7 PUSULA indiriliyor ($DAL)"
if [ -d "$KOK/.git" ]; then
  git -C "$KOK" fetch -q origin "$DAL"
  git -C "$KOK" checkout -q "$DAL"
  git -C "$KOK" reset -q --hard "origin/$DAL"
else
  git clone -q --branch "$DAL" "$DEPO" "$KOK"
fi
ln -sfn "$KOK/pusula" "$UYG"
cd "$UYG"
# Betiğin kendisi de güncellenmiş olabilir: kalan adımları en yeni sürümüyle çalıştır
if [ -z "${PUSULA_GUNCEL_BETIK:-}" ] && ! cmp -s "$0" "$UYG/deploy/kur.sh"; then
  echo "Kurulum betiğinin yeni sürümüyle devam ediliyor..."
  PUSULA_GUNCEL_BETIK=1 exec bash "$UYG/deploy/kur.sh"
fi
SURUM="0.$(git -C "$KOK" rev-list --count HEAD)"
KOMIT="$(git -C "$KOK" rev-parse --short HEAD)"
SURUM_TARIHI="$(git -C "$KOK" log -1 --format=%cd --date=format:%d.%m.%Y)"
echo "Sürüm: Alfa v$SURUM ($KOMIT, $SURUM_TARIHI)"

adim "5/7 Ayar dosyası (.env)"
YENI_KURULUM=0
if [ -f .env ]; then
  echo "Var olan .env korunuyor."
  set -a; . ./.env; set +a
else
  YENI_KURULUM=1
  IP="$(curl -fsS4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
  VARSAYILAN_ALAN="${IP//./-}.sslip.io"
  echo "Alan adınız varsa ve DNS A kaydı bu sunucuyu ($IP) gösteriyorsa yazın."
  echo "Yoksa Enter'a basın; geçici olarak $VARSAYILAN_ALAN kullanılır (HTTPS yine çalışır)."
  read -r -p "Alan adı: " ALAN < /dev/tty || true
  ALAN="${ALAN:-$VARSAYILAN_ALAN}"
  ALAN="${ALAN#https://}"; ALAN="${ALAN#http://}"; ALAN="${ALAN%%/*}"
  read -r -p "Yönetici e-posta adresi: " EPOSTA < /dev/tty || true
  [ -n "${EPOSTA:-}" ] || EPOSTA="admin@pusula.local"

  ADMIN_PAROLA="Pk$(openssl rand -hex 6)$(openssl rand -base64 9 | tr -dc 'A-Za-z0-9' | head -c 6)7"
  umask 077
  cat > .env <<EOF
# Kurulum betiği tarafından oluşturuldu: $(date '+%F %T')
COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml
POSTGRES_DB=pusula
POSTGRES_USER=pusula
POSTGRES_PASSWORD=$(openssl rand -hex 24)
PUSULA_ENVIRONMENT=production
PUSULA_SECRET_KEY=$(openssl rand -hex 48)
PUSULA_ACCESS_TOKEN_MINUTES=480
PUSULA_MAX_UPLOAD_MB=25
PUSULA_PUBLIC_URL=https://$ALAN
PUSULA_DOMAIN=$ALAN
PUSULA_PORT=3000
PUSULA_ADMIN_EMAIL=$EPOSTA
PUSULA_ADMIN_PASSWORD=$ADMIN_PAROLA
PUSULA_AI_PROVIDER=none
PUSULA_ANTHROPIC_API_KEY=
PUSULA_OPENAI_API_KEY=
EOF
  chmod 600 .env
  umask 022
  set -a; . ./.env; set +a
fi
grep -q '^COMPOSE_FILE=' .env || echo 'COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml' >> .env
sed -i '/^PUSULA_VERSION=/d; /^PUSULA_COMMIT=/d; /^PUSULA_RELEASE_DATE=/d' .env
printf 'PUSULA_VERSION=%s\nPUSULA_COMMIT=%s\nPUSULA_RELEASE_DATE=%s\n' "$SURUM" "$KOMIT" "$SURUM_TARIHI" >> .env

adim "6/7 Uygulama derleniyor ve başlatılıyor (ilk seferde 5-15 dakika)"
docker compose up -d --build
echo "Servislerin hazır olması bekleniyor..."
for _ in $(seq 1 60); do
  DURUM="$(docker compose ps backend --format '{{.Health}}' 2>/dev/null || true)"
  if [[ "$DURUM" == *healthy* ]]; then break; fi
  sleep 5
done
docker compose ps

adim "7/7 Gece yedeği (her gece 03:15) ve kısayol"
chmod +x deploy/yedekle.sh
CRON_SATIRI="15 3 * * * $UYG/deploy/yedekle.sh >> /var/log/pusula-yedek.log 2>&1"
( crontab -l 2>/dev/null | grep -v 'pusula/deploy/yedekle.sh' || true; echo "$CRON_SATIRI" ) | crontab -
grep -q "alias pusula=" ~/.bashrc 2>/dev/null || \
  echo "alias pusula='docker compose --project-directory $UYG'" >> ~/.bashrc

printf '\n\033[1;32m=== KURULUM TAMAM ===\033[0m\n'
echo "Sürüm:   Alfa v$SURUM ($SURUM_TARIHI) — sitenin sol alt köşesinde ve giriş sayfasında görünür"
echo "Adres:   https://$PUSULA_DOMAIN"
echo "Giriş:   $PUSULA_ADMIN_EMAIL"
if [ "$YENI_KURULUM" -eq 1 ]; then
  echo "Parola:  $PUSULA_ADMIN_PASSWORD"
  echo
  echo "Bu parolayı şimdi güvenli bir yere not edin ve ilk girişte Profil sayfasından değiştirin."
  echo "Bu ekranın çıktısını kimseyle paylaşırken parola satırını silin."
else
  echo "Parola:  (değişmedi; .env içindeki PUSULA_ADMIN_PASSWORD ya da sonradan belirlediğiniz parola)"
fi
echo "Sertifika ilk açılışta 1-2 dakika içinde alınır; hemen açılmazsa biraz bekleyip yenileyin."
