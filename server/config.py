"""Server configuration loaded from environment variables (with optional .env file)."""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from pathlib import Path


def _load_dotenv_if_present() -> None:
    """Load key=value pairs from .env without overriding already-set environment variables."""
    candidates = [
        Path.cwd() / ".env",
        Path(__file__).resolve().parent.parent / ".env",
    ]
    for env_path in candidates:
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val
        break


@dataclass
class ServerConfig:
    mongo_uri: str
    mongo_db: str
    secret_key: str
    storage_root: Path
    admin_token_ttl_seconds: int = 86400 * 7

    @classmethod
    def from_env(cls) -> "ServerConfig":
        _load_dotenv_if_present()
        storage = Path(os.environ.get("TRIPOLY_SERVER_STORAGE", "./tripoly_server_data")).resolve()
        storage.mkdir(parents=True, exist_ok=True)
        secret_file = storage / ".jwt_secret"
        env_secret = os.environ.get("TRIPOLY_SECRET_KEY", "").strip()
        if env_secret:
            secret = env_secret
        elif secret_file.exists():
            secret = secret_file.read_text(encoding="utf-8").strip()
        else:
            secret = secrets.token_hex(32)
            secret_file.write_text(secret, encoding="utf-8")

        return cls(
            mongo_uri=os.environ.get("TRIPOLY_MONGO_URI", "mongodb://127.0.0.1:27017"),
            mongo_db=os.environ.get("TRIPOLY_MONGO_DB", "tripoly"),
            secret_key=secret,
            storage_root=storage,
        )
