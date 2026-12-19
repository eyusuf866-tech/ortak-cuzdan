"""Ortak test ayarları: API testleri ayrı bir test veritabanında (pusula_test) ve geçici depolama klasöründe çalışır."""
import os
import tempfile

os.environ.setdefault("PUSULA_DATABASE_URL", "postgresql+psycopg://pusula:pusula@localhost:5432/pusula_test")
_tmp = tempfile.mkdtemp(prefix="pusula-test-")
os.environ["PUSULA_STORAGE_DIR"] = os.path.join(_tmp, "storage")
os.environ["PUSULA_BACKUP_DIR"] = os.path.join(_tmp, "backups")
os.environ["PUSULA_AI_PROVIDER"] = "none"
os.environ["PUSULA_ANTHROPIC_API_KEY"] = ""
os.environ["PUSULA_OPENAI_API_KEY"] = ""
