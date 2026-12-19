FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
# pg_dump/pg_restore: yedekleme; tesseract + Türkçe paket: taranmış PDF için OCR
RUN apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client tesseract-ocr tesseract-ocr-tur \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY alembic.ini pyproject.toml ./
COPY alembic ./alembic
COPY app ./app
COPY scripts ./scripts

RUN useradd --create-home --uid 1000 pusula && mkdir -p /data/storage /data/backups && chown -R pusula /data
USER pusula
ENV PUSULA_STORAGE_DIR=/data/storage PUSULA_BACKUP_DIR=/data/backups
EXPOSE 8000
# Şema güncellemesi + temel tanımlar (idempotent), ardından API
CMD ["sh", "-c", "alembic upgrade head && python -m app.seed && uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers"]
