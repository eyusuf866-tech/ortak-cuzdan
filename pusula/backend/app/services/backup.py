"""PostgreSQL yedekleme / geri yükleme (pg_dump / pg_restore)."""
from __future__ import annotations

import os
import shutil
import subprocess
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

from app.core.config import get_settings


def _conn_env() -> tuple[list[str], dict]:
    url = urlparse(get_settings().database_url.replace("postgresql+psycopg", "postgresql"))
    env = {**os.environ, "PGPASSWORD": url.password or ""}
    args = ["-h", url.hostname or "localhost", "-p", str(url.port or 5432), "-U", url.username or "postgres", "-d", url.path.lstrip("/")]
    return args, env


def available() -> bool:
    return shutil.which("pg_dump") is not None and shutil.which("pg_restore") is not None


def list_backups() -> list[dict]:
    d = get_settings().backup_dir
    if not d.exists():
        return []
    return [{"name": p.name, "size": p.stat().st_size, "created_at": datetime.fromtimestamp(p.stat().st_mtime).isoformat()}
            for p in sorted(d.glob("pusula-*.dump"), reverse=True)]


def create_backup() -> dict:
    if not available():
        raise RuntimeError("Sunucuda pg_dump bulunamadı.")
    d = get_settings().backup_dir
    d.mkdir(parents=True, exist_ok=True)
    path = d / f"pusula-{datetime.now().strftime('%Y%m%d-%H%M%S')}.dump"
    args, env = _conn_env()
    subprocess.run(["pg_dump", "-Fc", "-f", str(path), *args], env=env, check=True, capture_output=True, timeout=600)
    return {"name": path.name, "size": path.stat().st_size}


def restore_backup(name: str) -> None:
    d = get_settings().backup_dir
    path = (d / name).resolve()
    if path.parent != d.resolve() or not path.exists():
        raise FileNotFoundError(name)
    args, env = _conn_env()
    subprocess.run(["pg_restore", "--clean", "--if-exists", "--no-owner", *args, str(path)], env=env, check=True, capture_output=True, timeout=1200)


def backup_path(name: str) -> Path:
    d = get_settings().backup_dir
    path = (d / name).resolve()
    if path.parent != d.resolve() or not path.exists():
        raise FileNotFoundError(name)
    return path
