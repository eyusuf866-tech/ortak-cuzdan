#!/usr/bin/env bash
# PUSULA günlük yedek: veritabanı + yüklenen dosyalar. Eski yedekleri siler.
# Cron örneği (her gece 03:15):  15 3 * * * /opt/pusula/deploy/yedekle.sh >> /var/log/pusula-yedek.log 2>&1
set -euo pipefail

PROJE_DIZINI="$(cd "$(dirname "$0")/.." && pwd)"
YEDEK_DIZINI="${YEDEK_DIZINI:-/var/backups/pusula}"
SAKLA_GUN="${SAKLA_GUN:-14}"
TARIH="$(date +%Y%m%d-%H%M)"

cd "$PROJE_DIZINI"
set -a; . ./.env; set +a
mkdir -p "$YEDEK_DIZINI"
chmod 700 "$YEDEK_DIZINI"

docker compose exec -T db pg_dump -U "${POSTGRES_USER:-pusula}" -d "${POSTGRES_DB:-pusula}" -Fc > "$YEDEK_DIZINI/veritabani-$TARIH.dump"
docker compose exec -T backend tar -C /data -czf - storage > "$YEDEK_DIZINI/dosyalar-$TARIH.tar.gz"

find "$YEDEK_DIZINI" -type f -mtime +"$SAKLA_GUN" -delete
echo "$(date '+%F %T') yedek tamam: $YEDEK_DIZINI ($TARIH)"
