from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="PUSULA_", extra="ignore")

    database_url: str = "postgresql+psycopg://pusula:pusula@localhost:5432/pusula"
    secret_key: str = "degistirin-bu-anahtar-uretimde-kullanilmamali"
    access_token_minutes: int = 60 * 8
    storage_dir: Path = BASE_DIR / "storage"
    backup_dir: Path = BASE_DIR / "backups"
    max_upload_mb: int = 25
    # Sürüm bilgisi: kurulum/güncelleme betiği (deploy/kur.sh) git geçmişinden doldurur
    version: str = ""
    commit: str = ""
    release_date: str = ""
    cors_origins: str = "http://localhost:3000"
    # Yapay zekâ (isteğe bağlı). Anahtar yoksa istatistik tabanlı değerlendirme kullanılır.
    ai_provider: str = "none"  # none | anthropic | openai
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-opus-5-5"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    ai_monthly_call_limit: int = 500
    # İlk kurulumda oluşturulacak yönetici
    admin_email: str = "admin@pusula.local"
    admin_password: str = "Pusula2026!"
    environment: str = "development"


@lru_cache
def get_settings() -> Settings:
    return Settings()
